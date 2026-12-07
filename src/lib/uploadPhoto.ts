// Upload de foto do produto para o Postimages (grátis, sem conta).
// A foto é comprimida/redimensionada no navegador (canvas) antes de
// subir, para ficar leve: no máximo 1200px no lado maior, JPEG
// qualidade 0.8. O arquivo vai para o Postimages (POST
// https://postimages.org/json, o mesmo endereço que o próprio site
// usa para subir fotos) e a função devolve o link direto da imagem
// (https://i.postimg.cc/...), que é salvo no campo photoUrl do
// produto no Firestore.
//
// Por que Postimages e não Firebase Storage: o Firebase Storage exige
// conta de faturamento (plano Blaze, pago) e o Felipe está sem
// orçamento — o Postimages tem upload gratuito, sem conta e sem
// chave de API. Antes foi usado o ImgBB, mas os uploads dele
// pararam de funcionar em 2026-12-07 (erro "Internal upload error"
// código 111 em todos os caminhos: API, site e celular), por isso a
// troca. O Imgur foi tentado antes, mas o registro de app no Imgur
// falhou (a página api.imgur.com/oauth2/addclient redireciona para
// a home, sem Client ID).
//
// Como funciona: o envio usa os mesmos campos que o site do
// Postimages envia (token anônimo público, optsize, expire,
// session_upload, numfiles, upload_session e o arquivo). A resposta
// traz o link da página da imagem (postimg.cc/...); o link direto
// (i.postimg.cc/...) é lido da página pela rota da própria loja
// /api/postimages-direct, porque o navegador não consegue ler a
// página direto (o site não libera isso para outros sites). Fotos
// enviadas nunca expiram por inatividade no Postimages.

const MAX_SIDE_PX = 1200;
const JPEG_QUALITY = 0.8;
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB (antes da compressão)

// Token anônimo público usado pelo próprio site do Postimages para
// uploads sem conta (o mesmo que bibliotecas abertas usam). Não é
// uma chave secreta nem pertence a nenhuma conta.
const POSTIMAGES_TOKEN = "61aa06d6116f7331ad7b2ba9c7fb707ec9b182e8";

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Não consegui ler essa foto. Tente outra imagem."));
    };
    img.src = url;
  });
}

function compressToJpeg(img: HTMLImageElement): Promise<Blob> {
  const scale = Math.min(1, MAX_SIDE_PX / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Não consegui comprimir essa foto neste navegador.");
  }
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Não consegui comprimir essa foto."));
      },
      "image/jpeg",
      JPEG_QUALITY
    );
  });
}

function randomSession(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 32; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export async function uploadPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Escolha um arquivo de imagem (foto).");
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("Essa foto é muito grande (limite de 10 MB).");
  }
  try {
    const img = await loadImage(file);
    const blob = await compressToJpeg(img);
    const formData = new FormData();
    formData.append("token", POSTIMAGES_TOKEN);
    formData.append("optsize", "0");
    formData.append("expire", "0");
    formData.append("session_upload", String(Date.now()));
    formData.append("numfiles", "1");
    formData.append("upload_session", randomSession());
    formData.append("file", blob, "foto.jpg");
    formData.append("gallery", "");
    const res = await fetch("https://postimages.org/json", {
      method: "POST",
      headers: { "X-Requested-With": "XMLHttpRequest" },
      body: formData,
    });
    const json = (await res.json()) as {
      url?: string;
      image?: string;
      error?: { message?: string };
    };
    const pageUrl = json.url || json.image;
    if (!res.ok || !pageUrl) {
      const detail = json.error?.message ? String(json.error.message) : "";
      throw new Error(
        `Não consegui enviar a foto para o Postimages.${detail ? ` (${detail})` : ""} Tente de novo.`
      );
    }
    // O link direto (i.postimg.cc/...) é lido da página da imagem
    // pela rota da própria loja, que devolve só o link.
    const directRes = await fetch(
      `/api/postimages-direct?url=${encodeURIComponent(pageUrl)}`
    );
    const directJson = (await directRes.json()) as {
      direct?: string;
      error?: string;
    };
    if (!directRes.ok || !directJson.direct) {
      throw new Error(
        "A foto subiu, mas não consegui pegar o link direto dela. Tente de novo."
      );
    }
    return directJson.direct;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Não consegui")) {
      throw err;
    }
    if (err instanceof Error && err.message.includes("foto subiu")) {
      throw err;
    }
    // Erros de rede / resposta inválida do Postimages
    throw new Error(
      "Não consegui enviar a foto. Confira a conexão e tente de novo."
    );
  }
}
