"use client";

// Meus pedidos (sem conta): WhatsApp + código do pedido, conferidos
// NO SERVIDOR (/api/pedido/lookup). O navegador não lê a coleção de
// pedidos direto — a resposta traz só o pedido daquele WhatsApp,
// sem dados internos.

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { orderWhatsappStorageKey } from "@/lib/format";
import { OrderCard } from "@/lib/OrderCard";
import type { PublicOrder } from "@/lib/types";

export default function MyOrdersPage() {
  const { user } = useAuth();
  const [whatsapp, setWhatsapp] = useState("");
  const [code, setCode] = useState("");
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSearched(false);
    setOrder(null);
    const wa = whatsapp.replace(/\D/g, "");
    const c = code.trim().toUpperCase();
    if (!wa || !c) return setError("Informe o WhatsApp e o código do pedido.");
    setSearching(true);
    try {
      const res = await fetch("/api/pedido/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: c, whatsapp: wa }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        order?: PublicOrder;
        error?: string;
      };
      if (res.ok && data.ok && data.order) {
        setOrder(data.order);
        try {
          sessionStorage.setItem(orderWhatsappStorageKey(c), wa);
        } catch {
          // segue sem guardar
        }
      } else if (res.status !== 404) {
        setError(data.error || "Não foi possível buscar agora. Tente de novo.");
      }
      setSearched(true);
    } catch {
      setError("Não foi possível buscar agora. Tente de novo.");
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="page-enter">
      <h1>Meus pedidos</h1>
      <p className="muted">
        Digite o mesmo WhatsApp usado na compra e o código do pedido
        (ex.: FI-7K3M9QX2AB). Você vê só o seu pedido, sem criar conta.
        {user ? (
          <>
            {" "}
            Você está logado: os pedidos da sua conta ficam em{" "}
            <Link href="/minha-conta">Minha conta</Link>.
          </>
        ) : null}
      </p>
      <form className="form-grid" onSubmit={search}>
        <label>
          WhatsApp
          <input
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            placeholder="Ex.: 81999999999"
            inputMode="tel"
            required
          />
        </label>
        <label>
          Código do pedido
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="FI-7K3M9QX2AB"
            required
          />
        </label>
        <button type="submit" disabled={searching}>
          {searching ? "Buscando..." : "Ver meu pedido"}
        </button>
      </form>
      {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
      {searched && !order && !error ? (
        <p>Nenhum pedido encontrado com esse WhatsApp e código.</p>
      ) : null}
      {order ? (
        <>
          <OrderCard order={order} />
          <p>
            <Link href={`/pedido/${encodeURIComponent(order.code)}`}>
              Abrir a página do pedido (pagamento e acompanhamento)
            </Link>
          </p>
        </>
      ) : null}
    </div>
  );
}
