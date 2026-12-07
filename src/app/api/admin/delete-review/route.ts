import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { deleteDoc, doc } from "firebase/firestore";
import { getDb } from "@/lib/firebase";

// Exclusão de avaliação pelo lojista.
// POST { reviewId } -> { ok: true }.
// Só o lojista (cookie "fi_admin", da senha do admin) pode chamar.
export async function POST(req: Request) {
  const isAdmin = cookies().get("fi_admin")?.value === "1";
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
