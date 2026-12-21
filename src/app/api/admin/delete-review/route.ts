import { NextResponse } from "next/server";
import { isAdminAuthed } from "@/lib/adminSession";
import { deleteDoc, doc } from "firebase/firestore";
import { getDb } from "@/lib/firebase";

// Exclusão de avaliação pelo lojista.
// POST { reviewId } -> { ok: true }.
// Só o lojista (cookie de sessão ASSINADO, da senha do admin) pode chamar.
export async function POST(req: Request) {
  const isAdmin = isAdminAuthed();
  if (!isAdmin) {
    return NextResponse.json(
      { ok: false, error: "Acesso negado. Entre na área do lojista." },
      { status: 401 }
    );
  }

  const { reviewId } = (await req.json().catch(() => ({}))) as {
    reviewId?: string;
  };
  if (!reviewId) {
    return NextResponse.json(
      { ok: false, error: "Avaliação não informada." },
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
    await deleteDoc(doc(db, "reviews", reviewId));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Não foi possível excluir a avaliação.",
      },
      { status: 500 }
    );
  }
}
