// InfinitePay — Checkout Integrado (pagamento AUTOMÁTICO).
//
// ATENÇÃO — SÓ NO SERVIDOR. Este arquivo NÃO pode ser importado por
// componentes de cliente ("use client"): ele lê a API Key secreta
// (INFINITE_PAY_API_KEY) e chama a API da InfinitePay.
//
// Como funciona (documentação oficial:
// https://www.infinitepay.io/checkout-documentacao):
//   1. A loja cria um link de pagamento (POST /links) com o pedido.
//      O cliente é levado até a página da InfinitePay e paga com Pix
//      (taxa 0%) ou cartão em até 12x. Não há checkout transparente
//      nem QR Code Pix devolvido pela API — o pagamento acontece
//      na página da InfinitePay.
//   2. A InfinitePay avisa a loja pelo webhook (webhook_url de cada
//      link) e/ou o cliente volta pela redirect_url. Em AMBOS os
//      casos o pagamento SÓ é considerado confirmado depois de
//      conferir em POST /payment_check com paid: true — o webhook
//      NÃO tem assinatura, então nunca confie nele sozinho.
//   3. Plano de recebimento (na hora / 1 dia útil) é da conta do
//      lojista, não é definido por link. Valor mínimo: R$ 1,00.
//      Não há ambiente de testes: o teste é uma compra real de
//      R$ 1,00, com estorno depois no app da InfinitePay.
//
// Credenciais (só variáveis de ambiente, nunca no código):
//   INFINITE_PAY_HANDLE   — InfiniteTag do lojista SEM o "$" (obrigatória)
//   INFINITE_PAY_API_KEY  — chave do Checkout Integrado, começa com
//                           "inchk_" (opcional para o link básico;
//                           obrigatória para usar "options").
// A chave aparece uma só vez na criação — guarde em local seguro
// (Vercel > Environment Variables, como Secret) e nunca a exponha
// no front-end, em logs ou em respostas de API.

import {
  collection,
  doc,
  getDocs,
  query,
  updateDoc,
  where,
  type Firestore,
} from "firebase/firestore";
import type { Order } from "@/lib/types";

const API_BASE = "https://api.checkout.infinitepay.io";

export function getInfinitePayHandle(): string | null {
  const handle = (process.env.INFINITE_PAY_HANDLE || "")
    .trim()
    .replace(/^\$/, "");
  return handle || null;
}

export function hasInfinitePayApiKey(): boolean {
  return Boolean((process.env.INFINITE_PAY_API_KEY || "").trim());
}

function requireHandle(): string {
  const handle = getInfinitePayHandle();
  if (!handle) {
    throw new Error(
      "InfinitePay não configurado: defina INFINITE_PAY_HANDLE no servidor (InfiniteTag sem o \"$\") e ative o Checkout Integrado na conta do lojista."
    );
  }
  return handle;
}

export type InfinitePayItem = {
  description: string;
  price: number; // em CENTAVOS — ex.: R$ 10,00 = 1000
  quantity: number;
};

export type InfinitePayLinkOptions = {
  single_payment?: boolean;
  require_delivery_address?: boolean;
  valid_until?: string;
  payment_methods_enabled?: string[];
  discounts?: { method: string; value: number }[];
  assured_installments?: number;
};

