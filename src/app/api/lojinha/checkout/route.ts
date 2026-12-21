import { NextResponse } from "next/server";
import {
  createCheckoutLink,
  hasInfinitePayApiKey,
  type InfinitePayItem,
} from "@/lib/infinitepay";
import { createLojinhaOrder } from "@/lib/lojinhasServer";
import { workerProductId } from "@/lib/lojinhas";
import { FREIGHT_REGIONS } from "@/lib/freight";
import type { FreightRegion } from "@/lib/types";

// Checkout de lojinha parceira — SÓ no servidor.
// POST { requestId, customer: { name, whatsapp, address, cep },
//        freightRegion, items: [{ productId, quantity, size? }] }
//   -> { ok, code, url, order: { code, sellerName, total, freight,
//        freightToConfirm, status } }
//
// 1. Cria o pedido no Worker/D1 (o preço é recalculado lá; a loja
//    nunca manda preço). requestId é a chave de idempotência: nova
//    tentativa com o mesmo requestId não duplica o pedido.
// 2. Cria o link InfinitePay igual ao fluxo do Felipe:
//    order_nsu = código LJ-, assured_installments = 0, volta p/
//    /pedido-lojinha/<code>?retorno=infinitepay e o MESMO webhook
//    (/api/infinitepay/webhook), que reconhece o código LJ- e avisa
//    o Worker.
// 3. Se o InfinitePay falhar/não estiver configurado, o pedido NÃO
//    se perde: devolve url: null e o cliente cai no Pix manual da
//    página /pedido-lojinha/<code>.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    requestId?: unknown;
    customer?: {
      name?: unknown;
      whatsapp?: unknown;
      address?: unknown;
      cep?: unknown;
    };
    freightRegion?: unknown;
    items?: unknown;
  };

  const requestId =
    typeof body.requestId === "string" && body.requestId
      ? body.requestId.slice(0, 100)
      : "";
  const customer = {
    name: typeof body.customer?.name === "string" ? body.customer.name.trim() : "",
    whatsapp:
      typeof body.customer?.whatsapp === "string"
        ? body.customer.whatsapp.replace(/\D/g, "")
        : "",
    address:
      typeof body.customer?.address === "string"
        ? body.customer.address.trim()
        : "",
    cep:
      typeof body.customer?.cep === "string"
        ? body.customer.cep.replace(/\D/g, "")
        : "",
  };
  const freightRegion =
    typeof body.freightRegion === "string" &&
    (FREIGHT_REGIONS as string[]).includes(body.freightRegion)
      ? (body.freightRegion as FreightRegion)
      : null;
  const items = (Array.isArray(body.items) ? body.items : [])
    .map((raw) => {
      const item = (raw ?? {}) as {
        productId?: unknown;
        quantity?: unknown;
        size?: unknown;
      };
      return {
        productId:
          typeof item.productId === "string"
            ? workerProductId(item.productId)
            : "",
        quantity:
          typeof item.quantity === "number" && item.quantity > 0
            ? Math.min(999, Math.floor(item.quantity))
            : 0,
        ...(typeof item.size === "string" && item.size
          ? { size: item.size.slice(0, 50) }
          : {}),
      };
    })
    .filter((i) => i.productId && i.quantity > 0);

  if (!requestId) {
    return NextResponse.json(
      { ok: false, error: "Pedido sem identificação. Recarregue a página." },
      { status: 400 }
    );
  }
  if (!customer.name || !customer.whatsapp || !customer.address) {
    return NextResponse.json(
      { ok: false, error: "Preencha nome, WhatsApp e endereço de entrega." },
      { status: 400 }
    );
  }
  if (customer.whatsapp.length < 10 || customer.whatsapp.length > 13) {
    return NextResponse.json(
      { ok: false, error: "WhatsApp inválido (com DDD)." },
      { status: 400 }
    );
  }
  if (customer.cep.length !== 8) {
    return NextResponse.json(
      { ok: false, error: "Digite seu CEP completo (8 números)." },
      { status: 400 }
    );
  }
  if (!freightRegion) {
    return NextResponse.json(
      {
        ok: false,
        error: "Digite seu CEP para calcular o frete (ou escolha o estado).",
      },
      { status: 400 }
    );
  }
  if (items.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Seu carrinho está vazio." },
      { status: 400 }
    );
  }

  let order;
  try {
    order = await createLojinhaOrder({
      requestId,
      customer,
      freightRegion,
      items,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "A lojinha não aceitou o pedido agora. Tente de novo.",
      },
      { status: 502 }
    );
  }

  const summary = {
    code: order.code,
    sellerName: order.sellerName ?? null,
    total: order.total,
    freight: typeof order.freight === "number" ? order.freight : 0,
    freightToConfirm: Boolean(order.freightToConfirm),
    status: order.status ?? "aguardando_pagamento",
  };

  // Pedido já pago/cancelado (retry idempotente depois do desfecho):
  // NÃO gera link novo — pagar de novo um pedido encerrado travaria a
  // confirmação no Worker. O cliente cai na página do pedido e vê o
  // status real.
  if (summary.status !== "aguardando_pagamento") {
    return NextResponse.json({ ok: true, code: order.code, url: null, order: summary });
  }

  // Valor mínimo do InfinitePay é R$ 1,00: abaixo disso, Pix manual.
  if (!(order.total >= 1)) {
    return NextResponse.json({ ok: true, code: order.code, url: null, order: summary });
  }

  // Itens do checkout: os do pedido (preço recalculado no Worker) +
  // frete como item separado, igual ao fluxo do Felipe. Se a soma
  // não bater com o total do pedido, cobra o total num item só —
  // o valor cobrado é sempre o total que o Worker calculou.
  const freight = summary.freight;
  const orderItems: InfinitePayItem[] = (order.items ?? [])
    .filter(
      (i) =>
        typeof i.price === "number" &&
        i.price >= 0 &&
        typeof i.quantity === "number" &&
        i.quantity > 0
    )
    .map((i) => ({
      description: (i.name || `Produto da lojinha`).slice(0, 200),
      price: Math.round((i.price as number) * 100),
      quantity: Math.floor(i.quantity),
    }));
  if (freight > 0) {
    orderItems.push({
      description: `Frete (${freightRegion})`,
      price: Math.round(freight * 100),
      quantity: 1,
    });
  }
  const itemsTotalCents = orderItems.reduce(
    (sum, i) => sum + i.price * i.quantity,
    0
  );
  const checkoutItems: InfinitePayItem[] =
    orderItems.length > 0 &&
    Math.abs(itemsTotalCents - Math.round(order.total * 100)) <= 1
      ? orderItems
      : [
          {
            description: `Pedido ${order.code}${
              order.sellerName ? ` — ${order.sellerName}` : ""
            }`.slice(0, 200),
            price: Math.round(order.total * 100),
            quantity: 1,
          },
        ];

  const origin = new URL(req.url).origin;
  try {
    const { url } = await createCheckoutLink({
      order_nsu: order.code,
      items: checkoutItems,
      redirect_url: `${origin}/pedido-lojinha/${encodeURIComponent(
        order.code
      )}?retorno=infinitepay`,
      webhook_url: `${origin}/api/infinitepay/webhook`,
      customer: { name: customer.name, phone_number: customer.whatsapp },
      // Igual ao fluxo do Felipe: assured_installments 0 = taxa do
      // parcelamento repassada ao cliente em todas as parcelas.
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
    return NextResponse.json({ ok: true, code: order.code, url, order: summary });
  } catch {
    // Pedido criado, link não: Pix manual na página do pedido.
    return NextResponse.json({ ok: true, code: order.code, url: null, order: summary });
  }
}
