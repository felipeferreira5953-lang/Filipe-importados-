"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import type { CartItem, Product } from "./types";

type CartContextValue = {
  items: CartItem[];
  count: number;
  total: number;
  // `size` é o tamanho escolhido (quando o produto tem opções). O
  // mesmo produto com tamanhos diferentes são linhas separadas no
  // carrinho; sem tamanho, o comportamento é o de sempre.
  add: (product: Product, size?: string) => void;
  remove: (productId: string, size?: string) => void;
  setQty: (productId: string, quantity: number, size?: string) => void;
  clear: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);
const STORAGE_KEY = "filipe-importados-cart-v1";

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setItems(JSON.parse(raw));
    } catch {
      // carrinho vazio
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // sem armazenamento
    }
  }, [items]);

  const value = useMemo<CartContextValue>(() => {
    const count = items.reduce((sum, i) => sum + i.quantity, 0);
    const total = items.reduce(
      (sum, i) => sum + i.product.price * i.quantity,
      0
    );
    return {
      items,
      count,
      total,
      add: (product, size) =>
        setItems((prev) => {
          // O estoque é um só por produto: soma todas as linhas dele
          // (todos os tamanhos) antes de deixar adicionar mais um.
          const totalQty = prev
            .filter((i) => i.product.id === product.id)
            .reduce((s, i) => s + i.quantity, 0);
          if (totalQty + 1 > product.stock) return prev;
          const found = prev.find(
            (i) => i.product.id === product.id && i.size === size
          );
          if (found) {
            return prev.map((i) =>
              i === found ? { ...i, quantity: i.quantity + 1 } : i
            );
          }
          return [
            ...prev,
            { product, quantity: 1, ...(size ? { size } : {}) },
          ];
        }),
      remove: (productId, size) =>
        setItems((prev) =>
          prev.filter(
            (i) => !(i.product.id === productId && i.size === size)
          )
        ),
      setQty: (productId, quantity, size) =>
        setItems((prev) => {
          const line = prev.find(
            (i) => i.product.id === productId && i.size === size
          );
          if (!line) return prev;
          // Não deixa o total do produto (todos os tamanhos) passar
          // do estoque: desconta o que já está nas outras linhas.
          const othersQty = prev
            .filter((i) => i.product.id === productId && i !== line)
            .reduce((s, i) => s + i.quantity, 0);
          const capped = Math.min(
            quantity,
            Math.max(0, line.product.stock - othersQty)
          );
          if (capped <= 0) return prev.filter((i) => i !== line);
          return prev.map((i) =>
            i === line ? { ...i, quantity: capped } : i
          );
        }),
      clear: () => setItems([]),
    };
  }, [items]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart deve ser usado dentro de CartProvider");
  return ctx;
}

// Link do carrinho com contador de itens, em três lugares:
// "header" = Meu carrinho no topo (igual protótipo), "bottom" =
// barra inferior fixa, "nav" = menu. O selo usa key={count}: toda
// vez que a quantidade muda ele é remontado e a animação de pulso
// (CSS .cart-badge) toca de novo.
export function CartLink({
  variant = "nav",
}: {
  variant?: "nav" | "header" | "bottom";
}) {
  const { count } = useCart();
  const iconSize = variant === "header" ? 30 : variant === "bottom" ? 24 : 18;
  return (
    <Link
      href="/carrinho"
      className={
        variant === "header"
          ? "cart-link-header"
          : variant === "bottom"
            ? "cart-link-bottom"
            : undefined
      }
      aria-label={`Meu carrinho, ${count} item(ns)`}
    >
      <svg
        viewBox="0 0 24 24"
        width={iconSize}
        height={iconSize}
        aria-hidden="true"
      >
        <path
          d="M3 4h2.2l2.3 12.2a1 1 0 0 0 1 .8h8.7a1 1 0 0 0 1-.8L20 8H6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="10" cy="20.4" r="1.3" fill="currentColor" />
        <circle cx="17" cy="20.4" r="1.3" fill="currentColor" />
      </svg>
      {variant === "header" ? "Meu carrinho" : "Carrinho"}
      {count > 0 ? (
        <span key={count} className="cart-badge" aria-hidden="true">
          {count}
        </span>
      ) : null}
    </Link>
  );
}
