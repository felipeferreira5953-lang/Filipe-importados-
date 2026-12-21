import { NextResponse } from "next/server";
import { isAdminAuthed } from "@/lib/adminSession";
import { getServerDb } from "@/lib/firestoreServer";
import { confirmPaymentAndDecrementStock } from "@/lib/infinitepay";

// Confirmação manual do pagamento pelo lojista (Pix manual).
// POST { orderId } -> { ok: true, alreadyConfirmed?: boolean }.
//
// Só o lojista (cookie de sessão ASSINADO, da senha do admin) pode chamar.
// Usa a mesma transação da confirmação automática: marca o pedido
// como pagamento_confirmado E baixa o estoque uma única vez.
// Se o pedido já estava confirmado, não baixa o estoque de novo
// (pedidos antigos, confirmados antes desta mudança, não são
// alterados).
export async function POST(req: Request) {
  const isAdmin = isAdminAuthed();
  if (!isAdmin) {
    return NextResponse.json(
      { ok: false, error: "Acesso negado. Entre na área do lojista." },
      { status: 401 }
    );
  }

  const { orderId } = (await req.json().catch(() => ({}))) as {
    orderId?: string;
  };
  if (!orderId) {
    return NextResponse.json(
      { ok: false, error: "Pedido não informado." },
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
    const result = await confirmPaymentAndDecrementStock(db, orderId, {});
    return NextResponse.json({
      ok: true,
      alreadyConfirmed: result === "already-confirmed",
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Não foi possível confirmar o pagamento.",
      },
      { status: 500 }
    );
  }
}
