import { NextResponse } from "next/server";
import { getServerDb } from "@/lib/firestoreServer";
import {
  checkPayment,
  findOrderByCode,
  markOrderPaid,
} from "@/lib/infinitepay";
import { notifyLojinhaOrderPaid } from "@/lib/lojinhasServer";

// Webhook do InfinitePay (Checkout Integrado).
//
// ATENÇÃO: o webhook da InfinitePay NÃO tem assinatura. Por isso NUNCA
// confiamos no aviso sozinho: todo aviso de pagamento é confirmado em
// POST /payment_check e o pedido só é liberado quando paid: true.
// Responder 200 rápido; fora de 2xx a InfinitePay reenvia o aviso.
// A API Key nunca aparece em logs nem em respostas.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { ok: false, error: "Corpo inválido." },
      { status: 400 }
    );
  }

  // Tolerância a nomes de campos (a InfinitePay usa order_nsu,
  // transaction_nsu e invoice_slug no webhook; outras integrações
  // podem mandar code / slug / event / type / status).
  const nested = (body.data as Record<string, unknown> | undefined) ?? {};
  const pick = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const v = body[key] ?? nested[key];
      if (typeof v === "string" && v) return v;
    }
    return undefined;
  };

  const code = pick("order_nsu", "orderNsu", "code", "order_code");
  const transactionNsu = pick("transaction_nsu", "transactionNsu");
  const slug = pick("invoice_slug", "slug");
  const event = pick("event", "type", "status");

  if (!code) {
    return NextResponse.json(
      { ok: false, error: "Código do pedido não informado." },
      { status: 400 }
    );
  }

  // Se há um evento e ele NÃO é de pagamento, não fazemos nada —
  // mas respondemos 200 para a InfinitePay não reenviar.
  // Eventos conhecidos: created, paid, settled, canceled,
  // refunded, payment_failed.
  if (event && event !== "paid" && event !== "settled") {
    return NextResponse.json({ ok: true, ignored: true, event });
  }

  // Pedido de lojinha parceira (código LJ-): não existe no
  // Firestore. Confirma em /payment_check igual ao pedido do Felipe
  // e, pago, avisa o Worker (PATCH com secret) p/ a lojinha liberar.
  // Sem LOJINHAS_ADMIN_SECRET o Worker NÃO é avisado e o erro fica
  // registrado no log do servidor (notifyLojinhaOrderPaid) — a
  // confirmação pode ser refeita pela rota /check.
  if (code.startsWith("LJ-")) {
    if (!transactionNsu && !slug) {
      return NextResponse.json({ ok: true, ignored: true });
    }
    try {
      const result = await checkPayment({
        order_nsu: code,
        transaction_nsu: transactionNsu,
        slug,
      });
      if (!result.paid) {
        return NextResponse.json({ ok: true, paid: false });
      }
      const notified = await notifyLojinhaOrderPaid({
        code,
        transactionNsu,
        slug,
        captureMethod: result.capture_method,
        installments: result.installments,
      });
      if (!notified.ok) {
        // Pago, mas a lojinha NÃO foi liberada: responder fora de 2xx
        // p/ a InfinitePay reenviar o aviso (a confirmação é
        // idempotente no Worker). Com 200, o pedido ficava pago e
        // travado, só com erro no log.
        return NextResponse.json(
          { ok: false, paid: true, lojinhaNotified: false },
          { status: 502 }
        );
      }
      return NextResponse.json({
        ok: true,
        paid: true,
        lojinhaNotified: true,
      });
    } catch {
      return NextResponse.json({ ok: true, paid: false });
    }
  }

  const { db, configError } = getServerDb();
  if (!db) {
    // Credencial presente mas inválida: 502 p/ a InfinitePay
    // reenviar o aviso depois da correção (a confirmação é
    // idempotente). Sem Firebase nenhum configurado, mantém o
    // 200 ignorado de sempre.
    if (configError) {
      return NextResponse.json(
        { ok: false, error: configError },
        { status: 502 }
      );
    }
    return NextResponse.json({ ok: true, ignored: true });
  }
  const found = await findOrderByCode(db, code);
  if (!found) {
    return NextResponse.json({ ok: true, ignored: true });
  }
  if (found.order.status !== "aguardando_pagamento" && found.order.status !== "cancelado") {
    return NextResponse.json({ ok: true, alreadyPaid: true });
  }

  // Sem os identificadores da transação não dá para confirmar em
  // /payment_check — respondemos 200 sem liberar o pedido. A
  // confirmação pode acontecer depois pela rota /check (volta do
  // cliente) ou por um novo aviso do webhook.
  if (!transactionNsu && !slug) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  try {
    const result = await checkPayment({
      order_nsu: code,
      transaction_nsu: transactionNsu,
      slug,
    });
    if (result.paid) {
      await markOrderPaid(db, found.id, {
        transaction_nsu: transactionNsu,
        slug,
        capture_method: result.capture_method,
        installments: result.installments,
      });
      return NextResponse.json({ ok: true, paid: true });
    }
    return NextResponse.json({ ok: true, paid: false });
  } catch {
    // Erro ao confirmar (ex.: InfinitePay fora do ar): respondemos
    // 200 para não gerar reenvio em loop; a confirmação pode ser
    // refeita pela rota /check quando o cliente voltar à loja.
    return NextResponse.json({ ok: true, paid: false });
  }
}
