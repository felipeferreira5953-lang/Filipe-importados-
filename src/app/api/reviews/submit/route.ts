import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { DELETE_FIELD, getServerDb } from "@/lib/firestoreServer";
import { isValidWhatsapp, whatsappKey } from "@/lib/format";
import { allowRequest, clientIp } from "@/lib/rateLimit";

// Envio de avaliação de produto.
// POST { productId, name, whatsapp?, rating, comment }
//   -> { ok: true, verified: boolean }
//
// Validação: nome 2–50 caracteres, nota 1–5, comentário 3–500
// caracteres, WhatsApp opcional válido (DDD + número), produto
// precisa existir.
// Verificação ("Compra verificada"): o WhatsApp informado bate com
// um pedido com pagamento confirmado que contém este produto
// (com ou sem DDI 55). Sem WhatsApp, publica sem o selo.
// O WhatsApp NÃO é guardado em texto puro: só o hash dele, p/
// verificar a compra e não duplicar a avaliação do mesmo número.
// Com Admin SDK, o hash mora em review_private/{id} (coleção
// fechada nas regras novas) e o documento público reviews/ fica
// só com productId/nome/nota/comentário/verified/createdAt. No
// fallback (sem service account, regras ainda abertas) o hash
// também fica no documento público, como hoje, p/ nada quebrar
// antes da virada; a migração de dados limpa os antigos. Hash de
// telefone é reversível por força bruta offline — por isso ele
// não pode ficar em coleção de leitura pública.
export async function POST(req: Request) {
  if (!allowRequest(`reviews:${clientIp(req)}`, 20, 10 * 60 * 1000)) {
    return NextResponse.json(
      { ok: false, error: "Muitas tentativas seguidas. Espere um pouquinho." },
      { status: 429 }
    );
  }
  const body = (await req.json().catch(() => ({}))) as {
    productId?: string;
    name?: string;
    whatsapp?: string;
    rating?: number;
    comment?: string;
  };

  const productId = String(body.productId || "").trim().slice(0, 128);
  const name = String(body.name || "").trim();
  const comment = String(body.comment || "").trim();
  const rating = Number(body.rating);
  const whatsappRaw = String(body.whatsapp || "").trim();

  if (!productId || productId.startsWith("lj:")) {
    return NextResponse.json(
      { ok: false, error: "Produto não informado." },
      { status: 400 }
    );
  }
  if (name.length < 2 || name.length > 50) {
    return NextResponse.json(
      { ok: false, error: "Informe seu nome (2 a 50 letras)." },
      { status: 400 }
    );
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json(
      { ok: false, error: "Escolha de 1 a 5 estrelas." },
      { status: 400 }
    );
  }
  if (comment.length < 3 || comment.length > 500) {
    return NextResponse.json(
      { ok: false, error: "Escreva um comentário de 3 a 500 letras." },
      { status: 400 }
    );
  }
  if (whatsappRaw && !isValidWhatsapp(whatsappRaw)) {
    return NextResponse.json(
      { ok: false, error: "WhatsApp inválido (com DDD)." },
      { status: 400 }
    );
  }
  const whatsappHash = whatsappRaw
    ? createHash("sha256")
        .update(`filipe-importados-review:${whatsappKey(whatsappRaw)}`)
        .digest("hex")
    : null;

  const { db, configError } = getServerDb();
  if (!db) {
    return NextResponse.json(
      {
        ok: false,
        error: configError ?? "Firebase não configurado no servidor.",
      },
      { status: 500 }
    );
  }

  try {
    const productSnap = await db.getDoc("products", productId);
    if (!productSnap.exists) {
      return NextResponse.json(
        { ok: false, error: "Produto não encontrado." },
        { status: 404 }
      );
    }

    // Verificação: pedido pago com este WhatsApp contendo o produto.
    // Pedidos antigos guardaram o número como digitado (com ou sem
    // 55): consulta as duas formas. Só filtra por um campo p/ não
    // precisar de índice composto; o resto é filtrado aqui.
    let verified = false;
    if (whatsappRaw) {
      const key = whatsappKey(whatsappRaw);
      for (const variant of [key, `55${key}`]) {
        const orders = await db.queryEq("orders", "whatsapp", variant);
        verified = orders.some((d) => {
          const o = (d.data ?? {}) as {
            status?: string;
            items?: { productId?: string }[];
          };
          return (
            o.status === "pagamento_confirmado" &&
            Array.isArray(o.items) &&
            o.items.some((i) => i.productId === productId)
          );
        });
        if (verified) break;
      }
    }

    const publicData: Record<string, unknown> = {
      productId,
      name,
      rating,
      comment,
      verified,
      createdAt: Date.now(),
      // Fallback sem Admin SDK: hash no documento público, como
      // hoje (regras ainda abertas). Com Admin SDK, só no privado.
      ...(db.mode === "client-fallback" ? { whatsappHash } : {}),
    };

    // Mesmo WhatsApp + produto: atualiza em vez de duplicar.
    // Procura o hash em review_private (novo), no documento público
    // (fallback/legado) e pelo texto puro (legado); ao atualizar,
    // apaga WhatsApp/hash do documento público quando há Admin SDK.
    if (whatsappHash) {
      const key = whatsappKey(whatsappRaw);
      const privateHits = await db
        .queryEq("review_private", "whatsappHash", whatsappHash)
        .catch(() => []);
      const candidateIds = new Set<string>(privateHits.map((d) => d.id));
      for (const [field, value] of [
        ["whatsappHash", whatsappHash],
        ["whatsapp", key],
        ["whatsapp", `55${key}`],
      ] as const) {
        for (const d of await db.queryEq("reviews", field, value)) {
          candidateIds.add(d.id);
        }
      }
      for (const candidateId of candidateIds) {
        const existing = await db.getDoc("reviews", candidateId);
        if (!existing.exists) continue;
        if ((existing.data as { productId?: string })?.productId !== productId) {
          continue;
        }
        await db.update("reviews", candidateId, {
          ...publicData,
          ...(db.mode === "admin"
            ? { whatsapp: DELETE_FIELD, whatsappHash: DELETE_FIELD }
            : { whatsapp: DELETE_FIELD }),
        });
        await db
          .set(
            "review_private",
            candidateId,
            { whatsappHash, updatedAt: Date.now() },
            { merge: true }
          )
          .catch((err) =>
            console.error(
              "Falha ao gravar review_private:",
              err instanceof Error ? err.message : err
            )
          );
        return NextResponse.json({ ok: true, verified });
      }
    }

    const reviewId = await db.add("reviews", publicData);
    if (whatsappHash) {
      await db
        .set(
          "review_private",
          reviewId,
          { whatsappHash, updatedAt: Date.now() },
          { merge: true }
        )
        .catch((err) =>
          console.error(
            "Falha ao gravar review_private:",
            err instanceof Error ? err.message : err
          )
        );
    }
    return NextResponse.json({ ok: true, verified });
  } catch (err) {
    console.error(
      "Falha ao salvar avaliação:",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { ok: false, error: "Não foi possível salvar a avaliação." },
      { status: 500 }
    );
  }
}
