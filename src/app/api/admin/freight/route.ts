import { adminError, adminOk, requireAdminDb } from "@/lib/adminApi";
import { DELETE_FIELD } from "@/lib/firestoreServer";
import { FREIGHT_REGIONS, parseFreightBySize } from "@/lib/freight";

// Salvar tabela de frete pelo admin antigo — SÓ servidor, só
// lojista logado. POST { bySize, originCep } -> { ok }
// A tabela (bySize) é pública: settings/freight. O CEP de origem
// é privado: settings_private/freight (coleção fechada nas regras
// novas). Transição igual à do produto: no fallback (sem service
// account, regras abertas) o originCep também fica no documento
// público, como hoje; com Admin SDK ele sai de lá ao salvar.
export async function POST(req: Request) {
  const { db, errorResponse } = requireAdminDb();
  if (!db) return errorResponse;

  const body = (await req.json().catch(() => ({}))) as {
    bySize?: unknown;
    originCep?: unknown;
  };

  // Valida cada valor antes de gravar: número finito >= 0 em
  // todos os tamanhos/regiões (parseFreightBySize completaria com
  // padrão em silêncio, o que esconderia erro de digitação).
  const raw = (body.bySize ?? {}) as Record<string, Record<string, unknown>>;
  for (const size of ["P", "M", "G"] as const) {
    for (const region of FREIGHT_REGIONS) {
      const value = Number(raw[size]?.[region]);
      if (!Number.isFinite(value) || value < 0) {
        return adminError(
          `Valor inválido para o frete ${size} — ${region}.`
        );
      }
    }
  }
  const bySize = parseFreightBySize(body.bySize);
  const originDigits =
    typeof body.originCep === "string"
      ? body.originCep.replace(/\D/g, "")
      : "";
  if (originDigits && originDigits.length !== 8) {
    return adminError("O CEP de origem tem que ter 8 números.");
  }

  try {
    await db.set(
      "settings",
      "freight",
      {
        bySize,
        ...(db.mode === "client-fallback" && originDigits
          ? { originCep: originDigits }
          : { originCep: DELETE_FIELD }),
      },
      { merge: true }
    );
    await db.set(
      "settings_private",
      "freight",
      originDigits
        ? { originCep: originDigits, updatedAt: Date.now() }
        : { originCep: DELETE_FIELD, updatedAt: Date.now() },
      { merge: true }
    );
    return adminOk({});
  } catch (err) {
    console.error(
      "Falha ao salvar frete no admin:",
      err instanceof Error ? err.message : err
    );
    return adminError("Não consegui salvar a tabela de frete.", 500);
  }
}
