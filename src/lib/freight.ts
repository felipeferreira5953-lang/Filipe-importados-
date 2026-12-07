// Frete por CEP — Filipe Importados.
//
// O frete NÃO é o frete exato da Shopee (não existe conexão para isso:
// cada vendedor tem seu próprio frete). É uma TABELA DO LOJISTA, por
// região, guardada no Firestore (coleção "settings", documento
// "freight") e editável na área do lojista (aba "Frete").
//
// O CEP só serve para descobrir a cidade e o estado do cliente, via
// ViaCEP (gratuito, sem chave): https://viacep.com.br/ws/{cep}/json/
// A partir da UF, a loja descobre a região e o frete da tabela.
// Se o ViaCEP falhar, o cliente escolhe o estado manualmente.

import { doc, getDoc, setDoc, type Firestore } from "firebase/firestore";
import type { FreightRegion } from "./types";

export const FREIGHT_REGIONS: FreightRegion[] = [
  "Nordeste",
  "Sudeste",
  "Sul",
  "Centro-Oeste",
  "Norte",
];

export type FreightTable = Record<FreightRegion, number>;

// Valores iniciais sugeridos — o lojista pode mudar na aba "Frete".
export const DEFAULT_FREIGHT: FreightTable = {
  Nordeste: 15,
  Sudeste: 20,
  Sul: 22,
  "Centro-Oeste": 22,
  Norte: 30,
};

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

/** Lê a tabela de frete do Firestore; sem documento, usa os valores iniciais. */
export async function loadFreightTable(db: Firestore): Promise<FreightTable> {
  const settings = await loadFreightSettings(db);
  return settings.table;
}

/** Salva a tabela de frete no Firestore (coleção "settings").
 *  Preserva o CEP de origem que já estiver salvo no documento. */
export async function saveFreightTable(
  db: Firestore,
  table: FreightTable
): Promise<void> {
  const current = await loadFreightSettings(db);
  await saveFreightSettings(db, { table, originCep: current.originCep });
}

/** Tudo que fica no documento "settings/freight": a tabela por região
 *  e o CEP de origem (de onde o pacote sai — necessário para cotar o
 *  frete real dos Correios via Melhor Envio). */
export type FreightSettings = {
  table: FreightTable;
  originCep?: string; // só dígitos, 8
};

/** Lê as configurações de frete do Firestore. */
export async function loadFreightSettings(
  db: Firestore
): Promise<FreightSettings> {
  try {
    const snap = await getDoc(doc(db, "settings", "freight"));
    const data = snap.data() as
      | (Partial<FreightTable> & { originCep?: unknown })
      | undefined;
    if (!data) return { table: { ...DEFAULT_FREIGHT } };
    const table = { ...DEFAULT_FREIGHT };
    for (const region of FREIGHT_REGIONS) {
      const value = Number(data[region]);
      if (Number.isFinite(value) && value >= 0) table[region] = value;
    }
    const originCep =
      typeof data.originCep === "string"
        ? data.originCep.replace(/\D/g, "")
        : "";
    return {
      table,
      ...(originCep.length === 8 ? { originCep } : {}),
    };
  } catch {
    return { table: { ...DEFAULT_FREIGHT } };
  }
}

/** Salva tabela + CEP de origem no Firestore (coleção "settings"). */
export async function saveFreightSettings(
  db: Firestore,
  settings: FreightSettings
): Promise<void> {
  await setDoc(doc(db, "settings", "freight"), {
    ...settings.table,
    ...(settings.originCep ? { originCep: settings.originCep } : {}),
  });
}

/** Formata o CEP digitado como 12345-678 enquanto o cliente digita. */
export function formatCep(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}
