import { NextResponse } from "next/server";
import { parseFreightBySize } from "@/lib/freight";
import { getServerDb } from "@/lib/firestoreServer";
import { allowRequest, clientIp } from "@/lib/rateLimit";

// Configurações PÚBLICAS da loja p/ o navegador — SÓ servidor lê o
// Firestore (Admin SDK ou fallback), resposta em whitelist.
// GET /api/store-settings?only=categories -> { categories: string[] }
// GET /api/store-settings?only=freight    -> { freight: { bySize } }
// GET /api/store-settings                 -> os dois
//
// Decisão da migração (2026-12-21): em vez de abrir get público em
// settings nas regras finais, o navegador busca aqui. Assim
// settings continua negado p/ cliente (ninguém enumera a coleção
// nem lê campo privado esquecido num documento), e a rota só
// entrega categoria + tabela de frete por tamanho — NUNCA o CEP de
// origem (settings_private/freight) nem comissão/repasse.
// Sem Firebase configurado ou com leitura falhando, devolve os
// padrões (categorias vazias = vitrine usa a lista fixa; frete =
// tabela inicial), igual ao comportamento antigo no navegador.
export const dynamic = "force-dynamic";

function publicCategories(data: Record<string, unknown> | undefined) {
  const list = data?.categories;
  if (!Array.isArray(list)) return [];
  return list
    .filter((c): c is string => typeof c === "string")
    .map((c) => c.trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 100);
}

export async function GET(req: Request) {
  if (!allowRequest(`store-settings:${clientIp(req)}`, 120, 60_000)) {
    return NextResponse.json(
      { ok: false, error: "Muitas consultas. Tente de novo em instantes." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }
  const only = new URL(req.url).searchParams.get("only");
  const wantCategories = only !== "freight";
  const wantFreight = only !== "categories";

  const { db } = getServerDb();
  let categories: string[] = [];
  let bySize = parseFreightBySize(undefined);
  if (db) {
    const [categoriesSnap, freightSnap] = await Promise.all([
      wantCategories
        ? db.getDoc("settings", "categories").catch(() => null)
        : Promise.resolve(null),
      wantFreight
        ? db.getDoc("settings", "freight").catch(() => null)
        : Promise.resolve(null),
    ]);
    categories = publicCategories(categoriesSnap?.data);
    bySize = parseFreightBySize(freightSnap?.data?.bySize);
  }

  return NextResponse.json(
    {
      ok: true,
      ...(wantCategories ? { categories } : {}),
      ...(wantFreight ? { freight: { bySize } } : {}),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
