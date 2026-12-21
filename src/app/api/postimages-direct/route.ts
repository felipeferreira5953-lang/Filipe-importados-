import { NextResponse } from "next/server";
import { isAdminAuthed } from "@/lib/adminSession";

// Rota da própria loja: recebe o link da página de uma imagem do
// Postimages (https://postimg.cc/...) e devolve o link direto da
// imagem (https://i.postimg.cc/...), lido do og:image da página.
// O navegador não consegue ler essa página direto (o Postimages não
// libera a leitura para outros sites), por isso a leitura é feita
// aqui, no servidor. Só aceita páginas do postimg.cc / postimages.org.
export async function GET(req: Request) {
  // Só o lojista logado: quem chama é o botão de foto do /admin.
  // (Antes era pública: proxy aberto p/ páginas do Postimages.)
  if (!isAdminAuthed()) {
    return NextResponse.json({ error: "Acesso negado." }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const pageUrl = searchParams.get("url") || "";
  let parsed: URL;
  try {
    parsed = new URL(pageUrl);
  } catch {
    return NextResponse.json({ error: "Link inválido." }, { status: 400 });
  }
  if (
    parsed.protocol !== "https:" ||
    (parsed.hostname !== "postimg.cc" &&
      parsed.hostname !== "www.postimg.cc" &&
      parsed.hostname !== "postimages.org" &&
      parsed.hostname !== "www.postimages.org")
  ) {
    return NextResponse.json({ error: "Link inválido." }, { status: 400 });
  }
  try {
    const res = await fetch(pageUrl, {
      redirect: "manual",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      },
    });
    if (!res.ok) {
      return NextResponse.json(
        { error: "Não consegui abrir a página da imagem." },
        { status: 502 }
      );
    }
    const html = await res.text();
    const match = html.match(
      /<meta property="og:image" content="(https:\/\/i\.postimg\.cc\/[^"]+)"/
    );
    if (!match) {
      return NextResponse.json(
        { error: "Não achei o link direto da imagem." },
        { status: 502 }
      );
    }
    return NextResponse.json({ direct: match[1] });
  } catch {
    return NextResponse.json(
      { error: "Não consegui abrir a página da imagem." },
      { status: 502 }
    );
  }
}
