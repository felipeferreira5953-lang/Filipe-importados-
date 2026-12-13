import { createHash } from "crypto";
import { NextResponse } from "next/server";

// Achados Shopee (afiliado) — Filipe Importados.
//
// GET /api/achados?keyword=fone&limit=10&page=1
//   keyword: termo de busca (padrão "ofertas")
//   limit:   quantas ofertas devolver (padrão 10, máximo 30)
//   page:    página das ofertas (padrão 1, máximo 20); a resposta
//            traz hasNextPage para o botão "Ver mais ofertas"
//
// Busca ofertas na Open API de afiliados da Shopee
// (productOfferV2, ordenado por maior comissão) e devolve JSON já
// mapeado para a seção de achados. Os links devolvidos (offerLink)
// já são os links de afiliado do lojista.
//
// Credenciais SÓ no servidor, via variáveis de ambiente:
//   SHOPEE_AFFILIATE_APP_ID e SHOPEE_AFFILIATE_SECRET
// Sem elas, a rota responde 503 e nada quebra no resto da loja.
//
// Assinatura exigida pela Shopee em cada chamada:
//   Authorization: SHA256 Credential={AppId}, Timestamp={segundos},
//                  Signature={sha256(AppId + Timestamp + Payload + Secret)}
// onde Payload é a string JSON EXATA do corpo enviado. Por isso o
// corpo é montado uma vez só, como string, e reusado na assinatura
// e no fetch. AppId, Secret e assinatura nunca são logados.

const SHOPEE_GRAPHQL_URL =
  "https://open-api.affiliate.shopee.com.br/graphql";

const DEFAULT_KEYWORD = "ofertas";
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 30;
const MAX_PAGE = 20;

// A página "Achados Shopee" do blog busca esta rota de outro
// domínio; sem este header o navegador bloqueia a leitura.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin":
    "https://achados-filipe-importados.vercel.app",
};

// sortType 2 = maior comissão primeiro (documentação pública da
// Open API de afiliados).
const SORT_HIGHEST_COMMISSION = 2;

const QUERY_FIELDS = `
      nodes {
        itemId
        productName
        priceMin
        priceMax
        priceDiscountRate
        commissionRate
        imageUrl
        productLink
        offerLink
        shopName
        ratingStar
        sales
      }
      pageInfo {
        page
        limit
        hasNextPage
      }
`;

type Offer = {
  itemId: string;
  name: string;
  priceMin: string | null;
  priceMax: string | null;
  discountRate: number | null;
  commissionRate: string | null;
  commission: string | null;
  imageUrl: string | null;
  productLink: string | null;
  offerLink: string | null;
  shopName: string | null;
  ratingStar: string | null;
  sales: number | null;
};

