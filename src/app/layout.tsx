import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { CartProvider } from "@/lib/cart";
import { STORE } from "@/lib/firebase";

export const metadata: Metadata = {
  title: "Filipe Importados",
  description:
    "Loja Filipe Importados — grande variedade de produtos importados, com frete incluso no preço. Pagamento via Pix.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR">
      <body>
        <CartProvider>
          <header className="header">
            <div className="header-inner">
              <Link className="brand" href="/">
                <span className="brand-logo" aria-hidden="true">
                  FI
                </span>
                Filipe Importados
              </Link>
              <nav className="nav">
                <Link href="/">Loja</Link>
                <Link href="/meus-pedidos">Meus pedidos</Link>
                <Link href="/carrinho">Carrinho</Link>
              </nav>
            </div>
          </header>
          <main className="container">{children}</main>
          <footer className="footer">
            <div className="footer-inner">
              <div className="footer-block">
                <p>
                  <strong>Filipe Importados</strong> — frete já incluso no
                  preço. Prazo de entrega: a combinar / confirmar com o
                  lojista.
                </p>
              </div>
              <div className="footer-block">
                <p>
                  {STORE.shopeeUrl ? (
                    <>
                      Nossa loja na Shopee:{" "}
                      <a
                        href={STORE.shopeeUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {STORE.shopeeUrl}
                      </a>
                      <br />
                    </>
                  ) : null}
                  {STORE.whatsapp ? (
                    <>
                      WhatsApp da loja:{" "}
                      <a
                        href={`https://wa.me/${STORE.whatsapp}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        falar no WhatsApp
                      </a>
                    </>
                  ) : null}
                </p>
              </div>
              <div className="footer-block">
                <p>
                  <Link href="/admin">Área do lojista</Link>
                </p>
              </div>
            </div>
          </footer>
        </CartProvider>
      </body>
    </html>
  );
}
