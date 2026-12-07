import { NextResponse } from "next/server";
import { doc, setDoc } from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import { subscriptionDocId } from "@/lib/pushServer";

// Salva a inscrição de notificações push do navegador.
// POST { subscription: { endpoint, keys: { p256dh, auth } } }
// -> { ok: true }. O documento fica na coleção pushSubscriptions,
// com id = SHA-256 do endpoint (a mesma inscrição sempre cai no
// mesmo documento, sem duplicar).
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    subscription?: {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
    };
  } | null;
  const sub = body?.subscription;
  if (
    !sub ||
    typeof sub.endpoint !== "string" ||
    !sub.endpoint.startsWith("https://") ||
    typeof sub.keys?.p256dh !== "string" ||
    !sub.keys.p256dh ||
    typeof sub.keys?.auth !== "string" ||
    !sub.keys.auth
  ) {
    return NextResponse.json(
      { ok: false, error: "Inscrição inválida." },
      { status: 400 }
    );
  }

  const db = getDb();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: "Firebase não configurado no servidor." },
      { status: 500 }
    );
  }

  try {
    await setDoc(doc(db, "pushSubscriptions", subscriptionDocId(sub.endpoint)), {
      endpoint: sub.endpoint,
      keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
      createdAt: new Date().toISOString(),
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Não foi possível salvar a inscrição.",
      },
      { status: 500 }
    );
  }
}
