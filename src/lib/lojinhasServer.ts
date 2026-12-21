// Lojinhas parceiras — lado do SERVIDOR. NÃO importar em componente
// de cliente ("use client"): este arquivo lê o secret compartilhado
// com o Worker (LOJINHAS_ADMIN_SECRET, o mesmo valor do
// ADMIN_SHARED_SECRET do Worker) p/ avisar pagamento confirmado.
//
// Variáveis de ambiente (servidor, na Vercel):
//   LOJINHAS_ADMIN_SECRET — secret compartilhado com o Worker
//                           (obrigatória p/ liberar pedido de
//                           lojinha pago; sem ela o pagamento NÃO é
//                           liberado no Worker e o erro é registrado
//                           no log, sem vazar o segredo).
//   LOJINHAS_API_URL      — base do Worker (opcional; o padrão é o
//                           Worker atual das lojinhas).

import { LOJINHAS_DEFAULT_API_URL } from "./lojinhas";
import type { FreightRegion, LojinhaOrder } from "./types";

function lojinhasApiUrl(): string {
  const raw = (
    process.env.LOJINHAS_API_URL ||
    process.env.NEXT_PUBLIC_LOJINHAS_API_URL ||
    LOJINHAS_DEFAULT_API_URL
  ).replace(/\/+$/, "");
  // O secret compartilhado vai no Authorization desta URL: http
  // (fora localhost de dev) vazaria o segredo na rede.
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("LOJINHAS_API_URL inválida no servidor da loja.");
  }
  const isLocalhost = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalhost)) {
    throw new Error("LOJINHAS_API_URL precisa ser https:// no servidor da loja.");
  }
  return raw;
}

const TIMEOUT_MS = 10000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export type CreateLojinhaOrderInput = {
  // Idempotência: o mesmo requestId numa nova tentativa devolve o
  // mesmo pedido no Worker, sem duplicar.
  requestId: string;
  customer: {
    name: string;
    whatsapp: string;
    address: string;
    cep: string;
  };
  freightRegion: FreightRegion;
  items: { productId: string; quantity: number; size?: string }[];
};

/** Cria o pedido no Worker. O preço é RECALCULADO lá (a loja nunca
 *  manda preço) — o total que volta é o que vai p/ o InfinitePay. */
export async function createLojinhaOrder(
  input: CreateLojinhaOrderInput
): Promise<LojinhaOrder> {
  let res: Response;
  try {
    res = await fetchWithTimeout(`${lojinhasApiUrl()}/api/public/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch {
    throw new Error(
      "Não foi possível falar com a lojinha agora. Tente de novo em instantes."
    );
  }
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    order?: LojinhaOrder;
    error?: string;
  };
  if (!res.ok || !data.order || typeof data.order.code !== "string") {
    throw new Error(
      typeof data.error === "string" && data.error
        ? data.error.slice(0, 300)
        : "A lojinha não aceitou o pedido agora. Tente de novo."
    );
  }
  return data.order;
}

export type NotifyLojinhaPaidResult =
  | { ok: true }
  | { ok: false; reason: "missing-secret" | "worker-error" };

/** Avisa o Worker que o pedido de lojinha foi pago (InfinitePay
 *  confirmado em /payment_check), p/ a lojinha liberar o pedido.
 *  Sem LOJINHAS_ADMIN_SECRET: NÃO libera nada, registra o erro no
 *  log do servidor (sem o segredo, que nem existe) e devolve
 *  missing-secret — a confirmação pode ser refeita depois pela
 *  rota /api/infinitepay/check quando o secret estiver configurado. */
export async function notifyLojinhaOrderPaid(opts: {
  code: string;
  transactionNsu?: string;
  slug?: string;
  captureMethod?: string;
  installments?: number;
}): Promise<NotifyLojinhaPaidResult> {
  const secret = (process.env.LOJINHAS_ADMIN_SECRET || "").trim();
  if (!secret) {
    console.error(
      `[lojinhas] Pagamento do pedido ${opts.code} confirmado na InfinitePay, mas LOJINHAS_ADMIN_SECRET não está configurado no servidor da loja: o Worker NÃO foi avisado e o pedido não foi liberado na lojinha. Configure a variável (mesmo valor do ADMIN_SHARED_SECRET do Worker) e reconfirme o pagamento.`
    );
    return { ok: false, reason: "missing-secret" };
  }
  try {
    const res = await fetchWithTimeout(
      `${lojinhasApiUrl()}/api/admin/orders/${encodeURIComponent(opts.code)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify({
          status: "pagamento_confirmado",
          paymentProvider: "infinitepay",
          ...(opts.transactionNsu
            ? { infinitepayTransactionNsu: opts.transactionNsu }
            : {}),
          ...(opts.slug ? { infinitepaySlug: opts.slug } : {}),
          ...(opts.captureMethod
            ? { paymentMethod: opts.captureMethod }
            : {}),
          ...(typeof opts.installments === "number"
            ? { installments: opts.installments }
            : {}),
        }),
      }
    );
    if (!res.ok) {
      console.error(
        `[lojinhas] Worker recusou o aviso de pagamento do pedido ${opts.code} (HTTP ${res.status}). O pedido não foi liberado na lojinha; reconfirme o pagamento depois de verificar o Worker/secret.`
      );
      return { ok: false, reason: "worker-error" };
    }
    return { ok: true };
  } catch {
    console.error(
      `[lojinhas] Falha de rede ao avisar o Worker do pagamento do pedido ${opts.code}. O pedido não foi liberado na lojinha; reconfirme o pagamento depois.`
    );
    return { ok: false, reason: "worker-error" };
  }
}
