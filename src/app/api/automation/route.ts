import { createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { DELETE_FIELD, getServerDb, type ServerDb } from "@/lib/firestoreServer";

// Rota ESTREITA das automações locais (hidden_files/): vigia de
// preços, sincronização da planilha e pausa/reativação de produto.
// Substitui o acesso direto dos scripts ao Firestore (chave pública
// do bundle / service account local) para eles continuarem
// funcionando com as regras do Firestore fechadas: aqui quem lê/
// escreve é o servidor (getServerDb, Admin SDK na Vercel).
//
// Autenticação: cabeçalho "x-automation-secret" igual à env de
// servidor AUTOMATION_SECRET (comparação timing-safe). Sem a env,
// 503; segredo ausente/errado, 401 genérico (não vaza nada).
// O valor do segredo mora só na env da Vercel e no arquivo local
// hidden_files/.automation-secret.txt (600) — nunca neste código.
//
// GET  ?resource=products -> { ok, products } já mesclados com
//        product_private/{id} (privado ganha do legado público:
//        supplier/supplierUrl/supplierWhatsapp/pausedStock).
// GET  ?resource=orders   -> { ok, orders }
// POST { action: "updateProduct", id, price?, stock? }
//        Só price/stock, validados; qualquer outro campo = 400.
// POST { action: "pauseProduct", id }
//        Guarda o estoque atual em product_private/{id}.pausedStock
//        e põe paused=true, stock=0 (mesma semântica do
//        pause-product.py; já pausado não sobrescreve o guardado).
// POST { action: "reactivateProduct", id, stock? }
//        paused=false e estoque = stock informado, senão o
//        pausedStock guardado, senão 10 (reactivate-product.py).
// Nada além disso: sem criar/apagar produto, sem mexer em pedido,
// sem campo livre. Quem tiver o segredo só alcança estas ações.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_PRICE = 1_000_000;
const MAX_STOCK = 1_000_000;

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

/** null = autorizado; senão a resposta de erro pronta. */
function authorize(req: Request): NextResponse | null {
  const secret = process.env.AUTOMATION_SECRET || "";
  if (!secret) {
    return jsonError("Automação não configurada no servidor.", 503);
  }
  const given = req.headers.get("x-automation-secret") || "";
  // HMAC dos dois lados: timingSafeEqual exige mesmo tamanho e o
  // tempo não vaza o comprimento do segredo.
  const digest = (v: string) =>
    createHmac("sha256", "fi-automation-secret-check").update(v).digest();
  if (!timingSafeEqual(digest(given), digest(secret))) {
    return jsonError("Não autorizado.", 401);
  }
  return null;
}

function serverDb(): { db: ServerDb } | { error: NextResponse } {
  const { db, configError } = getServerDb();
  if (!db) {
    return {
      error: jsonError(
        configError ?? "Firebase não configurado no servidor.",
        500
      ),
    };
  }
  return { db };
}

/** Timestamp do Firestore (Admin ou cliente) vira ISO; o resto
 *  (número, texto, lista, mapa) passa como está. */
function serialize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === "object") {
    const maybeDate = value as { toDate?: unknown };
    if (typeof maybeDate.toDate === "function") {
      const date = (maybeDate.toDate as () => Date).call(value);
      return date instanceof Date && !Number.isNaN(date.getTime())
        ? date.toISOString()
        : null;
    }
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) out[key] = serialize(v);
    return out;
  }
  return value;
}

export async function GET(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;

  const resource = new URL(req.url).searchParams.get("resource");
  if (resource !== "products" && resource !== "orders") {
    return jsonError("Informe resource=products ou resource=orders.", 400);
  }
  const resolved = serverDb();
  if ("error" in resolved) return resolved.error;
  const { db } = resolved;

  try {
    if (resource === "orders") {
      const docs = await db.list("orders");
      return NextResponse.json({
        ok: true,
        orders: docs.map((d) =>
          serialize({ ...(d.data ?? {}), id: d.id })
        ),
      });
    }
    // products + product_private: se o privado não ler, falha alto
    // (500) em vez de entregar fornecedor legado/velho em silêncio
    // para o vigia e a planilha decidirem em cima dele.
    const [productDocs, privateDocs] = await Promise.all([
      db.list("products"),
      db.list("product_private"),
    ]);
    const privateById = new Map(privateDocs.map((d) => [d.id, d.data ?? {}]));
    const products = productDocs.map((d) =>
      serialize({
        ...(d.data ?? {}),
        ...(privateById.get(d.id) ?? {}),
        id: d.id,
      })
    );
    return NextResponse.json({ ok: true, products });
  } catch (err) {
    console.error(
      "[automation] falha na leitura:",
      err instanceof Error ? err.message : err
    );
    return jsonError("Não consegui ler os dados da loja.", 500);
  }
}

function validId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 256 &&
    !value.includes("/") &&
    value !== "." &&
    value !== ".." &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function validPrice(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= MAX_PRICE
  );
}

