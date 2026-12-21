// SEO no servidor: lê produtos/avaliações (coleções PÚBLICAS nas
// regras fechadas) para montar metadata, JSON-LD e sitemap.
// Com a service account no ambiente, lê pelo Admin SDK
// (src/lib/firestoreServer.ts); sem ela (fallback), pela API REST
// pública com a chave pública do cliente, com cache de 1h. Se a
// leitura falhar, devolve null/[] e a página continua funcionando
// igual — SEO nunca pode quebrar a loja. Só campos públicos saem
// daqui (whitelist em toProductFields), nos dois caminhos.

import { getServerDb } from "./firestoreServer";

export const SITE_URL = "https://filipeimportados.vercel.app";
export const SITE_NAME = "Filipe Importados";

export type SeoProduct = {
  id: string;
  name: string;
  price: number;
  category?: string;
  stock: number;
  photoUrl?: string;
  description?: string;
  createdAt?: number;
};

type FirestoreValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
  nullValue?: null;
};

function parseValue(v: FirestoreValue): unknown {
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.doubleValue !== undefined) return v.doubleValue;
  if (v.booleanValue !== undefined) return v.booleanValue;
  if (v.arrayValue) return (v.arrayValue.values ?? []).map(parseValue);
  if (v.mapValue) return parseFields(v.mapValue.fields ?? {});
  return null;
}

function parseFields(
  fields: Record<string, FirestoreValue>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) out[k] = parseValue(v);
  return out;
}

type FirestoreDoc = {
  name: string;
  fields?: Record<string, FirestoreValue>;
};

function toProduct(doc: FirestoreDoc): SeoProduct | null {
  const f = parseFields(doc.fields ?? {});
  const id = doc.name.split("/").pop() ?? "";
  if (!id || typeof f.name !== "string" || typeof f.price !== "number") {
    return null;
  }
  // Só os campos públicos que o SEO precisa — nada de fornecedor.
  return {
    id,
    name: f.name,
    price: f.price,
    category: typeof f.category === "string" ? f.category : undefined,
    stock: typeof f.stock === "number" ? f.stock : 0,
    photoUrl: typeof f.photoUrl === "string" ? f.photoUrl : undefined,
    description:
      typeof f.description === "string" ? f.description : undefined,
    createdAt: typeof f.createdAt === "number" ? f.createdAt : undefined,
  };
}

function toProductFields(
  id: string,
  f: Record<string, unknown>
): SeoProduct | null {
  if (!id || typeof f.name !== "string" || typeof f.price !== "number") {
    return null;
  }
  return {
    id,
    name: f.name,
    price: f.price,
    category: typeof f.category === "string" ? f.category : undefined,
    stock: typeof f.stock === "number" ? f.stock : 0,
    photoUrl: typeof f.photoUrl === "string" ? f.photoUrl : undefined,
    description:
      typeof f.description === "string" ? f.description : undefined,
    createdAt: typeof f.createdAt === "number" ? f.createdAt : undefined,
  };
}

/** Banco Admin p/ SEO, ou null p/ usar a REST pública (fallback
 *  sem service account, ou credencial inválida — dado público,
 *  a REST continua válida e o erro já foi logado). */
function adminDbForSeo() {
  try {
    const { db } = getServerDb();
    return db && db.mode === "admin" ? db : null;
  } catch {
    return null;
  }
}

function firestoreBase(): { base: string; key: string } | null {
  const key = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!key || !project) return null;
  return {
    base: `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`,
    key,
  };
}

async function firestoreGet(path: string): Promise<unknown | null> {
  const cfg = firestoreBase();
  if (!cfg) return null;
  try {
    const sep = path.includes("?") ? "&" : "?";
    const res = await fetch(`${cfg.base}/${path}${sep}key=${cfg.key}`, {
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchProductSeo(
  id: string
): Promise<SeoProduct | null> {
  const db = adminDbForSeo();
  if (db) {
    try {
      const snap = await db.getDoc("products", id);
      return snap.exists && snap.data
        ? toProductFields(snap.id, snap.data)
        : null;
    } catch {
      // Cai p/ a REST pública abaixo.
    }
  }
  const data = (await firestoreGet(
    `products/${encodeURIComponent(id)}`
  )) as FirestoreDoc | null;
  return data ? toProduct(data) : null;
}

export async function fetchProductsSeo(): Promise<SeoProduct[]> {
  const db = adminDbForSeo();
  if (db) {
    try {
      const docs = await db.list("products", { limit: 300 });
      return docs
        .map((d) => (d.data ? toProductFields(d.id, d.data) : null))
        .filter((p): p is SeoProduct => p !== null);
    } catch {
      // Cai p/ a REST pública abaixo.
    }
  }
  const data = (await firestoreGet("products?pageSize=300")) as {
    documents?: FirestoreDoc[];
  } | null;
  if (!data?.documents) return [];
  return data.documents
    .map(toProduct)
    .filter((p): p is SeoProduct => p !== null);
}

/** Média/contagem de avaliações REAIS do produto. Sem avaliação,
 *  devolve count 0 e o JSON-LD omite aggregateRating. */
export async function fetchReviewStatsSeo(
  productId: string
): Promise<{ avg: number; count: number }> {
  const db = adminDbForSeo();
  if (db) {
    try {
      const docs = await db.queryEq("reviews", "productId", productId);
      let sum = 0;
      let count = 0;
      for (const d of docs) {
        const rating = d.data?.rating;
        if (typeof rating === "number") {
          sum += rating;
          count += 1;
        }
      }
      return { avg: count ? sum / count : 0, count };
    } catch {
      // Cai p/ a REST pública abaixo.
    }
  }
  const data = (await firestoreGet("reviews?pageSize=300")) as {
    documents?: FirestoreDoc[];
  } | null;
  if (!data?.documents) return { avg: 0, count: 0 };
  let sum = 0;
  let count = 0;
  for (const doc of data.documents) {
    const f = parseFields(doc.fields ?? {});
    if (f.productId === productId && typeof f.rating === "number") {
      sum += f.rating;
      count += 1;
    }
  }
  return { avg: count ? sum / count : 0, count };
}

export function productDescription(p: SeoProduct): string {
  const price = p.price.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  const base = (p.description ?? "").trim();
  const tail = `${p.name} por ${price} na Filipe Importados. Pague com Pix ou cartão em até 12x. Frete calculado pelo CEP.`;
  const text = base ? `${base} ${tail}` : tail;
  return text.length > 300 ? `${text.slice(0, 297).trimEnd()}...` : text;
}
