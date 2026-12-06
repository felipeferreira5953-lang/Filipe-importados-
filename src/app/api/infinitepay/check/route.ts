import { NextResponse } from "next/server";
import { getDb } from "@/lib/firebase";
import {
  checkPayment,
  findOrderByCode,
  markOrderPaid,
} from "@/lib/infinitepay";

// Confirmação manual do pagamento (volta do cliente da InfinitePay).
// POST { code, transaction_nsu, slug } -> { paid: boolean }.
// A página do pedido chama esta rota quando volta com
// ?retorno=infinitepay&transaction_nsu=...&slug=...
// Igual ao webhook: só marca como pago quando /payment_check
// responder paid: true.
export async function POST(req: Request) {
  const { code, transaction_nsu, slug } = (await req.json().catch(
    () => ({})
  )) as {
    code?: string;
    transaction_nsu?: string;
    slug?: string;
  };
  if (!code) {
    return NextResponse.json(
      { paid: false, error: "Código do pedido não informado." },
      { status: 400 }
    );
  }

  const db = getDb();
  if (!db) {
    return NextResponse.json(
      { paid: false, error: "Firebase não configurado no servidor." },
      { status: 500 }
    );
  }
  const found = await findOrderByCode(db, code);
  if (!found) {
    return NextResponse.json(
      { paid: false, error: "Pedido não encontrado." },
      { status: 404 }
    );
  }
  if (found.order.status === "pagamento_confirmado") {
    return NextResponse.json({ paid: true, alreadyPaid: true });
  }

  try {
    const result = await checkPayment({
      order_nsu: code,
      transaction_nsu,
      slug,
    });
    if (result.paid) {
      await markOrderPaid(db, found.id, {
        transaction_nsu,
        slug,
        capture_method: result.capture_method,
        installments: result.installments,
      });
    }
    return NextResponse.json({ paid: result.paid });
  } catch (err) {
    return NextResponse.json(
      {
        paid: false,
        error:
          err instanceof Error
            ? err.message
            : "Não foi possível confirmar o pagamento.",
      },
      { status: 500 }
    );
  }
}
