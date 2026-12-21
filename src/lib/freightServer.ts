// Cotação de frete no servidor — usada pela rota de cotação
// (/api/freight/quote, só exibição) E pelo checkout
// (/api/checkout, valor cobrado). Uma regra só: o frete exibido e
// o frete cobrado saem do mesmo cálculo, a partir dos produtos
// lidos no servidor.
//
// 1. Sem token do Melhor Envio (MELHOR_ENVIO_TOKEN), sem CEP de
//    origem ou com algum produto sem peso/dimensões: tabela por
//    tamanho e região do lojista.
// 2. Com tudo configurado: frete REAL dos Correios via Melhor
//    Envio (PAC e SEDEX), com opções p/ o cliente escolher.
// 3. Se a API do Melhor Envio falhar: cai para a tabela (nunca
//    trava o checkout).
// O token do Melhor Envio NUNCA vai para o cliente.

import type { ServerDb } from "./firestoreServer";
import {
  freightForSizeRegion,
  largestSize,
  parseFreightBySize,
  type FreightSettings,
} from "./freight";
import type {
  FreightQuoteOption,
  FreightRegion,
  Product,
} from "./types";

// Mínimos dos Correios para o pacote: o Melhor Envio rejeita
// pacotes abaixo disso, por isso os valores são ajustados p/ cima.
const MIN_WEIGHT_KG = 0.1;
const MIN_LENGTH_CM = 16;
const MIN_WIDTH_CM = 11;
const MIN_HEIGHT_CM = 2;

export type FreightQuote = {
  source: "table" | "melhorenvio";
  /** Frete padrão (tabela, ou a opção mais barata do Melhor Envio). */
  freight: number;
  region: FreightRegion;
  options?: FreightQuoteOption[];
};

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

/**
 * Cota o frete dos itens que PAGAM frete (quem chama já separou
 * frete grátis/a combinar). Lista vazia = frete 0.
 */
/**
 * Configuração de frete lida no SERVIDOR (Admin SDK ou fallback):
 * tabela pública settings/freight.bySize + CEP de origem privado
 * settings_private/freight. Documento legado ainda não migrado pode
 * ter o originCep dentro de settings/freight — ele é aceito como
 * reserva até a migração de dados mover e apagar de lá. Se a
 * leitura do privado falhar (ex.: regras fechadas sem service
 * account — fora da ordem da virada), cai na tabela sem Melhor
 * Envio em vez de quebrar o checkout.
 */
export async function loadFreightSettingsServer(
  db: ServerDb
): Promise<FreightSettings> {
  let bySize = parseFreightBySize(undefined);
  let legacyOriginCep = "";
  try {
    const snap = await db.getDoc("settings", "freight");
    bySize = parseFreightBySize(snap.data?.bySize);
    legacyOriginCep =
      typeof snap.data?.originCep === "string"
        ? snap.data.originCep.replace(/\D/g, "")
        : "";
  } catch {
    // Tabela inicial: cotação continua pela tabela padrão.
  }
  let originCep = "";
  let privateExists = false;
  try {
    const priv = await db.getDoc("settings_private", "freight");
    privateExists = priv.exists;
    originCep =
      typeof priv.data?.originCep === "string"
        ? priv.data.originCep.replace(/\D/g, "")
        : "";
  } catch {
    // Sem acesso ao privado: usa o legado (se houver) abaixo.
  }
  // Documento privado existente manda (inclusive CEP apagado de
  // propósito); o legado público só vale antes da migração.
  const cep = privateExists
    ? originCep
    : originCep.length === 8
      ? originCep
      : legacyOriginCep;
  return {
    bySize,
    ...(cep.length === 8 ? { originCep: cep } : {}),
  };
}

export async function quoteFreight(opts: {
  db: ServerDb;
  cepDigits: string;
  region: FreightRegion;
  shippable: { product: Product; quantity: number }[];
}): Promise<FreightQuote> {
  const { db, cepDigits, region, shippable } = opts;
  if (shippable.length === 0) {
    return { source: "table", freight: 0, region };
  }

  const settings = await loadFreightSettingsServer(db);
  const size = largestSize(shippable.map((e) => e.product));
  const tableQuote: FreightQuote = {
    source: "table",
    freight: freightForSizeRegion(settings.bySize, size, region),
    region,
  };

  const token = process.env.MELHOR_ENVIO_TOKEN || "";
  const originCep = settings.originCep || "";
  if (
    !token ||
    !originCep ||
    cepDigits.length !== 8 ||
    !shippable.every((e) => hasDimensions(e.product))
  ) {
    return tableQuote;
  }

  // Um único pacote com todos os itens: peso total somado e, para
  // as dimensões, a maior de cada medida entre os produtos. É uma
  // aproximação simples: com vários produtos o pacote real pode
  // ser maior que isso, e o frete real pode sair um pouco maior.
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
      return tableQuote;
    }
    const data = (await res.json().catch(() => null)) as Array<{
      id?: unknown;
      name?: unknown;
      price?: unknown;
      delivery_time?: unknown;
      error?: unknown;
      company?: { name?: unknown };
    }> | null;
    if (!Array.isArray(data)) return tableQuote;
    const options: FreightQuoteOption[] = data
      .filter(
        (s) =>
          !s.error &&
          s.price !== null &&
          s.price !== undefined &&
          Number(s.price) > 0
      )
      .map((s) => {
        const serviceName = typeof s.name === "string" ? s.name : "Correios";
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
    if (options.length === 0) return tableQuote;
    return {
      source: "melhorenvio",
      freight: options[0].price,
      region,
      options,
    };
  } catch (err) {
    console.error(
      "Falha ao cotar no Melhor Envio:",
      err instanceof Error ? err.message : err
    );
    return tableQuote;
  }
}
