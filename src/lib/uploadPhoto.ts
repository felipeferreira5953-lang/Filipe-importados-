// Upload de foto do produto para o ImgBB.
// A foto é comprimida/redimensionada no navegador (canvas) antes de
// subir, para ficar leve: no máximo 1200px no lado maior, JPEG
// qualidade 0.8. O arquivo vai para o ImgBB via API
// (POST https://api.imgbb.com/1/upload?key=API_KEY, com a chave da
// variável NEXT_PUBLIC_IMGBB_API_KEY) e a função devolve o link
// público da imagem (data.url / data.display_url), que é salvo no
// campo photoUrl do produto no Firestore.
//
// Por que ImgBB e não Firebase Storage: o Firebase Storage exige
// conta de faturamento (plano Blaze, pago) e o Felipe está sem
// orçamento — o ImgBB tem upload gratuito e não precisa de
// faturamento. O Imgur foi tentado antes, mas o registro de app no
// Imgur falhou (a página api.imgur.com/oauth2/addclient redireciona
// para a home, sem Client ID), por isso a troca para o ImgBB, que
// gera a chave de API grátis em https://api.imgbb.com/ ("Get API key").

const MAX_SIDE_PX = 1200;
const JPEG_QUALITY = 0.8;
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB (antes da compressão)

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

export async function uploadPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Escolha um arquivo de imagem (foto).");
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("Essa foto é muito grande (limite de 10 MB).");
  }
  const apiKey = process.env.NEXT_PUBLIC_IMGBB_API_KEY;
  if (!apiKey) {
    throw new Error(
      "A chave da API do ImgBB não está configurada. Configure a variável NEXT_PUBLIC_IMGBB_API_KEY na Vercel (Settings > Environment Variables) e faça o redeploy."
    );
  }
  try {
    const img = await loadImage(file);
    const blob = await compressToJpeg(img);
    const formData = new FormData();
    formData.append("image", blob, "foto.jpg");
    const res = await fetch(
      `https://api.imgbb.com/1/upload?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        body: formData,
      }
    );
    const json = (await res.json()) as {
      success?: boolean;
      data?: { url?: string; display_url?: string };
      error?: { message?: string };
    };
    const link = json.data?.url || json.data?.display_url;
    if (!res.ok || !json.success || !link) {
      const detail = json.error?.message ? String(json.error.message) : "";
      throw new Error(
        `Não consegui enviar a foto para o ImgBB.${detail ? ` (${detail})` : ""} Confira a chave da API e tente de novo.`
      );
    }
    return link;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Não consegui")) {
      throw err;
    }
    if (err instanceof Error && err.message.includes("chave da API do ImgBB")) {
      throw err;
    }
    // Erros de rede / resposta inválida do ImgBB
    throw new Error(
      "Não consegui enviar a foto. Confira a conexão e se a chave da API do ImgBB está configurada, e tente de novo."
    );
  }
}
