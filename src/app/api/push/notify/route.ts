import { createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { collection, deleteDoc, doc, getDocs } from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import { getWebPush } from "@/lib/pushServer";

// Envia uma notificação push para TODAS as inscrições salvas.
// POST { title, body, url?, tag? } com o cabeçalho
// x-push-secret igual a PUSH_NOTIFY_SECRET (variável de servidor).
// -> { ok: true, sent, removed, failed, total }.
//
// Inscrições que o serviço de push devolve como 404/410 (o
// aparelho cancelou ou expirou) são apagadas do Firestore.
// Sem o segredo correto, responde 401. Sem as chaves VAPID,
// responde 500 com erro claro.
export async function POST(req: Request) {
  const secret = process.env.PUSH_NOTIFY_SECRET || "";
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: "PUSH_NOTIFY_SECRET não configurado no servidor." },
      { status: 500 }
    );
  }
  const given = req.headers.get("x-push-secret") || "";
  const digest = (v: string) =>
    createHmac("sha256", "fi-push-secret-check").update(v).digest();
  if (!timingSafeEqual(digest(given), digest(secret))) {
    return NextResponse.json(
      { ok: false, error: "Não autorizado." },
      { status: 401 }
    );
  }

  const body = (await req.json().catch(() => null)) as {
    title?: unknown;
    body?: unknown;
    url?: unknown;
    tag?: unknown;
  } | null;
  if (
    !body ||
    typeof body.title !== "string" ||
    !body.title ||
    typeof body.body !== "string" ||
    !body.body
  ) {
    return NextResponse.json(
      { ok: false, error: "Informe title e body." },
      { status: 400 }
    );
  }
  const url =
    typeof body.url === "string" &&
    body.url.startsWith("/") &&
    !body.url.startsWith("//")
      ? body.url
      : "/";
  const tag = typeof body.tag === "string" && body.tag ? body.tag : undefined;

  const vp = getWebPush();
  if (!vp.ok) {
    return NextResponse.json({ ok: false, error: vp.error }, { status: 500 });
  }

  const db = getDb();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: "Firebase não configurado no servidor." },
      { status: 500 }
    );
  }

  const payload = JSON.stringify({ title: body.title, body: body.body, url, tag });
  let sent = 0;
  let removed = 0;
  let failed = 0;
  try {
    const snap = await getDocs(collection(db, "pushSubscriptions"));
    for (const d of snap.docs) {
      const data = d.data() as {
        endpoint?: unknown;
        keys?: { p256dh?: unknown; auth?: unknown };
      };
      if (
        typeof data.endpoint !== "string" ||
        !data.endpoint ||
        typeof data.keys?.p256dh !== "string" ||
        typeof data.keys?.auth !== "string"
      ) {
        failed++;
        continue;
      }
      try {
        await vp.webpush.sendNotification(
          {
            endpoint: data.endpoint,
            expirationTime: null,
            keys: {
              p256dh: data.keys.p256dh,
              auth: data.keys.auth,
            },
          },
          payload
        );
        sent++;
      } catch (err) {
        const status = (err as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) {
          await deleteDoc(doc(db, "pushSubscriptions", d.id)).catch(
            () => undefined
          );
          removed++;
        } else {
          failed++;
        }
      }
    }
    return NextResponse.json({
      ok: true,
      sent,
      removed,
      failed,
      total: snap.size,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Não foi possível enviar as notificações.",
      },
      { status: 500 }
    );
  }
}