// A Shopee mistura tipos (número ou string) em vários campos;
// aqui tudo é lido de forma defensiva, sem confiar no formato.
function asString(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function mapOffer(node: unknown): Offer | null {
  if (!node || typeof node !== "object") return null;
  const n = node as Record<string, unknown>;
  const itemId = asString(n.itemId);
  const name = asString(n.productName);
  // Sem id ou sem nome, a oferta não serve para a vitrine.
  if (!itemId || !name) return null;
  return {
    itemId,
    name,
    priceMin: asString(n.priceMin),
    priceMax: asString(n.priceMax),
    discountRate: asNumber(n.priceDiscountRate),
    commissionRate: asString(n.commissionRate),
    commission: asString(n.commission),
    imageUrl: asString(n.imageUrl),
    productLink: asString(n.productLink),
    offerLink: asString(n.offerLink),
    shopName: asString(n.shopName),
    ratingStar: asString(n.ratingStar),
    sales: asNumber(n.sales),
  };
}

export async function GET(req: Request) {
  const appId = process.env.SHOPEE_AFFILIATE_APP_ID || "";
  const secret = process.env.SHOPEE_AFFILIATE_SECRET || "";
  if (!appId || !secret) {
    return NextResponse.json(
      { error: "afiliado nao configurado" },
      { status: 503, headers: CORS_HEADERS }
    );
  }

  const url = new URL(req.url);
  const keyword =
    url.searchParams.get("keyword")?.trim() || DEFAULT_KEYWORD;
  const rawLimit = Number(url.searchParams.get("limit"));
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), MAX_LIMIT)
      : DEFAULT_LIMIT;
  const rawPage = Number(url.searchParams.get("page"));
  const page =
    Number.isFinite(rawPage) && rawPage > 0
      ? Math.min(Math.floor(rawPage), MAX_PAGE)
      : 1;

  // Argumentos inline (formato dos exemplos que funcionam na Open
  // API); keyword escapada via JSON.stringify.
  const query =
    `query { productOfferV2(keyword: ${JSON.stringify(keyword)}, ` +
    `sortType: ${SORT_HIGHEST_COMMISSION}, page: ${page}, limit: ${limit}) ` +
    `{ ${QUERY_FIELDS} } }`;

  // Corpo montado uma vez só: a assinatura é sobre esta string exata.
  const payload = JSON.stringify({ query });

  // A Shopee às vezes demora (a primeira chamada do dia estourava
  // os 10s antigos e a página mostrava erro). Timeout de 25s e,
  // se falhar por rede/timeout ou HTTP 5xx, uma segunda tentativa
  // com assinatura nova (timestamp novo) antes de desistir.
  const SHOPEE_TIMEOUT_MS = 25000;
  const MAX_ATTEMPTS = 2;

  type AttemptResult =
    | { ok: true; data: unknown }
    | { ok: false; retryable: boolean; detail: string };

  async function attempt(): Promise<AttemptResult> {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHash("sha256")
      .update(`${appId}${timestamp}${payload}${secret}`)
      .digest("hex");
    try {
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        SHOPEE_TIMEOUT_MS
      );
      let res: Response;
      try {
        res = await fetch(SHOPEE_GRAPHQL_URL, {
          method: "POST",
          headers: {
            Authorization:
              `SHA256 Credential=${appId}, Timestamp=${timestamp}, ` +
              `Signature=${signature}`,
            "Content-Type": "application/json",
          },
          body: payload,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }
      if (!res.ok) {
        // Só o status vai para o log/resposta: nada de credencial.
        console.error("Shopee afiliados retornou HTTP", res.status);
        return {
          ok: false,
          retryable: res.status >= 500,
          detail: `HTTP ${res.status}`,
        };
      }
      const data = await res.json().catch(() => null);
      return { ok: true, data };
    } catch (err) {
      console.error(
        "Falha ao buscar achados na Shopee:",
        err instanceof Error ? err.message : err
      );
      return {
        ok: false,
        retryable: true,
        detail: "falha de rede ou timeout",
      };
    }
  }

  let result = await attempt();
  for (
    let tries = 1;
    !result.ok && result.retryable && tries < MAX_ATTEMPTS;
    tries++
  ) {
    result = await attempt();
  }
  if (!result.ok) {
    return NextResponse.json(
      { error: "shopee", detail: result.detail },
      { status: 502, headers: CORS_HEADERS }
    );
  }
  const data: unknown = result.data;

  const body = (data ?? {}) as {
    data?: {
      productOfferV2?: {
        nodes?: unknown;
        pageInfo?: { hasNextPage?: unknown };
      };
    };
    errors?: Array<{ message?: unknown }>;
  };

  // Erro GraphQL da Shopee (ex.: assinatura inválida, sem acesso à
  // Open API): devolve 502 com a mensagem resumida, sem credencial.
  if (Array.isArray(body.errors) && body.errors.length > 0) {
    const detail =
      asString(body.errors[0]?.message) || "erro desconhecido";
    console.error("Shopee afiliados retornou erro GraphQL:", detail);
    return NextResponse.json(
      { error: "shopee", detail },
      { status: 502, headers: CORS_HEADERS }
    );
  }

  const nodes = Array.isArray(body.data?.productOfferV2?.nodes)
    ? body.data.productOfferV2.nodes
    : [];
  const offers = nodes
    .map(mapOffer)
    .filter((offer): offer is Offer => offer !== null);

  // hasNextPage vem do pageInfo da Shopee; se ela não mandar,
  // estima pela página cheia (e nunca passa do teto de páginas).
  const rawHasNext = body.data?.productOfferV2?.pageInfo?.hasNextPage;
  const hasNextPage =
    page < MAX_PAGE &&
    (typeof rawHasNext === "boolean"
      ? rawHasNext
      : nodes.length >= limit);

  return NextResponse.json(
    {
      updatedAt: new Date().toISOString(),
      keyword,
      page,
      hasNextPage,
      offers,
    },
    {
      headers: {
        ...CORS_HEADERS,
        // Achado não precisa ser em tempo real: 30 min de cache no
        // CDN e mais 1h servindo o cache enquanto atualiza atrás.
        "Cache-Control":
          "public, s-maxage=1800, stale-while-revalidate=3600",
      },
    }
  );
}
