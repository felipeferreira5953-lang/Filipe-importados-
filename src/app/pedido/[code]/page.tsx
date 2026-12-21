"use client";

// Página do pedido da loja própria (/pedido/<code>).
//
// Código sozinho NÃO mostra o pedido: é preciso o WhatsApp da
// compra (guardado no sessionStorage pelo checkout; sem ele, a
// página pede). A consulta é no servidor (/api/pedido/lookup),
// que devolve só os campos públicos do pedido e, se aguardando
// pagamento, o Pix manual (chave + payload) — a chave Pix não vai
// mais no JavaScript público da loja.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { STORE } from "@/lib/firebase";
import { brl, orderWhatsappStorageKey, whatsappLink } from "@/lib/format";
import { ORDER_STATUS_LABELS, type PublicOrder } from "@/lib/types";

type PixManual = { key: string; keyType: string; payload: string };

export default function OrderPage({ params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code).toUpperCase();
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [pix, setPix] = useState<PixManual | null>(null);
  const [whatsapp, setWhatsapp] = useState("");
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const [receiptName, setReceiptName] = useState("");
  const [paid, setPaid] = useState(false);
  const [error, setError] = useState("");
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [paymentCheckError, setPaymentCheckError] = useState("");
  const [generatingLink, setGeneratingLink] = useState(false);
  const checkedReturnRef = useRef(false);

  const load = useCallback(
    async (whats: string): Promise<boolean> => {
      try {
        const res = await fetch("/api/pedido/lookup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, whatsapp: whats }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          order?: PublicOrder;
          pix?: PixManual | null;
        };
        if (!res.ok || !data.ok || !data.order) return false;
        setOrder(data.order);
        setPix(data.pix ?? null);
        setNotFound(false);
        return true;
      } catch {
        return false;
      }
    },
    [code]
  );

  useEffect(() => {
    async function init() {
      let saved = "";
      try {
        saved = sessionStorage.getItem(orderWhatsappStorageKey(code)) || "";
      } catch {
        saved = "";
      }
      if (saved) {
        setWhatsapp(saved);
        await load(saved);
      }
      setLoading(false);

      // Volta do InfinitePay: o cliente pagou na página deles e
      // voltou com ?retorno=infinitepay&transaction_nsu=...&slug=...
      // Confere o pagamento na API (o servidor só marca como pago
      // quando a InfinitePay responder paid: true) e recarrega o
      // pedido já com o status novo.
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
          if (res.ok && data.paid) {
            setPaymentConfirmed(true);
            if (saved) await load(saved);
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
        sessionStorage.setItem(orderWhatsappStorageKey(code), digits);
      } catch {
        // segue sem guardar
      }
    } else {
      setNotFound(true);
    }
    setLoading(false);
  }

  async function markPaid() {
    if (!order) return;
    setError("");
    try {
      const res = await fetch("/api/pedido/mark-paid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          whatsapp,
          ...(receiptName ? { receiptFileName: receiptName } : {}),
        }),
      });
      if (!res.ok) throw new Error("falha");
      setPaid(true);
    } catch {
      setError("Não foi possível marcar como pago. Tente novamente.");
    }
  }

  async function generatePaymentLink() {
    setError("");
    setGeneratingLink(true);
    try {
      const res = await fetch("/api/infinitepay/create-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, whatsapp }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        url?: string;
        error?: string;
      };
      if (res.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      setError(
        data.error ||
          "O pagamento automático não está disponível agora. Use o Pix manual abaixo."
      );
    } catch {
      setError(
        "O pagamento automático não está disponível agora. Use o Pix manual abaixo."
      );
    } finally {
      setGeneratingLink(false);
    }
  }

  if (loading && !order) return <p>Carregando pedido...</p>;

  if (!order) {
    return (
      <div className="page-enter">
        <h1>Pedido {code}</h1>
        <p>
          Para ver este pedido, informe o WhatsApp usado na compra
          (código + WhatsApp, sem conta).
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
              Pedido não encontrado com esse WhatsApp. Confira o código
              e o número da compra.
            </p>
          ) : null}
          <button type="submit" disabled={loading}>
            {loading ? "Buscando..." : "Ver meu pedido"}
          </button>
        </form>
        <p>
          <Link href="/meus-pedidos">Ir para Meus pedidos</Link>
        </p>
      </div>
    );
  }

  const awaiting = order.status === "aguardando_pagamento";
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
      {order.items.length > 0 ? (
        <ul>
          {order.items.map((item, i) => (
            <li key={i}>
              {item.quantity}x {item.name}
              {item.size ? ` — Tamanho ${item.size}` : ""} —{" "}
              {brl(item.price * item.quantity)}
            </li>
          ))}
        </ul>
      ) : null}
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
      <p className="muted">
        Prazo de entrega: confirmamos no seu WhatsApp após a compra.
      </p>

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

      {awaiting && order.infinitepayUrl ? (
        <p>
          <a href={order.infinitepayUrl}>
            <button type="button">Pagar com Pix ou cartão (InfinitePay)</button>
          </a>
        </p>
      ) : awaiting ? (
        <p>
          <button
            type="button"
            onClick={() => void generatePaymentLink()}
            disabled={generatingLink}
          >
            {generatingLink
              ? "Gerando link de pagamento..."
              : "Pagar com Pix ou cartão (InfinitePay)"}
          </button>
        </p>
      ) : null}

      {awaiting ? (
        <>
          <h2>Ou pagar via Pix manual</h2>
          <div className="notice">
            <p>
              <strong>Como funciona:</strong> pague com a chave Pix abaixo. A
              loja <strong>não confirma o pagamento sozinha no banco</strong>{" "}
              nesta opção — depois de pagar, toque em “Já paguei” e avise o
              lojista no WhatsApp. O lojista confirma o pagamento na área
              dele.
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
              <div className="pix-box">{pix.payload}</div>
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
              Pix manual não configurado pelo lojista ainda. Pague pelo
              InfinitePay acima ou fale com a loja no WhatsApp.
            </p>
          )}

          <h2>Já pagou?</h2>
          <label>
            Comprovante (opcional — só o nome do arquivo fica salvo aqui;
            envie o comprovante também pelo WhatsApp)
            <input
              type="file"
              accept="image/*,.pdf"
              onChange={(e) => setReceiptName(e.target.files?.[0]?.name || "")}
            />
          </label>
          {receiptName ? <p className="muted">Arquivo: {receiptName}</p> : null}
          <p>
            <button
              onClick={() => void markPaid()}
              disabled={paid || order.paidMarkedByCustomer}
            >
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
        </>
      ) : null}
      {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
      <p>
        Guarde seu código: <strong>{order.code}</strong> — use ele com seu
        WhatsApp em <Link href="/meus-pedidos">Meus pedidos</Link> para
        acompanhar o pedido.
      </p>
    </div>
  );
}