function validStock(value: unknown, allowZero: boolean): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= (allowZero ? 0 : 1) &&
    value <= MAX_STOCK
  );
}

class NotFound extends Error {}

async function updateProduct(
  db: ServerDb,
  body: Record<string, unknown>
): Promise<NextResponse> {
  const extra = Object.keys(body).filter(
    (k) => !["action", "id", "price", "stock"].includes(k)
  );
  if (extra.length > 0) {
    return jsonError("Só price e stock podem ser alterados.", 400);
  }
  if (!validId(body.id)) return jsonError("Informe o id do produto.", 400);
  const hasPrice = "price" in body;
  const hasStock = "stock" in body;
  if (!hasPrice && !hasStock) {
    return jsonError("Informe price e/ou stock.", 400);
  }
  if (hasPrice && !validPrice(body.price)) {
    return jsonError("price inválido.", 400);
  }
  if (hasStock && !validStock(body.stock, true)) {
    return jsonError("stock inválido.", 400);
  }
  const existing = await db.getDoc("products", body.id);
  if (!existing.exists) return jsonError("Produto não encontrado.", 404);

  const data: Record<string, unknown> = {};
  if (hasPrice) data.price = body.price;
  if (hasStock) data.stock = body.stock;
  await db.update("products", body.id, data);
  return NextResponse.json({ ok: true, id: body.id, updated: data });
}

async function pauseProduct(
  db: ServerDb,
  body: Record<string, unknown>
): Promise<NextResponse> {
  if (Object.keys(body).some((k) => !["action", "id"].includes(k))) {
    return jsonError("pauseProduct só aceita id.", 400);
  }
  if (!validId(body.id)) return jsonError("Informe o id do produto.", 400);
  const id = body.id;

  const result = await db.runTransaction(async (tx) => {
    const product = await tx.get("products", id);
    if (!product.exists) throw new NotFound();
    const priv = await tx.get("product_private", id);
    const data = product.data ?? {};
    const stock = typeof data.stock === "number" ? data.stock : 0;
    const savedRaw = (priv.data ?? {}).pausedStock ?? data.pausedStock;
    const saved = typeof savedRaw === "number" ? savedRaw : null;
    // Já pausado: não sobrescreve o estoque guardado com o 0 atual.
    if (data.paused === true && stock === 0) {
      return { alreadyPaused: true, pausedStock: saved };
    }
    tx.set("product_private", id, { pausedStock: stock }, { merge: true });
    tx.update("products", id, {
      paused: true,
      stock: 0,
      // O guardado mora no privado; o legado sai do público.
      pausedStock: DELETE_FIELD,
    });
    return { alreadyPaused: false, pausedStock: stock };
  });
  return NextResponse.json({
    ok: true,
    id,
    stock: 0,
    paused: true,
    ...result,
  });
}

async function reactivateProduct(
  db: ServerDb,
  body: Record<string, unknown>
): Promise<NextResponse> {
  if (Object.keys(body).some((k) => !["action", "id", "stock"].includes(k))) {
    return jsonError("reactivateProduct só aceita id e stock.", 400);
  }
  if (!validId(body.id)) return jsonError("Informe o id do produto.", 400);
  if ("stock" in body && !validStock(body.stock, false)) {
    return jsonError("stock inválido.", 400);
  }
  const id = body.id;
  const requested = "stock" in body ? (body.stock as number) : null;

  const stock = await db.runTransaction(async (tx) => {
    const product = await tx.get("products", id);
    if (!product.exists) throw new NotFound();
    let target = requested;
    if (target === null) {
      const priv = await tx.get("product_private", id);
      const savedRaw =
        (priv.data ?? {}).pausedStock ?? (product.data ?? {}).pausedStock;
      target =
        typeof savedRaw === "number" && savedRaw > 0
          ? Math.min(Math.trunc(savedRaw), MAX_STOCK)
          : 10;
    }
    tx.update("products", id, {
      paused: false,
      stock: target,
      pausedStock: DELETE_FIELD,
    });
    return target;
  });
  return NextResponse.json({ ok: true, id, stock, paused: false });
}

export async function POST(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;

  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Corpo JSON inválido.", 400);
  }
  const resolved = serverDb();
  if ("error" in resolved) return resolved.error;
  const { db } = resolved;

  try {
    switch (body.action) {
      case "updateProduct":
        return await updateProduct(db, body);
      case "pauseProduct":
        return await pauseProduct(db, body);
      case "reactivateProduct":
        return await reactivateProduct(db, body);
      default:
        return jsonError("Ação desconhecida.", 400);
    }
  } catch (err) {
    if (err instanceof NotFound) {
      return jsonError("Produto não encontrado.", 404);
    }
    console.error(
      "[automation] falha na escrita:",
      err instanceof Error ? err.message : err
    );
    return jsonError("Não consegui atualizar o produto.", 500);
  }
}
