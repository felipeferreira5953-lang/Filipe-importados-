import { NextResponse } from "next/server";
import { doc, getDoc } from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import { FREIGHT_REGIONS, lookupCep } from "@/lib/freight";
import { quoteFreight } from "@/lib/freightServer";
import type { FreightRegion, Product } from "@/lib/types";

// Cotação de frete (só EXIBIÇÃO no carrinho).
// POST { cep, region?, items: [{ productId, quantity }] }
//   -> { source: "table", freight, region }
//   -> { source: "melhorenvio", options, region }
//
// O valor COBRADO é recalculado no checkout (/api/checkout) com o
// mesmo cálculo (src/lib/freightServer.ts) — preço/frete vindos do
// navegador nunca são aceitos lá. Produtos com frete grátis
// (Paraguai) e com frete a combinar não entram no pacote cotado.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    cep?: unknown;
    region?: unknown;
    items?: unknown;
  };
  const cepDigits =
    typeof body.cep === "string" ? body.cep.replace(/\D/g, "") : "";
  const rawItems = Array.isArray(body.items) ? body.items : [];
  const items = rawItems
    .map((i) => {
      const item = (i ?? {}) as { productId?: unknown; quantity?: unknown };
      return {
        productId: typeof item.productId === "string" ? item.productId : "",
        quantity:
          typeof item.quantity === "number" &&
          Number.isInteger(item.quantity) &&
          item.quantity > 0
            ? Math.min(99, item.quantity)
            : 1,
      };
    })
    .filter((i) => i.productId && !i.productId.startsWith("lj:"))
    .slice(0, 50);

  // Região: a que o cliente já mandou (ele já consultou o ViaCEP no
  // navegador ou escolheu o estado); senão, tenta o ViaCEP aqui.
  // Isto é só exibição — no checkout a região é derivada do CEP no
  // servidor, sem confiar neste valor.
  let region: FreightRegion | null =
    typeof body.region === "string" &&
    (FREIGHT_REGIONS as string[]).includes(body.region)
      ? (body.region as FreightRegion)
      : null;
  if (!region && cepDigits.length === 8) {
    try {
      region = (await lookupCep(cepDigits)).region;
    } catch {
      region = null;
    }
  }
  if (!region) {
    return NextResponse.json({ source: "table", freight: null, region: null });
  }

  const db = getDb();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: "Firebase não configurado no servidor." },
      { status: 500 }
    );
  }

  // Só os produtos do carrinho (não a coleção inteira), e só os que
  // pagam frete entram no pacote cotado.
  const shippable: { product: Product; quantity: number }[] = [];
  for (const item of items) {
    const snap = await getDoc(doc(db, "products", item.productId));
    if (!snap.exists()) continue;
    const product = {
      id: snap.id,
      ...(snap.data() as Omit<Product, "id">),
    } as Product;
    if (product.freeShipping || product.freightToConfirm) continue;
    const existing = shippable.find((e) => e.product.id === product.id);
    if (existing) existing.quantity += item.quantity;
    else shippable.push({ product, quantity: item.quantity });
  }

  const quote = await quoteFreight({ db, cepDigits, region, shippable });
  if (quote.source === "melhorenvio" && quote.options) {
    return NextResponse.json({
      source: "melhorenvio",
      options: quote.options,
      region: quote.region,
    });
  }
  return NextResponse.json({
    source: "table",
    freight: quote.freight,
    region: quote.region,
  });
}
