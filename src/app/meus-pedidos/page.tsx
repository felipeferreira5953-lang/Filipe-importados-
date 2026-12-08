"use client";

import { useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import { brl, normalizeWhatsapp } from "@/lib/format";
import { ORDER_STATUS_LABELS, type Order } from "@/lib/types";

export default function MyOrdersPage() {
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
        <article key={o.id} className="card" style={{ marginTop: 16 }}>
          <div className="card-body">
            <h2>
              Pedido {o.code} — {ORDER_STATUS_LABELS[o.status]}
            </h2>
            <p>
              Total: <span className="price">{brl(o.total)}</span>
            </p>
            {typeof o.freight === "number" ? (
              <p className="muted">
                Produtos: {brl(o.total - o.freight)} +{" "}
                {o.freight === 0 ? (
                  o.freightToConfirm ? (
                    <>Frete a combinar — confirmado no WhatsApp após a compra</>
                  ) : (
                    <>Frete grátis</>
                  )
                ) : (
                  <>
                    Frete
                    {o.freightService ? ` — ${o.freightService}` : ""}
                    {o.freightRegion ? ` (${o.freightRegion})` : ""}:{" "}
                    {brl(o.freight)}
                    {o.freightToConfirm
                      ? " + frete a combinar (confirmado no WhatsApp)"
                      : ""}
                  </>
                )}
              </p>
            ) : null}
            <ul>
              {o.items.map((i, idx) => (
                <li key={idx}>
                  {i.quantity}x {i.name}
                  {i.size ? ` (tamanho ${i.size})` : ""} —{" "}
                  {brl(i.price * i.quantity)}
                </li>
              ))}
            </ul>
            <p className="muted">Entrega: {o.address}</p>
            {o.trackingCode ? (
              <p>
                Rastreio: <strong>{o.trackingCode}</strong>{" "}
                <a
                  href={`https://www.melhorenvio.com.br/rastreio/${encodeURIComponent(
                    o.trackingCode
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Rastrear pedido
                </a>
              </p>
            ) : null}
            <p className="muted">
              {o.paidMarkedByCustomer
                ? "Você já marcou que pagou. O lojista vai confirmar o pagamento."
                : "Pagamento ainda não marcado. Veja as instruções na página do pedido."}
            </p>
          </div>
        </article>
      ))}
    </div>
  );
}
