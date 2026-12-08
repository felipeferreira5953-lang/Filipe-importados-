import { NextResponse } from "next/server";
import { collection, getDocs } from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import {
  FREIGHT_REGIONS,
  freightForSizeRegion,
  largestSize,
  loadFreightSettings,
  lookupCep,
  type FreightBySize,
} from "@/lib/freight";
import type {
  FreightQuoteOption,
  FreightRegion,
  Product,
  ProductSize,
} from "@/lib/types";

// Cotação de frete — Filipe Importados.
//
// POST { cep, region?, items: [{ productId, quantity }] }
//
// 1. Sem token do Melhor Envio (MELHOR_ENVIO_TOKEN), sem CEP de origem
//    ou com algum produto sem peso/dimensões: devolve o frete da tabela
//    por tamanho e região do lojista -> { source: "table", freight, region }.
// 2. Com tudo configurado: consulta o frete REAL dos Correios via
//    Melhor Envio (PAC e SEDEX) -> { source: "melhorenvio", options }.
// 3. Se a API do Melhor Envio falhar: cai para a tabela (nunca trava
//    o checkout).
//
// O token do Melhor Envio NUNCA vai para o cliente: ele só existe no
// servidor (variável de ambiente) e só é usado nesta rota.
// Produtos com frete grátis (Paraguai) e com frete a combinar não
// entram no pacote cotado.

// Mínimos dos Correios para o pacote: o Melhor Envio rejeita pacotes
// abaixo disso, por isso os valores são ajustados para cima aqui.
const MIN_WEIGHT_KG = 0.1;
const MIN_LENGTH_CM = 16;
const MIN_WIDTH_CM = 11;
const MIN_HEIGHT_CM = 2;

type TableQuote = {
  source: "table";
  freight: number | null;
  region: FreightRegion | null;
};

type MelhorEnvioQuote = {
  source: "melhorenvio";
  options: FreightQuoteOption[];
  region: FreightRegion | null;
};

function tableQuote(
  bySize: FreightBySize,
  size: ProductSize,
  region: FreightRegion | null
): TableQuote {
  return {
    source: "table",
    freight: region ? freightForSizeRegion(bySize, size, region) : null,
    region,
  };
}

