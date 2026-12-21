// Lojinhas parceiras (marketplace) — lado PÚBLICO, seguro no cliente.
//
// Os produtos das lojinhas vivem no Worker/D1 do painel do lojista,
// não no Firestore do Felipe. A vitrine mistura os dois: produtos do
// Felipe (Firestore) + produtos das lojinhas (esta API). Se a API
// falhar ou demorar, devolvemos [] e a loja continua só com os
// produtos do Felipe — a falha das lojinhas nunca esconde a loja.
//
// NENHUM segredo aqui: só a API pública do Worker. Criar pedido e
// avisar pagamento confirmado são operações de servidor e ficam em
// src/lib/lojinhasServer.ts (com o secret), nunca neste arquivo.

import type {
  LojinhaApiProduct,
  LojinhaOrder,
  Product,
  ProductSize,
} from "./types";

export const LOJINHAS_DEFAULT_API_URL =
  "https://lojinhas-filipeimportados.felipeferreira5953.workers.dev";

/** Base pública do Worker (API + painel do lojista). O padrão é o
 *  Worker atual; NEXT_PUBLIC_LOJINHAS_API_URL só serve se o painel
 *  mudar de endereço um dia. */
export const LOJINHAS_API_URL = (
  process.env.NEXT_PUBLIC_LOJINHAS_API_URL || LOJINHAS_DEFAULT_API_URL
).replace(/\/+$/, "");

/** Painel do lojista ("Quero vender aqui"): a raiz do Worker. */
export const LOJINHAS_PANEL_URL = LOJINHAS_API_URL;

const TIMEOUT_MS = 6000;

async function fetchJson(
  url: string,
  timeoutMs = TIMEOUT_MS
): Promise<unknown | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function toCreatedAt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/** Id da loja p/ produto de lojinha: "lj:<uuid do Worker>". */
export function lojinhaProductId(workerId: string): string {
  return workerId.startsWith("lj:") ? workerId : `lj:${workerId}`;
}

/** Volta do id da loja ("lj:<uuid>") p/ o id que o Worker conhece. */
export function workerProductId(storeId: string): string {
  return storeId.startsWith("lj:") ? storeId.slice(3) : storeId;
}

export function isLojinhaProduct(p: {
  id: string;
  sellerId?: string;
}): boolean {
  return Boolean(p.sellerId) || p.id.startsWith("lj:");
}

/** Chave do lojista p/ a regra "um lojista por pedido": o Felipe é
 *  um lojista ("filipe"); cada lojinha é outro ("lj:<sellerId>"). */
export function sellerKeyOf(p: Product): string {
  if (!isLojinhaProduct(p)) return "filipe";
  return `lj:${p.sellerId || p.sellerSlug || p.sellerName || "lojinha"}`;
}

export function sellerNameOf(p: Product): string {
  return isLojinhaProduct(p)
    ? p.sellerName || "Lojinha parceira"
    : "Filipe Importados";
}

/** Mapeia o produto do Worker p/ o Product da loja. Devolve null
 *  p/ item malformado (sem id/nome/preço válido) — um produto ruim
 *  da API não pode quebrar a vitrine. */
