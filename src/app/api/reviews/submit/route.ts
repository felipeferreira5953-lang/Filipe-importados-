import { NextResponse } from "next/server";
import {
  addDoc,
  collection,
  getDocs,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { getDb } from "@/lib/firebase";

// Envio de avaliação de produto.
// POST { productId, name, whatsapp?, rating, comment }
//   -> { ok: true, verified: boolean }
//
// Validação: nome 2–50 caracteres, nota 1–5, comentário 3–500
// caracteres, WhatsApp opcional (só dígitos, 10–15).
// Verificação ("Compra verificada"): o WhatsApp informado bate com
// um pedido com pagamento confirmado que contém este produto.
// Sem WhatsApp, a avaliação é publicada sem o selo.
// Se o mesmo WhatsApp já avaliou este produto, a avaliação é
// atualizada em vez de duplicada.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    productId?: string;
    name?: string;
    whatsapp?: string;
    rating?: number;
    comment?: string;
  };

  const productId = String(body.productId || "").trim();
  const name = String(body.name || "").trim();
  const comment = String(body.comment || "").trim();
  const rating = Number(body.rating);
  const whatsapp = String(body.whatsapp || "").replace(/\D/g, "");

  if (!productId) {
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
  if (whatsapp && (whatsapp.length < 10 || whatsapp.length > 15)) {
    return NextResponse.json(
      { ok: false, error: "WhatsApp inválido." },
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
    // Verificação: pedido pago com este WhatsApp contendo o produto.
    // Só filtra por WhatsApp (um campo) p/ não precisar de índice
    // composto; o resto é filtrado aqui no código.
    let verified = false;
    if (whatsapp) {
      const ordersSnap = await getDocs(
        query(collection(db, "orders"), where("whatsapp", "==", whatsapp))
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
    }

    const data = {
      productId,
      name,
      rating,
      comment,
      whatsapp: whatsapp || null,
      verified,
      createdAt: Date.now(),
    };

    // Mesmo WhatsApp + produto: atualiza a avaliação em vez de duplicar.
    // Só filtra por WhatsApp (um campo) p/ não precisar de índice
    // composto; o produto é filtrado aqui no código.
    if (whatsapp) {
      const existing = await getDocs(
        query(collection(db, "reviews"), where("whatsapp", "==", whatsapp))
      );
      const same = existing.docs.find(
        (d) => (d.data() as { productId?: string }).productId === productId
      );
      if (same) {
        await updateDoc(same.ref, data);
        return NextResponse.json({ ok: true, verified });
      }
    }

    await addDoc(collection(db, "reviews"), data);
    return NextResponse.json({ ok: true, verified });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Não foi possível salvar a avaliação.",
      },
      { status: 500 }
    );
  }
}
