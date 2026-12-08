"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import {
  collection,
  doc,
  getDocs,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { getDb, STORE } from "@/lib/firebase";
import { brl, whatsappLink } from "@/lib/format";
import { buildPixPayload } from "@/lib/pix";
import { ORDER_STATUS_LABELS, type Order } from "@/lib/types";

export default function OrderPage({ params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code);
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [qr, setQr] = useState("");
  const [payload, setPayload] = useState("");
  const [copied, setCopied] = useState(false);
  const [receiptName, setReceiptName] = useState("");
  const [paid, setPaid] = useState(false);
  const [error, setError] = useState("");
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [paymentCheckError, setPaymentCheckError] = useState("");

  useEffect(() => {
    async function load() {
      const db = getDb();
      if (!db) return setLoading(false);
      const snap = await getDocs(
        query(collection(db, "orders"), where("code", "==", code))
      );
      const docSnap = snap.docs[0];
      if (docSnap) {
        const loaded: Order = {
          id: docSnap.id,
          ...(docSnap.data() as Omit<Order, "id">),
        };
        setOrder(loaded);

        // Volta do InfinitePay: o cliente pagou na página deles e
        // voltou com ?retorno=infinitepay&transaction_nsu=...&slug=...
        // Confere o pagamento na API (o servidor só marca como pago
        // quando a InfinitePay responder paid: true).
        const params = new URLSearchParams(window.location.search);
        if (
          params.get("retorno") === "infinitepay" &&
          params.get("transaction_nsu") &&
          params.get("slug")
        ) {
          setConfirmingPayment(true);
          try {
            const res = await fetch("/api/infinitepay/check", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                code,
                transaction_nsu: params.get("transaction_nsu"),
                slug: params.get("slug"),
              }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              paid?: boolean;
              error?: string;
            };
            if (res.ok && data.paid) {
              setPaymentConfirmed(true);
              setOrder((prev) =>
                prev ? { ...prev, status: "pagamento_confirmado" } : prev
              );
            } else if (!res.ok) {
              setPaymentCheckError(
                data.error || "Não foi possível confirmar o pagamento ainda."
              );
            }
          } catch {
            setPaymentCheckError(
              "Não foi possível confirmar o pagamento ainda."
            );
          } finally {
            setConfirmingPayment(false);
          }
        }
      }
      setLoading(false);
    }
    load();
  }, [code]);

  useEffect(() => {
    async function makeQr() {
      if (!order || !STORE.pixKey) return;
      try {
        const payload = buildPixPayload({
          key: STORE.pixKey,
          amount: order.total,
          receiverName: STORE.pixReceiverName,
          txid: order.code,
        });
        setQr(await QRCode.toDataURL(payload));
        setPayload(payload);
      } catch {
        setQr("");
      }
    }
    makeQr();
  }, [order]);

  async function markPaid() {
    if (!order) return;
    const db = getDb();
    if (!db) return;
    try {
      await updateDoc(doc(db, "orders", order.id), {
        paidMarkedByCustomer: true,
        receiptFileName: receiptName || undefined,
      });
      setPaid(true);
    } catch {
      setError("Não foi possível marcar como pago. Tente novamente.");
    }
  }

  if (loading) return <p>Carregando pedido...</p>;
  if (!order) {
    return (
      <div className="page-enter">
        <h1>Pedido não encontrado</h1>
        <p>Confira o código do pedido em “Meus pedidos”.</p>
        <Link href="/meus-pedidos">Ir para Meus pedidos</Link>
      </div>
    );
  }

  const waMessage = `Olá! Fiz o pedido ${order.code} na Filipe Importados, no valor de ${brl(
    order.total
  )}. ${paid ? "Já paguei via Pix." : "Vou pagar via Pix."}`;

  return (
    <div className="page-enter">
      <h1>Pedido {order.code}</h1>
      <p>
        Status: <strong>{ORDER_STATUS_LABELS[order.status]}</strong>
      </p>
      {order.trackingCode ? (
        <p>
          Rastreio: <strong>{order.trackingCode}</strong>{" "}
          <a
            href={`https://www.melhorenvio.com.br/rastreio/${encodeURIComponent(
              order.trackingCode
            )}`}
            target="_blank"
            rel="noreferrer"
          >
            Rastrear pedido
          </a>
        </p>
      ) : null}
      <p>
        Cliente: {order.customerName} — Total:{" "}
        <span className="price">{brl(order.total)}</span>
      </p>
      {typeof order.freight === "number" ? (
        <p className="muted">
          Produtos: {brl(order.total - order.freight)} +{" "}
          {order.freight === 0 ? (
            order.freightToConfirm ? (
              <>Frete a combinar — confirmado no WhatsApp após a compra</>
            ) : (
              <>Frete grátis</>
            )
          ) : (
            <>
              Frete
              {order.freightService ? ` — ${order.freightService}` : ""}
              {order.freightRegion ? ` (${order.freightRegion})` : ""}:{" "}
              {brl(order.freight)}
              {order.freightToConfirm
                ? " + frete a combinar (confirmado no WhatsApp)"
                : ""}
            </>
          )}
          {order.cep ? ` — CEP ${order.cep}` : ""}
        </p>
      ) : null}

      <h2>Pagar com Pix ou cartão (InfinitePay)</h2>
      <div className="notice">
        <p>
          <strong>Pagamento automático:</strong> você paga com Pix (sem taxa)
          ou cartão em até 12x na página segura da InfinitePay, e a loja
          confirma o pagamento sozinha — sem precisar mandar comprovante.
          O dinheiro do Pix cai na hora na conta do lojista.
        </p>
        {confirmingPayment ? (
          <p>
            <strong>Confirmando pagamento...</strong> Aguarde um instante.
          </p>
        ) : null}
        {paymentConfirmed || order.status === "pagamento_confirmado" ? (
          <p>
            <strong>Pagamento confirmado!</strong> Obrigado pela compra.
            {order.installments && order.installments > 1
              ? ` Parcelado em ${order.installments}x.`
              : null}
          </p>
        ) : null}
        {paymentCheckError ? (
          <p style={{ color: "var(--danger)" }}>{paymentCheckError}</p>
        ) : null}
      </div>

      {order.infinitepayUrl && order.status === "aguardando_pagamento" ? (
        <p>
          <a href={order.infinitepayUrl}>
            <button type="button">Pagar com Pix ou cartão (InfinitePay)</button>
          </a>
        </p>
      ) : order.status === "aguardando_pagamento" ? (
        <p className="muted">
          O link de pagamento do InfinitePay não foi gerado para este pedido
          (pagamento automático ainda não configurado pelo lojista). Use o
          Pix manual abaixo.
        </p>
      ) : null}

      <h2>Ou pagar via Pix manual</h2>
      <div className="notice">
        <p>
          <strong>Como funciona:</strong> pague com a chave Pix abaixo. A loja{" "}
          <strong>não confirma o pagamento sozinha no banco</strong> nesta
          opção — depois de pagar, toque em “Já paguei” e avise o lojista no
          WhatsApp. O lojista confirma o pagamento na área dele.
        </p>
        <p className="muted">
          O pagamento automático é via InfinitePay (acima). O Pix manual
          continua como alternativa quando o InfinitePay não estiver
          configurado.
        </p>
      </div>

      {STORE.pixKey ? (
        <>
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="QR Code Pix" width={220} height={220} />
          ) : null}
          <p>
            Chave Pix ({STORE.pixKeyType}): <strong>{STORE.pixKey}</strong>
          </p>
          <div className="pix-box">{payload || "Gerando código Pix..."}</div>
          <p>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(payload || STORE.pixKey);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              Copiar código Pix
            </button>{" "}
            {copied ? "Copiado!" : null}
          </p>
        </>
      ) : (
        <p className="muted">
          Chave Pix não configurada pelo lojista ainda (NEXT_PUBLIC_PIX_KEY).
        </p>
      )}

      <h2>Já pagou?</h2>
      <label>
        Comprovante (opcional — só o nome do arquivo fica salvo aqui; envie o
        comprovante também pelo WhatsApp)
        <input
          type="file"
          accept="image/*,.pdf"
          onChange={(e) =>
            setReceiptName(e.target.files?.[0]?.name || "")
          }
        />
      </label>
      {receiptName ? <p className="muted">Arquivo: {receiptName}</p> : null}
      <p>
        <button onClick={markPaid} disabled={paid || order.paidMarkedByCustomer}>
          {paid || order.paidMarkedByCustomer
            ? "Pagamento marcado — obrigado!"
            : "Já paguei"}
        </button>{" "}
        {STORE.whatsapp ? (
          <a
            href={whatsappLink(STORE.whatsapp, waMessage)}
            target="_blank"
            rel="noreferrer"
          >
            <button type="button" className="secondary">
              Avisar o lojista no WhatsApp
            </button>
          </a>
        ) : null}
      </p>
      {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
      <p>
        Guarde seu código: <strong>{order.code}</strong> — use ele com seu
        WhatsApp em <Link href="/meus-pedidos">Meus pedidos</Link> para
        acompanhar o pedido.
      </p>
    </div>
  );
}