export function mapLojinhaProduct(raw: unknown): Product | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<LojinhaApiProduct>;
  if (typeof r.id !== "string" || !r.id) return null;
  if (typeof r.name !== "string" || !r.name.trim()) return null;
  if (typeof r.price !== "number" || !Number.isFinite(r.price) || r.price < 0)
    return null;
  const size: ProductSize | undefined =
    r.size === "M" || r.size === "G" || r.size === "P" ? r.size : undefined;
  const sizes = Array.isArray(r.sizes)
    ? r.sizes.filter((s): s is string => typeof s === "string" && s !== "")
    : undefined;
  return {
    id: lojinhaProductId(r.id),
    name: r.name,
    price: r.price,
    category:
      typeof r.category === "string" && r.category ? r.category : "Lojinhas",
    ...(typeof r.subcategory === "string" && r.subcategory
      ? { subcategory: r.subcategory }
      : {}),
    ...(typeof r.origin === "string" && r.origin ? { origin: r.origin } : {}),
    stock:
      typeof r.stock === "number" && Number.isFinite(r.stock)
        ? Math.max(0, Math.floor(r.stock))
        : 0,
    ...(typeof r.photoUrl === "string" && r.photoUrl
      ? { photoUrl: r.photoUrl }
      : {}),
    ...(typeof r.description === "string" && r.description
      ? { description: r.description }
      : {}),
    ...(size ? { size } : {}),
    ...(r.freeShipping ? { freeShipping: true } : {}),
    ...(r.freightToConfirm && !r.freeShipping
      ? { freightToConfirm: true }
      : {}),
    ...(sizes && sizes.length > 0 ? { sizes } : {}),
    ...(typeof r.sellerId === "string" && r.sellerId
      ? { sellerId: r.sellerId }
      : {}),
    ...(typeof r.sellerName === "string" && r.sellerName
      ? { sellerName: r.sellerName }
      : {}),
    ...(typeof r.sellerSlug === "string" && r.sellerSlug
      ? { sellerSlug: r.sellerSlug }
      : {}),
    ...(toCreatedAt(r.createdAt) !== undefined
      ? { createdAt: toCreatedAt(r.createdAt) }
      : {}),
  };
}

/** Todos os produtos públicos das lojinhas. Falha/timeout => []
 *  (a vitrine segue só com os produtos do Felipe). */
export async function fetchLojinhaProducts(): Promise<Product[]> {
  const data = (await fetchJson(`${LOJINHAS_API_URL}/api/public/products`)) as {
    ok?: boolean;
    products?: unknown;
  } | null;
  if (!data || !Array.isArray(data.products)) return [];
  return data.products
    .map(mapLojinhaProduct)
    .filter((p): p is Product => p !== null);
}

/** Um produto de lojinha pelo id da loja ("lj:<uuid>") ou do Worker.
 *  Falha/não encontrado => null. */
export async function fetchLojinhaProduct(
  storeId: string
): Promise<Product | null> {
  let decoded = storeId;
  try {
    decoded = decodeURIComponent(storeId);
  } catch {
    // id malformado na URL: usa como veio; a API responde 404.
  }
  const id = workerProductId(decoded);
  const data = (await fetchJson(
    `${LOJINHAS_API_URL}/api/public/products/${encodeURIComponent(id)}`
  )) as { ok?: boolean; product?: unknown } | null;
  if (!data) return null;
  return mapLojinhaProduct(data.product);
}

/** Pedido de lojinha por código + WhatsApp do cliente (igual à
 *  consulta de pedidos do Felipe: código + WhatsApp, sem conta).
 *  Falha/não encontrado => null. */
export async function fetchLojinhaOrder(
  code: string,
  whatsapp: string
): Promise<LojinhaOrder | null> {
  const digits = whatsapp.replace(/\D/g, "");
  if (!code || !digits) return null;
  const data = (await fetchJson(
    `${LOJINHAS_API_URL}/api/public/orders/${encodeURIComponent(
      code
    )}?whatsapp=${encodeURIComponent(digits)}`
  )) as { ok?: boolean; order?: unknown } | null;
  if (!data || !data.order || typeof data.order !== "object") return null;
  const order = data.order as LojinhaOrder;
  if (typeof order.code !== "string" || typeof order.total !== "number")
    return null;
  return order;
}

/** Chave do sessionStorage onde o checkout guarda o WhatsApp do
 *  pedido de lojinha, p/ a página do pedido abrir sem pedir de novo
 *  (inclusive na volta do InfinitePay). */
export function lojinhaWhatsappStorageKey(code: string): string {
  return `filipe-importados-lojinha-whatsapp-${code}`;
}
