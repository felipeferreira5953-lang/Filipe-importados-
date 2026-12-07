import { NextResponse } from "next/server";
import { updateDoc, doc } from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import {
  createCheckoutLink,
  findOrderByCode,
  hasInfinitePayApiKey,
} from "@/lib/infinitepay";

// Cria o link de pagamento do InfinitePay (Checkout Integrado) para um
// pedido já criado no Firestore. POST { code } -> { url }.
// O cliente é redirecionado para essa URL e paga com Pix (0%) ou cartão
// em até 12x na página da InfinitePay. Se o InfinitePay não estiver
// configurado, devolve 503 e o checkout cai no Pix manual (fallback).
export async function POST(req: Request) {
  const { code } = (await req.json().catch(() => ({}))) as {
    code?: string;
  };
  if (!code) {
    return NextResponse.json(
      { ok: false, error: "Código do pedido não informado." },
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

  const found = await findOrderByCode(db, code);
  if (!found) {
    return NextResponse.json(
      { ok: false, error: "Pedido não encontrado." },
      { status: 404 }
    );
  }
  const { id, order } = found;

  if (!order.items?.length || !(order.total > 0)) {
    return NextResponse.json(
      { ok: false, error: "Pedido sem itens ou sem valor." },
      { status: 400 }
    );
  }
  if (order.total < 1) {
    return NextResponse.json(
      {
        ok: false,
        error: "O valor mínimo do InfinitePay é R$ 1,00.",
      },
      { status: 400 }
    );
  }

  const origin = new URL(req.url).origin;
  // O total do pedido já inclui o frete (produtos + frete). O frete
  // vai como um item separado no checkout, para o cliente ver o que
  // está pagando e o valor total bater com o pedido.
  const items = order.items.map((item) => ({
    description: item.name.slice(0, 200),
    price: Math.round(item.price * 100), // reais -> centavos
    quantity: item.quantity,
  }));
  if (order.freight && order.freight > 0) {
    items.push({
      description: `Frete (${order.freightRegion ?? "entrega"})`,
      price: Math.round(order.freight * 100),
      quantity: 1,
    });
  }
  try {
    const { url } = await createCheckoutLink({
      order_nsu: order.code,
      items,
      redirect_url: `${origin}/pedido/${order.code}?retorno=infinitepay`,
      webhook_url: `${origin}/api/infinitepay/webhook`,
      customer: {
        name: order.customerName,
        phone_number: order.whatsapp,
      },
      // As "options" só funcionam com API Key; sem ela o link básico
      // (só com handle) continua funcionando.
      // assured_installments: 0 = a taxa do parcelamento é repassada
      // ao cliente em TODAS as parcelas (o lojista recebe o valor
      // cheio do pedido). É o que a loja mostra no carrinho
      // ("em até 12x de R$ ..." já com as taxas). Sem isso, valeria
      // o padrão da conta do lojista, que pode ser diferente do
      // que a loja mostra — por isso o valor é fixado aqui.
      ...(hasInfinitePayApiKey()
        ? {
            options: {
              single_payment: true,
              require_delivery_address: false,
              assured_installments: 0,
            },
          }
        : {}),
    });

    await updateDoc(doc(db, "orders", id), {
      paymentProvider: "infinitepay",
      infinitepayUrl: url,
    });
    return NextResponse.json({ ok: true, url });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Não foi possível criar o pagamento no InfinitePay.",
      },
      { status: 503 }
    );
  }
}
