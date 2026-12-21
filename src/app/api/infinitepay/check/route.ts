import { NextResponse } from "next/server";
import { getServerDb } from "@/lib/firestoreServer";
import {
  checkPayment,
  findOrderByCode,
  markOrderPaid,
} from "@/lib/infinitepay";
import { notifyLojinhaOrderPaid } from "@/lib/lojinhasServer";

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

  // Pedido de lojinha parceira (código LJ-): confirma em
  // /payment_check e avisa o Worker p/ liberar na lojinha. Sem
  // LOJINHAS_ADMIN_SECRET, não libera e o erro fica no log.
  if (code.startsWith("LJ-")) {
    try {
      const result = await checkPayment({
        order_nsu: code,
        transaction_nsu,
        slug,
      });
      if (!result.paid) return NextResponse.json({ paid: false });
      const notified = await notifyLojinhaOrderPaid({
        code,
        transactionNsu: transaction_nsu,
        slug,
        captureMethod: result.capture_method,
        installments: result.installments,
      });
      return NextResponse.json({
        paid: true,
        lojinhaNotified: notified.ok,
        ...(notified.ok
          ? {}
          : {
              error:
                "Pagamento confirmado, mas a lojinha ainda não foi avisada. Avise a loja no WhatsApp com o código do pedido.",
            }),
      });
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

  const { db, configError } = getServerDb();
  if (!db) {
    return NextResponse.json(
      {
        paid: false,
        error: configError ?? "Firebase não configurado no servidor.",
      },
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
  if (found.order.status !== "aguardando_pagamento" && found.order.status !== "cancelado") {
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
