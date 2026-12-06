"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  addDoc,
  collection,
  doc,
  getDoc,
} from "firebase/firestore";
import { getDb, isFirebaseConfigured, STORE } from "@/lib/firebase";
import { useCart } from "@/lib/cart";
import { brl, generateOrderCode, normalizeWhatsapp } from "@/lib/format";
import type { Order, OrderItem } from "@/lib/types";

export default function CartPage() {
  const { items, total, setQty, remove, clear } = useCart();
  const router = useRouter();
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function checkout(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (items.length === 0) return setError("Seu carrinho está vazio.");
    if (!name.trim() || !whatsapp.trim() || !address.trim()) {
      return setError("Preencha nome, WhatsApp e endereço de entrega.");
    }
    const db = getDb();
    if (!db) return setError("Firebase não configurado. Veja o README.");

    setSaving(true);
    try {
      const code = generateOrderCode();
      const orderItems: OrderItem[] = items.map((i) => ({
        productId: i.product.id,
        name: i.product.name,
        price: i.product.price,
        quantity: i.quantity,
      }));

      // O estoque NÃO baixa aqui: só VERIFICAMOS se ainda tem o
      // suficiente para o pedido. A baixa acontece só quando o
      // pagamento é confirmado (webhook/check do InfinitePay ou
      // "Confirmar pagamento" do lojista), uma única vez por pedido.
      for (const item of items) {
        const snap = await getDoc(doc(db, "products", item.product.id));
        const stock = (snap.data()?.stock as number) ?? 0;
        if (!snap.exists() || stock < item.quantity) {
          throw new Error(
            `Estoque insuficiente para ${item.product.name}.`
          );
        }
      }

      const order: Omit<Order, "id"> = {
        code,
        customerName: name.trim(),
        whatsapp: normalizeWhatsapp(whatsapp),
        address: address.trim(),
        items: orderItems,
        total,
        status: "aguardando_pagamento",
        paidMarkedByCustomer: false,
        paymentProvider: "manual_pix",
        stockDecremented: false,
        createdAt: Date.now(),
      };
      const ref = await addDoc(collection(db, "orders"), order);
      void ref;
      clear();

      // Pagamento automático via InfinitePay (Checkout Integrado):
      // tenta criar o link e leva o cliente para pagar com Pix (0%)
      // ou cartão em até 12x. Se o InfinitePay não estiver configurado
      // ou falhar, NÃO trava o checkout — cai no Pix manual da
      // página do pedido, como sempre funcionou.
      try {
        const res = await fetch("/api/infinitepay/create-link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          url?: string;
        };
        if (res.ok && data.url) {
          window.location.href = data.url;
          return;
        }
      } catch {
        // Cai no Pix manual abaixo.
      }
      router.push(`/pedido/${code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar o pedido.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-enter">
      <h1>Carrinho</h1>
      {items.length === 0 ? (
        <div className="notice">
          <p>Seu carrinho está vazio.</p>
          <Link href="/">Voltar para a loja</Link>
        </div>
      ) : (
        <>
          <table className="table">
            <thead>
              <tr>
                <th>Produto</th>
                <th>Qtd.</th>
                <th>Preço</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.product.id}>
                  <td>{i.product.name}</td>
                  <td>
                    <div
                      className="qty-stepper"
                      role="group"
                      aria-label={`Quantidade de ${i.product.name}`}
                    >
                      <button
                        type="button"
                        className="qty-btn"
                        aria-label={
                          i.quantity <= 1
                            ? `Remover ${i.product.name} do carrinho`
                            : "Diminuir quantidade"
                        }
                        title={
                          i.quantity <= 1
                            ? "Remover do carrinho"
                            : "Diminuir quantidade"
                        }
                        onClick={() =>
                          setQty(i.product.id, i.quantity - 1)
                        }
                      >
                        −
                      </button>
                      <span aria-live="polite">{i.quantity}</span>
                      <button
                        type="button"
                        className="qty-btn"
                        aria-label="Aumentar quantidade"
                        title={
                          i.quantity >= i.product.stock
                            ? `Estoque máximo: ${i.product.stock}`
                            : "Aumentar quantidade"
                        }
                        disabled={i.quantity >= i.product.stock}
                        onClick={() =>
                          setQty(i.product.id, i.quantity + 1)
                        }
                      >
                        +
                      </button>
                    </div>
                  </td>
                  <td>{brl(i.product.price * i.quantity)}</td>
                  <td>
                    <button
                      className="danger"
                      onClick={() => remove(i.product.id)}
                    >
                      Remover
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="price">Total: {brl(total)} (frete incluso)</p>

          <h2>Finalizar compra — sem criar conta</h2>
          <p className="muted">
            Não pedimos CPF. Só nome, WhatsApp e endereço para entregar direto
            na sua casa. O pagamento é via InfinitePay: Pix sem taxa ou
            cartão em até 12x, com confirmação automática. Se o InfinitePay
            não estiver configurado, o pedido cai no Pix manual na próxima
            tela.
          </p>
          <form className="form-grid" onSubmit={checkout}>
            <label>
              Seu nome
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            <label>
              WhatsApp (com DDD)
              <input
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="Ex.: 81999999999"
                required
              />
            </label>
            <label>
              Endereço de entrega
              <textarea
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                required
              />
            </label>
            {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
            {!isFirebaseConfigured() ? (
              <p className="muted">
                Firebase não configurado — o pedido não pode ser salvo ainda.
              </p>
            ) : null}
            <button type="submit" disabled={saving}>
              {saving ? "Criando pedido..." : "Fechar pedido e pagar (Pix ou cartão)"}
            </button>
          </form>
          <p className="muted">
            Loja: {STORE.shopeeUrl ? "também estamos na Shopee." : ""}
          </p>
        </>
      )}
    </div>
  );
}
