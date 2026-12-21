"use client";

// Página do pedido de lojinha parceira (/pedido-lojinha/<code>).
// O pedido vive no Worker/D1: a consulta é código + WhatsApp do
// cliente (guardado no sessionStorage pelo checkout; sem ele, a
// página pede o WhatsApp). Pagamento: InfinitePay automático
// (volta com ?retorno=infinitepay e a loja confirma em
// /api/infinitepay/check, que avisa o Worker) ou Pix manual de
// fallback com a chave da loja (entregue pelo servidor em
// /api/lojinha/pix só depois de conferir código + WhatsApp),
// confirmado pelo lojista — nunca prazo fixo: o prazo é
// confirmado no WhatsApp.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { STORE } from "@/lib/firebase";
import { brl, whatsappLink } from "@/lib/format";
import {
  fetchLojinhaOrder,
  lojinhaWhatsappStorageKey,
} from "@/lib/lojinhas";
import { ORDER_STATUS_LABELS, type LojinhaOrder } from "@/lib/types";

function statusLabel(status: string | undefined): string {
  if (!status) return "Aguardando pagamento";
  return (
    ORDER_STATUS_LABELS[status as keyof typeof ORDER_STATUS_LABELS] ?? status
  );
}

export default function LojinhaOrderPage({
  params,
}: {
  params: { code: string };
}) {
  const code = decodeURIComponent(params.code);
  const [order, setOrder] = useState<LojinhaOrder | null>(null);
  const [whatsapp, setWhatsapp] = useState("");
  const [needsWhatsapp, setNeedsWhatsapp] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [qr, setQr] = useState("");
  const [pix, setPix] = useState<{
    key: string;
    keyType: string;
    payload: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [paymentCheckError, setPaymentCheckError] = useState("");
  const checkedReturnRef = useRef(false);

  const load = useCallback(
    async (whats: string): Promise<boolean> => {
      const found = await fetchLojinhaOrder(code, whats);
      if (!found) return false;
      setOrder(found);
      // Pix manual só do servidor, depois da conferência código +
      // WhatsApp (a chave não vai no JavaScript público).
      try {
        const res = await fetch("/api/lojinha/pix", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, whatsapp: whats }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          pix?: { key: string; keyType: string; payload: string } | null;
        };
        setPix(data.pix ?? null);
      } catch {
        setPix(null);
      }
      setNotFound(false);
      setNeedsWhatsapp(false);
      return true;
    },
    [code]
  );

  useEffect(() => {
    async function init() {
      let saved = "";
      try {
        saved = sessionStorage.getItem(lojinhaWhatsappStorageKey(code)) || "";
      } catch {
        saved = "";
      }
      if (saved) {
        setWhatsapp(saved);
        const ok = await load(saved);
        if (!ok) setNeedsWhatsapp(true);
      } else {
        setNeedsWhatsapp(true);
      }
      setLoading(false);

      // Volta do InfinitePay: confirma o pagamento no servidor (só
      // libera quando /payment_check responder paid: true; o
      // servidor avisa o Worker p/ a lojinha liberar o pedido).
      const search = new URLSearchParams(window.location.search);
      if (
        !checkedReturnRef.current &&
        search.get("retorno") === "infinitepay" &&
        search.get("transaction_nsu") &&
        search.get("slug")
      ) {
        checkedReturnRef.current = true;
        setConfirmingPayment(true);
        try {
          const res = await fetch("/api/infinitepay/check", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              code,
              transaction_nsu: search.get("transaction_nsu"),
              slug: search.get("slug"),
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            paid?: boolean;
            error?: string;
          };
          if (data.paid) {
            setPaymentConfirmed(true);
            if (data.error) setPaymentCheckError(data.error);
            if (saved) await load(saved);
          } else if (data.error) {
            setPaymentCheckError(data.error);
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
    void init();
  }, [code, load]);

  useEffect(() => {
    async function makeQr() {
      if (!pix?.payload) {
        setQr("");
        return;
      }
      try {
        setQr(await QRCode.toDataURL(pix.payload));
      } catch {
        setQr("");
      }
    }
    void makeQr();
  }, [pix]);

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setNotFound(false);
    const digits = whatsapp.replace(/\D/g, "");
    const ok = await load(digits);
    if (ok) {
      try {
        sessionStorage.setItem(lojinhaWhatsappStorageKey(code), digits);
      } catch {
        // segue sem guardar
      }
    } else {
      setNotFound(true);
    }
    setLoading(false);
  }

  if (loading && !order) return <p>Carregando pedido...</p>;

  if (!order) {
    return (
      <div className="page-enter">
        <h1>Pedido {code}</h1>
        <p>
          Para ver este pedido da lojinha, informe o WhatsApp usado na
          compra (código + WhatsApp, sem conta).
        </p>
        <form className="form-grid" onSubmit={handleLookup}>
          <label>
            WhatsApp da compra (com DDD)
            <input
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="Ex.: 81999999999"
              inputMode="tel"
              required
            />
          </label>
          {notFound ? (
            <p style={{ color: "var(--danger)" }}>
              Pedido não encontrado com esse WhatsApp. Confira o código e
              o número da compra.
            </p>
          ) : null}
          <button type="submit" disabled={loading}>
            {loading ? "Buscando..." : "Ver meu pedido"}
          </button>
        </form>
        <p>
          <Link href="/">Voltar para a loja</Link>
        </p>
      </div>
    );
  }

  const freight = typeof order.freight === "number" ? order.freight : 0;
  const awaiting = !order.status || order.status === "aguardando_pagamento";
  const paid =
    paymentConfirmed ||
    order.status === "pagamento_confirmado" ||
    order.status === "em_preparacao" ||
    order.status === "enviado" ||
    order.status === "entregue";
  const waMessage = `Olá! Fiz o pedido ${order.code}${
    order.sellerName ? ` na lojinha ${order.sellerName}` : ""
  } pela Filipe Importados, no valor de ${brl(order.total)}.`;

  return (
    <div className="page-enter">
      <h1>Pedido {order.code}</h1>
      {order.sellerName ? (
        <p>
          Lojinha: <strong>{order.sellerName}</strong> ✓ (lojinha parceira
          da Filipe Importados)
        </p>
      ) : null}
      <p>
        Status: <strong>{statusLabel(order.status)}</strong>
      </p>
      {order.items && order.items.length > 0 ? (
        <ul>
          {order.items.map((item, i) => (
            <li key={i}>
              {item.quantity}x {item.name || "Produto"}
              {item.size ? ` — Tamanho ${item.size}` : ""}
              {typeof item.price === "number"
                ? ` — ${brl(item.price * item.quantity)}`
                : ""}
            </li>
          ))}
        </ul>
      ) : null}
      <p>
        Total: <span className="price">{brl(order.total)}</span>
      </p>
      <p className="muted">
        Produtos: {brl(order.total - freight)} +{" "}
        {freight === 0 ? (
          order.freightToConfirm ? (
            <>Frete a combinar — confirmado no seu WhatsApp após a compra</>
          ) : (
            <>Frete grátis</>
          )
        ) : (
          <>
            Frete{order.freightRegion ? ` (${order.freightRegion})` : ""}:{" "}
            {brl(freight)}
            {order.freightToConfirm
              ? " + frete a combinar (confirmado no WhatsApp)"
              : ""}
          </>
        )}
      </p>
      <p className="muted">
        Prazo de entrega: confirmamos no seu WhatsApp após a compra
        {order.freightToConfirm
          ? ", junto com o frete a combinar"
          : ""}
        .
      </p>

      <h2>Pagamento</h2>
      <div className="notice">
        {confirmingPayment ? (
          <p>
            <strong>Confirmando pagamento...</strong> Aguarde um instante.
          </p>
        ) : null}
        {paid ? (
          <p>
            <strong>Pagamento confirmado!</strong> Obrigado pela compra.{" "}
            {paymentCheckError
              ? "Estamos avisando a lojinha; se demorar, chame a loja no WhatsApp com o código do pedido."
              : "A lojinha foi avisada e o prazo de entrega é confirmado no seu WhatsApp."}
          </p>
        ) : awaiting ? (
          <p>
            <strong>Pagamento automático:</strong> no checkout você é
            levado à página segura da InfinitePay p/ pagar com Pix (sem
            taxa) ou cartão em até 12x, e a confirmação é automática. Se
            não concluiu lá, pague pelo Pix manual abaixo.
          </p>
        ) : null}
        {paymentCheckError ? (
          <p style={{ color: "var(--danger)" }}>{paymentCheckError}</p>
        ) : null}
      </div>

      {awaiting && !paid ? (
        <>
          <h2>Pagar via Pix manual</h2>
          <div className="notice">
            <p>
              Pague com a chave Pix da loja abaixo. Nesta opção a
              confirmação <strong>não é automática</strong>: depois de
              pagar, avise no WhatsApp com o código{" "}
              <strong>{order.code}</strong> p/ o pagamento ser confirmado e
              a lojinha liberar o pedido.
            </p>
          </div>
          {pix ? (
            <>
              {qr ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qr} alt="QR Code Pix" width={220} height={220} />
              ) : null}
              <p>
                Chave Pix ({pix.keyType}): <strong>{pix.key}</strong>
              </p>
              <div className="pix-box">
                {pix.payload}
              </div>
              <p>
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(pix.payload);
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
              Pix manual não configurado pelo lojista ainda. Fale com
              a loja no WhatsApp com o código do pedido.
            </p>
          )}
          {STORE.whatsapp ? (
            <p>
              <a
                href={whatsappLink(
                  STORE.whatsapp,
                  `${waMessage} Já paguei via Pix manual.`
                )}
                target="_blank"
                rel="noreferrer"
              >
                <button type="button" className="secondary">
                  Já paguei — avisar no WhatsApp
                </button>
              </a>
            </p>
          ) : null}
        </>
      ) : null}

      <p>
        Guarde seu código: <strong>{order.code}</strong> — com ele e seu
        WhatsApp você volta a esta página p/ acompanhar o pedido.
      </p>
      <p>
        <Link href="/">Voltar para a loja</Link>
      </p>
    </div>
  );
}