function hasDimensions(p: Product): boolean {
  return (
    typeof p.weightKg === "number" &&
    p.weightKg > 0 &&
    typeof p.lengthCm === "number" &&
    p.lengthCm > 0 &&
    typeof p.widthCm === "number" &&
    p.widthCm > 0 &&
    typeof p.heightCm === "number" &&
    p.heightCm > 0
  );
}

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
      const item = i as { productId?: unknown; quantity?: unknown };
      return {
        productId: typeof item.productId === "string" ? item.productId : "",
        quantity:
          typeof item.quantity === "number" && item.quantity > 0
            ? Math.floor(item.quantity)
            : 1,
      };
    })
    .filter((i) => i.productId);

  // Região: a que o cliente já mandou (ele já consultou o ViaCEP no
  // navegador ou escolheu o estado); senão, tenta o ViaCEP aqui.
  let region: FreightRegion | null =
    typeof body.region === "string" &&
    (FREIGHT_REGIONS as string[]).includes(body.region)
      ? (body.region as FreightRegion)
      : null;
  if (!region && cepDigits.length === 8) {
    try {
      const found = await lookupCep(cepDigits);
      region = found.region;
    } catch {
      region = null;
    }
  }

  const db = getDb();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: "Firebase não configurado no servidor." },
      { status: 500 }
    );
  }

  const settings = await loadFreightSettings(db);
  const bySize = settings.bySize;

  // Sem CEP válido e sem região, nem a tabela consegue calcular.
  if (cepDigits.length !== 8 && !region) {
    return NextResponse.json(tableQuote(bySize, "P", null));
  }

  // Carrega os produtos e separa só os que pagam frete (os de frete
  // grátis do Paraguai e os de frete a combinar não entram no pacote
  // cotado).
  const snap = await getDocs(collection(db, "products"));
  const products = snap.docs.map(
    (d) => ({ id: d.id, ...(d.data() as Omit<Product, "id">) }) as Product
  );
  const byId = new Map(products.map((p) => [p.id, p]));
  const shippable = items
    .map((i) => ({ product: byId.get(i.productId), quantity: i.quantity }))
    .filter(
      (entry): entry is { product: Product; quantity: number } =>
        Boolean(entry.product) &&
        !entry.product!.freeShipping &&
        !entry.product!.freightToConfirm
    );

  // Só frete grátis ou a combinar no carrinho: frete zero (o cliente
  // nem deveria chamar esta rota nesse caso, mas não custa garantir).
  if (shippable.length === 0) {
    return NextResponse.json({ source: "table", freight: 0, region });
  }

  const token = process.env.MELHOR_ENVIO_TOKEN || "";
  const originCep = settings.originCep || "";

  // O frete da tabela é o do MAIOR produto que paga frete.
  const size = largestSize(shippable.map((e) => e.product));

  // Cotação real só com tudo configurado: token + CEP de origem +
  // peso e dimensões de TODOS os produtos que pagam frete. Sem isso,
  // cai na tabela por tamanho e região do lojista.
  if (!token || !originCep || !shippable.every((e) => hasDimensions(e.product))) {
    return NextResponse.json(tableQuote(bySize, size, region));
  }

  // Um único pacote com todos os itens: peso total somado e, para as
  // dimensões, a maior de cada medida entre os produtos. É uma
  // aproximação simples: com vários produtos o pacote real pode ser
  // maior que isso, e o frete real pode sair um pouco maior.
  const weight = Math.max(
    MIN_WEIGHT_KG,
    Math.round(
      shippable.reduce(
        (sum, e) => sum + (e.product.weightKg ?? 0) * e.quantity,
        0
      ) * 100
    ) / 100
  );
  const length = Math.max(
    MIN_LENGTH_CM,
    ...shippable.map((e) => e.product.lengthCm ?? 0)
  );
  const width = Math.max(
    MIN_WIDTH_CM,
    ...shippable.map((e) => e.product.widthCm ?? 0)
  );
  const height = Math.max(
    MIN_HEIGHT_CM,
    ...shippable.map((e) => e.product.heightCm ?? 0)
  );

  // Consulta o Melhor Envio (serviços 1 = PAC e 2 = SEDEX, Correios).
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let res: Response;
    try {
      res = await fetch(
        "https://www.melhorenvio.com.br/api/v2/me/shipment/calculate",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            from: { postal_code: originCep },
            to: { postal_code: cepDigits },
            package: { height, width, length, weight },
            options: { receipt: false, own_hand: false },
            services: "1,2",
          }),
          signal: controller.signal,
        }
      );
    } finally {
      clearTimeout(timeout);
    }
    if (!res.ok) {
      console.error("Melhor Envio retornou HTTP", res.status);
      return NextResponse.json(tableQuote(bySize, size, region));
    }
    const data = (await res.json().catch(() => null)) as
      | Array<{
          id?: unknown;
          name?: unknown;
          price?: unknown;
          delivery_time?: unknown;
          error?: unknown;
          company?: { name?: unknown };
        }>
      | null;
    if (!Array.isArray(data)) {
      return NextResponse.json(tableQuote(bySize, size, region));
    }
    const options: FreightQuoteOption[] = data
      .filter(
        (s) =>
          !s.error &&
          s.price !== null &&
          s.price !== undefined &&
          Number(s.price) > 0
      )
      .map((s) => {
        const serviceName =
          typeof s.name === "string" ? s.name : "Correios";
        const companyName =
          s.company && typeof s.company.name === "string"
            ? s.company.name
            : "";
        return {
          id: String(s.id ?? serviceName),
          name: companyName ? `${companyName} ${serviceName}` : serviceName,
          price: Number(s.price),
          ...(typeof s.delivery_time === "number"
            ? { deliveryTime: s.delivery_time }
            : {}),
        };
      })
      .sort((a, b) => a.price - b.price);
    if (options.length === 0) {
      return NextResponse.json(tableQuote(bySize, size, region));
    }
    const quote: MelhorEnvioQuote = { source: "melhorenvio", options, region };
    return NextResponse.json(quote);
  } catch (err) {
    // Melhor Envio fora do ar, timeout ou erro de rede: tabela.
    console.error(
      "Falha ao cotar no Melhor Envio:",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(tableQuote(bySize, size, region));
  }
}
