// Frete por CEP — Filipe Importados.
//
// O frete NÃO é o frete exato da Shopee (não existe conexão para isso:
// cada vendedor tem seu próprio frete). É uma TABELA DO LOJISTA, por
// tamanho (P/M/G) e região, guardada no Firestore (coleção "settings",
// documento "freight") e editável na área do lojista (aba "Frete").
// O frete cobrado é o do MAIOR produto do pedido.
//
// O CEP só serve para descobrir a cidade e o estado do cliente, via
// ViaCEP (gratuito, sem chave): https://viacep.com.br/ws/{cep}/json/
// A partir da UF, a loja descobre a região e o frete da tabela.
// Se o ViaCEP falhar, o cliente escolhe o estado manualmente.

import type { FreightRegion, ProductSize } from "./types";

export const FREIGHT_REGIONS: FreightRegion[] = [
  "Nordeste",
  "Sudeste",
  "Sul",
  "Centro-Oeste",
  "Norte",
];

export type FreightTable = Record<FreightRegion, number>;

/** Tabela de frete por tamanho: um valor por região para cada
 *  tamanho (P = pequeno, M = médio, G = grande). */
export type FreightBySize = Record<ProductSize, FreightTable>;

// Valores iniciais por tamanho — baseados no frete real da Shopee
// consultado em 07/12/2026 (Entrega Padrão, sem cupom), com margem:
// P = maior frete dos leves (cabo V8, película, adaptador OTG);
// M = maior frete dos médios (smartwatch D18S, mini caixa de som);
// G = maior frete dos grandes (caixa Amvox 150W, ventilador 50cm).
// O lojista pode mudar na aba "Frete".
export const DEFAULT_FREIGHT_BY_SIZE: FreightBySize = {
  P: {
    Nordeste: 16,
    Sudeste: 10,
    Sul: 12,
    "Centro-Oeste": 15,
    Norte: 24,
  },
  M: {
    Nordeste: 25,
    Sudeste: 12,
    Sul: 18,
    "Centro-Oeste": 25,
    Norte: 36,
  },
  G: {
    Nordeste: 44,
    Sudeste: 28,
    Sul: 33,
    "Centro-Oeste": 42,
    Norte: 64,
  },
};

// Tabela única (tamanho P) — valores iniciais antigos, mantidos para
// compatibilidade com quem ainda usa uma tabela só.
export const DEFAULT_FREIGHT: FreightTable = {
  ...DEFAULT_FREIGHT_BY_SIZE.P,
};

const SIZE_ORDER: Record<ProductSize, number> = { P: 0, M: 1, G: 2 };

/** Tamanho de um produto; sem o campo, vale "P" (pequeno). */
export function productSize(p: {
  size?: ProductSize | string;
}): ProductSize {
  return p.size === "M" || p.size === "G" ? p.size : "P";
}

/** O maior tamanho entre os produtos — o frete é cobrado pelo maior. */
export function largestSize(
  products: { size?: ProductSize | string }[]
): ProductSize {
  let best: ProductSize = "P";
  for (const p of products) {
    const s = productSize(p);
    if (SIZE_ORDER[s] > SIZE_ORDER[best]) best = s;
  }
  return best;
}

/** Limites para identificar o tamanho do produto pelo peso e pelas
 *  medidas: pequeno cabe num pacote leve e curto; médio é o meio-termo;
 *  grande é tudo que passa de 2 kg ou tem um lado maior que 45 cm. */
export const SIZE_LIMITS = {
  P: { maxWeightKg: 0.5, maxSideCm: 25 },
  M: { maxWeightKg: 2, maxSideCm: 45 },
};

/** Identifica o tamanho (P/M/G) de um produto pelo peso e pelas
 *  medidas. Vale o MAIOR dos dois critérios: basta o peso OU o maior
 *  lado passar do limite para subir de tamanho. Sem peso e sem
 *  medidas, vale "P" (pequeno). */
export function classifySize(input: {
  weightKg?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
}): ProductSize {
  const weight =
    typeof input.weightKg === "number" && Number.isFinite(input.weightKg)
      ? input.weightKg
      : null;
  const sides = [input.lengthCm, input.widthCm, input.heightCm].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v)
  );
  const maxSide = sides.length > 0 ? Math.max(...sides) : null;
  if (weight === null && maxSide === null) return "P";
  const fitsP =
    (weight === null || weight <= SIZE_LIMITS.P.maxWeightKg) &&
    (maxSide === null || maxSide <= SIZE_LIMITS.P.maxSideCm);
  if (fitsP) return "P";
  const fitsM =
    (weight === null || weight <= SIZE_LIMITS.M.maxWeightKg) &&
    (maxSide === null || maxSide <= SIZE_LIMITS.M.maxSideCm);
  if (fitsM) return "M";
  return "G";
}

/** Frete da tabela por tamanho para uma região. */
export function freightForSizeRegion(
  bySize: FreightBySize,
  size: ProductSize,
  region: FreightRegion
): number {
  return freightForRegion(bySize[size] ?? bySize.P, region);
}

