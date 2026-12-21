import { createHash } from "crypto";
import { NextResponse } from "next/server";
import {
  addDoc,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { getDb } from "@/lib/firebase";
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
// (Hash de telefone é reversível por força bruta offline — melhor
// que texto puro no documento público, mas o fechamento de verdade
// é regras fechadas + Admin SDK. Avaliações antigas com WhatsApp em
// texto puro são migradas p/ hash quando o cliente avalia de novo.)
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

  const db = getDb();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: "Firebase não configurado no servidor." },
      { status: 500 }
    );
  }

  try {
    const productSnap = await getDoc(doc(db, "products", productId));
    if (!productSnap.exists()) {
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
        const ordersSnap = await getDocs(
          query(collection(db, "orders"), where("whatsapp", "==", variant))
        );
        verified = ordersSnap.docs.some((d) => {
          const o = d.data() as {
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

    const data = {
      productId,
      name,
      rating,
      comment,
      whatsappHash,
      verified,
      createdAt: Date.now(),
    };

    // Mesmo WhatsApp + produto: atualiza em vez de duplicar.
    // Procura pelo hash (novo) e pelo texto puro (legado); ao
    // atualizar um legado, apaga o WhatsApp em texto puro dele.
    if (whatsappHash) {
      const key = whatsappKey(whatsappRaw);
      const candidates = [
        ...(await getDocs(
          query(
            collection(db, "reviews"),
            where("whatsappHash", "==", whatsappHash)
          )
        )).docs,
        ...(await getDocs(
          query(collection(db, "reviews"), where("whatsapp", "==", key))
        )).docs,
        ...(await getDocs(
          query(collection(db, "reviews"), where("whatsapp", "==", `55${key}`))
        )).docs,
      ];
      const same = candidates.find(
        (d) => (d.data() as { productId?: string }).productId === productId
      );
      if (same) {
        await updateDoc(same.ref, { ...data, whatsapp: deleteField() });
        return NextResponse.json({ ok: true, verified });
      }
    }

    await addDoc(collection(db, "reviews"), data);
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
