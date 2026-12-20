import type { Metadata, Viewport } from "next";
import Link from "next/link";
import Script from "next/script";
import "./globals.css";
import { CartProvider, CartLink } from "@/lib/cart";
import { AccountLink, AuthProvider } from "@/lib/auth";
import { PushBell } from "@/lib/PushBell";
import { STORE } from "@/lib/firebase";

export const metadata: Metadata = {
  title: "Filipe Importados | Produtos importados com frete calculado pelo CEP",
  description:
    "Perfumes, eletrônicos, calçados e achados importados com preço justo. Pague com Pix aprovado na hora ou cartão em até 12x. Frete calculado pelo seu CEP.",
  keywords: [
    "Filipe Importados",
    "produtos importados",
    "loja de importados",
    "comprar importados",
    "Pix",
  ],
  verification: {
    google: "laFb06G8_-N6-DROWVe5obwoszBXbU0psA1K43wgLec",
  },
  metadataBase: new URL("https://filipeimportados.vercel.app"),
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "Filipe Importados | Produtos importados com frete calculado pelo CEP",
    description:
      "Perfumes, eletrônicos, calçados e achados importados com preço justo. Pague com Pix aprovado na hora ou cartão em até 12x. Frete calculado pelo seu CEP.",
    url: "https://filipeimportados.vercel.app",
    siteName: "Filipe Importados",
    locale: "pt_BR",
    type: "website",
    images: [
      {
        url: "/icons/icon-512.png",
        width: 512,
        height: 512,
        alt: "Filipe Importados",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Filipe Importados | Produtos importados com frete calculado pelo CEP",
    description:
      "Perfumes, eletrônicos, calçados e achados importados com preço justo. Pague com Pix aprovado na hora ou cartão em até 12x. Frete calculado pelo seu CEP.",
    images: ["/icons/icon-512.png"],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Filipe Importados",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/favicon.png",
    shortcut: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b5ed7",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR">
      <body>
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=G-9J6HKSS3HZ"
          strategy="afterInteractive"
        />
        <Script id="google-analytics" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', 'G-9J6HKSS3HZ');`}
        </Script>
        <CartProvider>
        <AuthProvider>
          <header className="header">
            <div className="header-inner">
              <Link className="brand" href="/">
                <span className="brand-logo" aria-hidden="true">
                  FI
                </span>
                Filipe Importados
              </Link>
              <nav className="nav">
                <Link href="/">
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    aria-hidden="true"
                  >
                    <path
                      d="M4.5 9.5 5.8 4h12.4l1.3 5.5M3.5 9.5h17M5.5 11.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-8.5M9.5 21v-5.5h5V21"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  Loja
                </Link>
                <Link href="/meus-pedidos">
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    aria-hidden="true"
                  >
                    <path
                      d="M6 3h12v18l-2-1.4-2 1.4-2-1.4L10 21l-2-1.4L6 21V3Z"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M9 8h6M9 12h6"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                  Meus pedidos
                </Link>
                <CartLink />
                <AccountLink />
                <PushBell />
              </nav>
            </div>
          </header>
          <div className="aviso-natal" role="note">
            🎄 Pedidos da semana do Natal podem não chegar até 25/12. O
            prazo é confirmado no WhatsApp depois do pagamento.
          </div>
          <main className="container">{children}</main>
          <footer className="footer">
            <div className="footer-inner">
              <div className="footer-block">
                <p>
                  <strong>Filipe Importados</strong> — frete calculado
                  pelo CEP no checkout. Prazo de entrega: confirmado no seu
                  WhatsApp após a compra.
                </p>
              </div>
              <div className="footer-block">
                <div className="footer-buttons">
                  {STORE.shopeeUrl ? (
                    <a
                      className="social-button shopee-button"
                      href={STORE.shopeeUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Nossa loja na Shopee"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        aria-hidden="true"
                      >
                        <path
                          d="M5 8h14l-1.2 12.2a1 1 0 0 1-1 .8H7.2a1 1 0 0 1-1-.8L5 8Z"
                          fill="currentColor"
                        />
                        <path
                          d="M8.5 10V6.5a3.5 3.5 0 0 1 7 0V10"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                        />
                      </svg>
                      Nossa loja na Shopee
                    </a>
                  ) : null}
                  {STORE.whatsapp ? (
                    <a
                      className="social-button whatsapp-button"
                      href={`https://wa.me/${STORE.whatsapp}`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Falar no WhatsApp"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        aria-hidden="true"
                      >
                        <path
                          d="M12 2.5a9.5 9.5 0 0 0-8.2 14.3L2.5 21.5l4.8-1.3A9.5 9.5 0 1 0 12 2.5Z"
                          fill="currentColor"
                        />
                        <path
                          d="M8.8 7.2c-.3 0-.7.1-.9.4-.3.4-.9 1-.9 2.2 0 1.2.9 2.4 1 2.6.1.2 1.7 2.7 4.2 3.7 2 .8 2.4.7 3.3.6.9-.1 1.7-.7 2-1.3.2-.6.2-1.2.2-1.3-.1-.1-.3-.2-.7-.4l-1.6-.8c-.4-.2-.7-.1-.9.2l-.7.8c-.2.2-.4.3-.8.1-.4-.2-1.6-.6-3-1.9-1.1-1-1.9-2.2-2.1-2.6-.2-.4 0-.5.2-.7l.7-.8c.2-.2.2-.4.1-.6L9.4 7.7c-.1-.3-.3-.5-.6-.5Z"
                          fill="#25d366"
                        />
                      </svg>
                      Falar no WhatsApp
                    </a>
                  ) : null}
                </div>
              </div>
              <div className="footer-block">
                <p>
                  <a
                    href="https://sua-loja-pronta.vercel.app"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Quer uma loja assim pra você?
                  </a>
                </p>
                <p>
                  <Link href="/perguntas-frequentes">
                    Perguntas frequentes
                  </Link>
                </p>
                <p>
                  <a
                    href="https://achados-filipe-importados.vercel.app"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Nosso blog de achados
                  </a>
                </p>
              </div>
              <div className="footer-block">
                <p>
                  <Link className="admin-button" href="/admin">
                    <svg
                      viewBox="0 0 24 24"
                      width="18"
                      height="18"
                      aria-hidden="true"
                    >
                      <rect
                        x="4.5"
                        y="10.5"
                        width="15"
                        height="10"
                        rx="2"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                      />
                      <path
                        d="M8 10.5V8a4 4 0 0 1 8 0v2.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                      <circle cx="12" cy="15.5" r="1.4" fill="currentColor" />
                    </svg>
                    Área do lojista
                  </Link>
                </p>
              </div>
            </div>
          </footer>
        </AuthProvider>
        </CartProvider>
      </body>
    </html>
  );
}
