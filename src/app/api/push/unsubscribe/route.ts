import { NextResponse } from "next/server";
import { getServerDb } from "@/lib/firestoreServer";
import { subscriptionDocId } from "@/lib/pushServer";

// Apaga a inscrição de notificações push do navegador.
// POST { endpoint } -> { ok: true }.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    endpoint?: unknown;
  } | null;
  if (!body || typeof body.endpoint !== "string" || !body.endpoint) {
    return NextResponse.json(
      { ok: false, error: "Endpoint não informado." },
      { status: 400 }
    );
  }

  const { db, configError } = getServerDb();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: configError ?? "Firebase não configurado no servidor." },
      { status: 500 }
    );
  }

  try {
    await db.delete("pushSubscriptions", subscriptionDocId(body.endpoint));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Não foi possível apagar a inscrição.",
      },
      { status: 500 }
    );
  }
}
