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

  useEffect(() => {
    async function load() {
      const db = getDb();
      if (!db) return setLoading(false);
      const snap = await getDocs(
        query(collection(db, "orders"), where("code", "==", code))
      );
      const docSnap = snap.docs[0];
      if (docSnap) {
        setOrder({ id: docSnap.id, ...(docSnap.data() as Omit<Order, "id">) });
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
      <>
        <h1>Pedido não encontrado</h1>
        <p>Confira o código do pedido em “Meus pedidos”.</p>
        <Link href="/meus-pedidos">Ir para Meus pedidos</Link>
      </>
    );
  }

  const waMessage = `Olá! Fiz o pedido ${order.code} na Filipe Importados, no valor de ${brl(
    order.total
  )}. ${paid ? "Já paguei via Pix." : "Vou pagar via Pix."}`;

  return (
    <>
      <h1>Pedido {order.code}</h1>
      <p>
        Status: <strong>{ORDER_STATUS_LABELS[order.status]}</strong>
      </p>
      <p>
        Cliente: {order.customerName} — Total:{" "}
        <span className="price">{brl(order.total)}</span> (frete incluso)
      </p>

      <h2>Pagar via Pix (manual)</h2>
      <div className="notice">
        <p>
          <strong>Como funciona:</strong> pague com a chave Pix abaixo. A loja{" "}
          <strong>não confirma o pagamento sozinha no banco</strong> nesta
          versão — depois de pagar, toque em “Já paguei” e avise o lojista no
          WhatsApp. O lojista confirma o pagamento na área dele.
        </p>
        <p className="muted">
          TODO futuro: confirmação automática com Mercado Pago — ver
          TODO_MERCADO_PAGO.md.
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
    </>
  );
}
