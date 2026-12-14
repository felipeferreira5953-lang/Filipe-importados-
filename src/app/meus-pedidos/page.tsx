"use client";

import { useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { normalizeWhatsapp } from "@/lib/format";
import { OrderCard } from "@/lib/OrderCard";
import type { Order } from "@/lib/types";

export default function MyOrdersPage() {
  const { user } = useAuth();
  const [whatsapp, setWhatsapp] = useState("");
  const [code, setCode] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSearched(false);
    const db = getDb();
    if (!db) return setError("Firebase não configurado.");
    const wa = normalizeWhatsapp(whatsapp);
    const c = code.trim().toUpperCase();
    if (!wa || !c) return setError("Informe o WhatsApp e o código do pedido.");
    const snap = await getDocs(
      query(
        collection(db, "orders"),
        where("whatsapp", "==", wa),
        where("code", "==", c)
      )
    );
    setOrders(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }))
    );
    setSearched(true);
  }

  return (
    <div className="page-enter">
      <h1>Meus pedidos</h1>
      <p className="muted">
        Digite o mesmo WhatsApp usado na compra e o código do pedido
        (ex.: FI-1234). Você vê só os seus pedidos, sem criar conta.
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
            required
          />
        </label>
        <label>
          Código do pedido
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="FI-1234"
            required
          />
        </label>
        <button type="submit">Ver meus pedidos</button>
      </form>
      {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
      {searched && orders.length === 0 ? (
        <p>Nenhum pedido encontrado com esse WhatsApp e código.</p>
      ) : null}
      {orders.map((o) => (
        <OrderCard key={o.id} order={o} />
      ))}
    </div>
  );
}
