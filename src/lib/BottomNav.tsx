"use client";

// Barra inferior fixa igual ao protótipo aprovado (21/12/2026):
// Início, Lojinhas (rola até a seção na home), Carrinho e Conta —
// todos funcionando de verdade. Não aparece no admin, no carrinho/
// checkout nem na tela de entrar, para não distrair nem cobrir
// botões nessas telas.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CartLink } from "./cart";

export function BottomNav() {
  const pathname = usePathname() || "/";
  if (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/carrinho") ||
    pathname.startsWith("/entrar") ||
    pathname.startsWith("/pedido")
  ) {
    return null;
  }
  return (
    <nav className="bottom-nav" aria-label="Navegação principal">
      <Link href="/" className={pathname === "/" ? "bottom-nav-on" : undefined}>
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path
            d="M4 11.5 12 4l8 7.5M6.5 9.5V20h11V9.5M10 20v-5h4v5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Início
      </Link>
      <Link href="/#lojinhas">
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <rect x="4" y="4" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <rect x="13" y="4" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <rect x="4" y="13" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <rect x="13" y="13" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.9" />
        </svg>
        Lojinhas
      </Link>
      <CartLink variant="bottom" />
      <Link
        href="/minha-conta"
        className={
          pathname.startsWith("/minha-conta") ? "bottom-nav-on" : undefined
        }
      >
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path
            d="M4.5 20c1.2-3.4 4-5 7.5-5s6.3 1.6 7.5 5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
        Conta
      </Link>
    </nav>
  );
}