const UF_TO_REGION: Record<string, FreightRegion> = {
  AC: "Norte",
  AP: "Norte",
  AM: "Norte",
  PA: "Norte",
  RO: "Norte",
  RR: "Norte",
  TO: "Norte",
  AL: "Nordeste",
  BA: "Nordeste",
  CE: "Nordeste",
  MA: "Nordeste",
  PB: "Nordeste",
  PE: "Nordeste",
  PI: "Nordeste",
  RN: "Nordeste",
  SE: "Nordeste",
  GO: "Centro-Oeste",
  MT: "Centro-Oeste",
  MS: "Centro-Oeste",
  DF: "Centro-Oeste",
  ES: "Sudeste",
  MG: "Sudeste",
  RJ: "Sudeste",
  SP: "Sudeste",
  PR: "Sul",
  RS: "Sul",
  SC: "Sul",
};

export const ALL_UFS = Object.keys(UF_TO_REGION).sort();

export function regionFromUF(uf: string): FreightRegion | null {
  return UF_TO_REGION[uf.toUpperCase()] ?? null;
}

export function freightForRegion(
  table: FreightTable,
  region: FreightRegion
): number {
  const value = table[region];
  return typeof value === "number" && value >= 0 ? value : DEFAULT_FREIGHT[region];
}

export type CepLookup = {
  cep: string; // só dígitos, 8
  city: string;
  uf: string;
  region: FreightRegion;
};

/** Consulta o ViaCEP (grátis, sem chave) e devolve cidade/UF/região. */
export async function lookupCep(cepDigits: string): Promise<CepLookup> {
  const cep = cepDigits.replace(/\D/g, "");
  if (cep.length !== 8) {
    throw new Error("Digite um CEP com 8 números.");
  }
  let res: Response;
  try {
    res = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
  } catch {
    throw new Error(
      "Não consegui consultar o CEP agora. Escolha o estado abaixo."
    );
  }
  const data = (await res.json().catch(() => ({}))) as {
    erro?: boolean;
    localidade?: string;
    uf?: string;
  };
  if (!res.ok || data.erro || !data.uf) {
    throw new Error(
      "CEP não encontrado. Confira os números ou escolha o estado abaixo."
    );
  }
  const region = regionFromUF(data.uf);
  if (!region) {
    throw new Error("Não encontrei a região desse estado.");
  }
  return {
    cep,
    city: data.localidade || "",
    uf: data.uf,
    region,
  };
}

/** Configuração de frete: a tabela por tamanho e região (pública,
 *  settings/freight.bySize, entregue ao navegador pela rota
 *  /api/store-settings) e o CEP de origem (privado,
 *  settings_private/freight — só servidor, p/ cotar o frete real
 *  dos Correios via Melhor Envio). */
export type FreightSettings = {
  bySize: FreightBySize;
  originCep?: string; // só dígitos, 8
};

function cloneBySize(bySize: FreightBySize): FreightBySize {
  return {
    P: { ...bySize.P },
    M: { ...bySize.M },
    G: { ...bySize.G },
  };
}

/** Interpreta a tabela por tamanho salva (settings/freight.bySize),
 *  completando com os valores iniciais o que faltar/estiver inválido.
 *  Usado pela leitura do navegador (carrinho) e pela do servidor
 *  (src/lib/freightServer.ts). */
export function parseFreightBySize(saved: unknown): FreightBySize {
  const bySize = cloneBySize(DEFAULT_FREIGHT_BY_SIZE);
  const obj = (saved ?? null) as Record<string, unknown> | null;
  if (obj && typeof obj === "object") {
    for (const size of ["P", "M", "G"] as const) {
      const table = obj[size] as Record<string, unknown> | undefined;
      if (!table || typeof table !== "object") continue;
      for (const region of FREIGHT_REGIONS) {
        const value = Number(table[region]);
        if (Number.isFinite(value) && value >= 0) {
          bySize[size][region] = value;
        }
      }
    }
  }
  return bySize;
}

/** Lê a tabela de frete p/ o NAVEGADOR (carrinho) pela rota do
 *  servidor /api/store-settings: só settings/freight.bySize, em
 *  whitelist. O cliente não lê settings direto (regras finais
 *  negam; decisão da migração Firestore, 2026-12-21) e o CEP de
 *  origem (settings_private/freight) nunca sai do servidor.
 *  Salvar frete é rota de servidor do admin (/api/admin/freight),
 *  nunca escrita direta do navegador. Falha = tabela inicial. */
export async function loadFreightSettings(): Promise<FreightSettings> {
  try {
    const res = await fetch("/api/store-settings?only=freight");
    if (!res.ok) throw new Error("store-settings indisponível");
    const data = (await res.json().catch(() => null)) as {
      freight?: { bySize?: unknown };
    } | null;
    return { bySize: parseFreightBySize(data?.freight?.bySize) };
  } catch {
    return { bySize: cloneBySize(DEFAULT_FREIGHT_BY_SIZE) };
  }
}

/** Formata o CEP digitado como 12345-678 enquanto o cliente digita. */
export function formatCep(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}
