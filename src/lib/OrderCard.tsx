"use client";

// Cartão de um pedido, usado em "Meus pedidos" (WhatsApp + código,
// sem conta) e em "Minha conta" (pedidos do cliente logado).

import { brl } from "./format";
import { ORDER_STATUS_LABELS, type PublicOrder } from "./types";

export function OrderCard({ order: o }: { order: PublicOrder }) {
  return (
    <article className="card" style={{ marginTop: 16 }}>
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
        {o.address ? <p className="muted">Entrega: {o.address}</p> : null}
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
  );
}