export async function createCheckoutLink(opts: {
  order_nsu: string;
  items: InfinitePayItem[];
  redirect_url: string;
  webhook_url?: string;
  customer?: { name?: string; phone_number?: string };
  address?: Record<string, string>;
  options?: InfinitePayLinkOptions;
}): Promise<{ url: string }> {
  const handle = requireHandle();
  const apiKey = (process.env.INFINITE_PAY_API_KEY || "").trim();

  const body: Record<string, unknown> = {
    handle,
    items: opts.items,
    order_nsu: opts.order_nsu,
    redirect_url: opts.redirect_url,
  };
  if (opts.webhook_url) body.webhook_url = opts.webhook_url;
  if (opts.customer) body.customer = opts.customer;
  if (opts.address) body.address = opts.address;
  if (opts.options) body.options = opts.options;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) headers["X-Api-Key"] = apiKey;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/links`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "Não foi possível falar com a InfinitePay. Verifique a conexão e tente novamente."
    );
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const url =
    (typeof data.url === "string" && data.url) ||
    (typeof data.checkout_url === "string" && data.checkout_url) ||
    (typeof data.link === "string" && data.link) ||
    "";
  if (!res.ok || !url) {
    const detail =
      typeof data.message === "string"
        ? data.message
        : typeof data.error === "string"
          ? data.error
          : "";
    throw new Error(
      `InfinitePay recusou a criação do link de pagamento${detail ? `: ${detail}` : " (verifique o handle e se o Checkout Integrado está ativado na conta)."}`.slice(
        0,
        300
      )
    );
  }
  return { url };
}

export type PaymentCheckResult = {
  paid: boolean;
  amount?: number;
  paid_amount?: number;
  installments?: number;
  capture_method?: string;
};

export async function checkPayment(opts: {
  order_nsu: string;
  transaction_nsu?: string;
  slug?: string;
}): Promise<PaymentCheckResult> {
  const handle = requireHandle();
  const apiKey = (process.env.INFINITE_PAY_API_KEY || "").trim();

  const body: Record<string, unknown> = {
    handle,
    order_nsu: opts.order_nsu,
  };
  if (opts.transaction_nsu) body.transaction_nsu = opts.transaction_nsu;
  if (opts.slug) body.slug = opts.slug;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) headers["X-Api-Key"] = apiKey;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/payment_check`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "Não foi possível confirmar o pagamento com a InfinitePay. Tente novamente."
    );
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const detail =
      typeof data.message === "string"
        ? data.message
        : typeof data.error === "string"
          ? data.error
          : "";
    throw new Error(
      `InfinitePay não confirmou o pagamento${detail ? `: ${detail}` : "."}`.slice(0, 300)
    );
  }
  return {
    paid: data.paid === true,
    amount: typeof data.amount === "number" ? data.amount : undefined,
    paid_amount:
      typeof data.paid_amount === "number" ? data.paid_amount : undefined,
    installments:
      typeof data.installments === "number" ? data.installments : undefined,
    capture_method:
      typeof data.capture_method === "string" ? data.capture_method : undefined,
  };
}

// --- Firestore: localizar pedido por código e marcar como pago ---
// Usado pelas rotas /api/infinitepay/*. As regras atuais do Firestore
// permitem update em orders; NÃO há firebase-admin / service account
// neste projeto e nenhum foi adicionado.

export async function findOrderByCode(
  db: Firestore,
  code: string
): Promise<{ id: string; order: Order } | null> {
  const snap = await getDocs(
    query(collection(db, "orders"), where("code", "==", code))
  );
  const docSnap = snap.docs[0];
  if (!docSnap) return null;
  return {
    id: docSnap.id,
    order: { id: docSnap.id, ...(docSnap.data() as Omit<Order, "id">) },
  };
}

export async function markOrderPaid(
  db: Firestore,
  orderId: string,
  details: {
    transaction_nsu?: string;
    slug?: string;
    capture_method?: string;
    installments?: number;
  }
): Promise<void> {
  const update: Record<string, unknown> = {
    status: "pagamento_confirmado",
    paymentProvider: "infinitepay",
    paymentConfirmedAt: Date.now(),
  };
  if (details.transaction_nsu)
    update.infinitepayTransactionNsu = details.transaction_nsu;
  if (details.slug) update.infinitepaySlug = details.slug;
  if (details.capture_method) update.paymentMethod = details.capture_method;
  if (typeof details.installments === "number")
    update.installments = details.installments;
  await updateDoc(doc(db, "orders", orderId), update);
}
