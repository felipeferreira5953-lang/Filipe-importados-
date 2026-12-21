import { NextResponse } from "next/server";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import {
  CheckoutError,
  generateOrderCode,
  orderTotal,
  priceOrder,
  validateCheckoutInput,
} from "@/lib/checkoutCore";
import { lookupCep, regionFromUF } from "@/lib/freight";
import { quoteFreight } from "@/lib/freightServer";
import { verifyCustomerIdToken } from "@/lib/firebaseAuthServer";
import {
  createCheckoutLink,
  findOrderByCode,
  hasInfinitePayApiKey,
} from "@/lib/infinitepay";
import { allowRequest, clientIp } from "@/lib/rateLimit";
import { whatsappKey } from "@/lib/format";
import type { FreightRegion, Order, Product } from "@/lib/types";

// Checkout da loja própria — SÓ no servidor.
// POST { requestId, customer: { name, whatsapp, address, cep, uf? },
//        items: [{ productId, quantity, size? }],
//        freightOptionId?, idToken? }
//   -> { ok, code, url, order: { code, total, freight,
//        freightToConfirm, status } }
//
// O navegador NÃO manda preço, nome do produto, frete nem total:
// tudo é recalculado aqui a partir dos produtos lidos do Firestore
// (preço, estoque, tamanho, frete grátis/a combinar), da tabela de
// frete e da região derivada do CEP no servidor (ViaCEP; UF manual
// só se o ViaCEP falhar). Guest checkout continua igual; logado, o
// vínculo com a conta só entra com ID token verificado.
//
// Limite honesto (sem Admin SDK/credencial nova): o servidor lê e
// escreve o Firestore com o SDK cliente + config pública, igual ao
// navegador. Enquanto as regras estiverem abertas, um atacante
// ainda pode escrever direto no banco — esta rota fecha o caminho
// normal da loja; fechar o banco é regras + Admin SDK
// (firestore.rules.proposta). Nada aqui publica regra nem mexe em
// dado existente: só cria o pedido novo.

const NO_STORE = { "Cache-Control": "no-store" };

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { ok: false, error: message },
    { status, headers: NO_STORE }
  );
}

type OrderSummary = {
  code: string;
  total: number;
  freight: number;
  freightToConfirm: boolean;
  status: string;
};

function summaryOf(order: Order): OrderSummary {
  return {
    code: order.code,
    total: order.total,
    freight: typeof order.freight === "number" ? order.freight : 0,
    freightToConfirm: Boolean(order.freightToConfirm),
    status: order.status,
  };
}

/** Tenta criar o link InfinitePay do pedido. Falha/não configurado
 *  NÃO perde o pedido: devolve null e o cliente cai no Pix manual
 *  da página do pedido. */
async function tryCreatePaymentLink(
  db: NonNullable<ReturnType<typeof getDb>>,
  orderId: string,
  order: Order,
  origin: string
): Promise<string | null> {
  if (order.status !== "aguardando_pagamento" || !(order.total >= 1)) {
    return null;
  }
  if (order.infinitepayUrl) return order.infinitepayUrl;
  const items = order.items.map((item) => ({
    description: item.name.slice(0, 200),
    price: Math.round(item.price * 100),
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
      redirect_url: `${origin}/pedido/${encodeURIComponent(
        order.code
      )}?retorno=infinitepay`,
      webhook_url: `${origin}/api/infinitepay/webhook`,
      customer: { name: order.customerName, phone_number: order.whatsapp },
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
    await updateDoc(doc(db, "orders", orderId), {
      paymentProvider: "infinitepay",
      infinitepayUrl: url,
    });
    return url;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  if (!allowRequest(`checkout:${clientIp(req)}`, 20, 10 * 60 * 1000)) {
    return errorResponse(
      "Muitas tentativas seguidas. Espere um pouquinho e tente de novo.",
      429
    );
  }

  const body = (await req.json().catch(() => null)) as
    | (Record<string, unknown> & { idToken?: unknown })
    | null;
  if (!body) return errorResponse("Pedido inválido. Recarregue a página.", 400);

  let input;
  try {
    input = validateCheckoutInput(body);
  } catch (err) {
    return errorResponse(
      err instanceof Error ? err.message : "Pedido inválido.",
      err instanceof CheckoutError ? err.status : 400
    );
  }

  // Conta opcional: sem token = guest. Token inválido = erro claro
  // (nunca vincula o pedido a um uid não verificado).
  let customer: { uid: string; email?: string } | null = null;
  try {
    customer = await verifyCustomerIdToken(body.idToken);
  } catch (err) {
    return errorResponse(
      err instanceof Error
        ? err.message
        : "Sessão da conta inválida. Entre de novo ou compre sem conta.",
      401
    );
  }

  const db = getDb();
  if (!db) {
    return errorResponse("Firebase não configurado no servidor.", 500);
  }
  const origin = new URL(req.url).origin;

  try {
    // Idempotência: mesma tentativa (mesmo requestId + WhatsApp)
    // devolve o pedido já criado em vez de duplicar.
    const existingSnap = await getDocs(
      query(
        collection(db, "orders"),
        where("checkoutRequestId", "==", input.requestId)
      )
    );
    const existingDoc = existingSnap.docs[0];
    if (existingDoc) {
      const existing = {
        id: existingDoc.id,
        ...(existingDoc.data() as Omit<Order, "id">),
      } as Order;
      if (whatsappKey(existing.whatsapp) !== whatsappKey(input.customer.whatsapp)) {
        return errorResponse(
          "Este pedido já foi criado com outro WhatsApp. Recarregue a página.",
          409
        );
      }
      const url = await tryCreatePaymentLink(db, existing.id, existing, origin);
      return NextResponse.json(
        { ok: true, code: existing.code, url, order: summaryOf(existing) },
        { headers: NO_STORE }
      );
    }

    // Produtos lidos no servidor — preço/estoque daqui, nunca do
    // navegador.
    const productsById = new Map<string, Product | null>();
    for (const productId of new Set(input.items.map((i) => i.productId))) {
      const snap = await getDoc(doc(db, "products", productId));
      productsById.set(
        productId,
        snap.exists()
          ? ({ id: snap.id, ...(snap.data() as Omit<Product, "id">) } as Product)
          : null
      );
    }
    const priced = priceOrder(input.items, productsById);

    // Região derivada do CEP NO SERVIDOR. UF manual só entra se o
    // ViaCEP falhar (cliente escolheu o estado na tela).
    let uf = "";
    let city = "";
    let region: FreightRegion | null = null;
    try {
      const found = await lookupCep(input.customer.cep);
      uf = found.uf;
      city = found.city;
      region = found.region;
    } catch {
      if (input.customer.uf) {
        region = regionFromUF(input.customer.uf);
        if (region) uf = input.customer.uf;
      }
    }
    if (!region) {
      return errorResponse(
        "Não consegui identificar seu CEP. Confira os números ou escolha o estado abaixo.",
        400
      );
    }

    // Frete recalculado: tabela ou Melhor Envio re-cotado. Se o
    // cliente escolheu uma opção real, ela precisa existir na
    // re-cotação — o preço cobrado é o da re-cotação, não o da tela.
    let freight = 0;
    let freightService: string | undefined;
    if (priced.shippable.length > 0) {
      const quote = await quoteFreight({
        db,
        cepDigits: input.customer.cep,
        region,
        shippable: priced.shippable,
      });
      if (quote.source === "melhorenvio" && quote.options?.length) {
        const chosen = input.freightOptionId
          ? quote.options.find((o) => o.id === input.freightOptionId)
          : quote.options[0];
        if (!chosen) {
          return errorResponse(
            "A opção de frete escolhida mudou. Confira o frete no carrinho e tente de novo.",
            409
          );
        }
        freight = chosen.price;
        freightService = chosen.name;
      } else {
        freight = quote.freight;
      }
    }
    if (!Number.isFinite(freight) || freight < 0) {
      return errorResponse("Não consegui calcular o frete agora. Tente de novo.", 502);
    }

    const total = orderTotal(priced.subtotal, freight);
    if (!(total > 0)) {
      return errorResponse("Pedido sem valor. Fale com a loja no WhatsApp.", 400);
    }

    // Código não adivinhável, com conferência de unicidade.
    let code = "";
    for (let attempt = 0; attempt < 5 && !code; attempt++) {
      const candidate = generateOrderCode();
      if (!(await findOrderByCode(db, candidate))) code = candidate;
    }
    if (!code) {
      return errorResponse("Não consegui criar o pedido agora. Tente de novo.", 502);
    }

    const order: Omit<Order, "id"> = {
      code,
      checkoutRequestId: input.requestId,
      ...(customer ? { customerUid: customer.uid } : {}),
      ...(customer?.email ? { customerEmail: customer.email } : {}),
      customerName: input.customer.name,
      whatsapp: input.customer.whatsapp,
      address: input.customer.address,
      items: priced.orderItems,
      total,
      status: "aguardando_pagamento",
      paidMarkedByCustomer: false,
      paymentProvider: "manual_pix",
      stockDecremented: false,
      freight,
      createdAt: Date.now(),
      ...(priced.anyFreightToConfirm ? { freightToConfirm: true } : {}),
      ...(freightService ? { freightService } : {}),
      cep: input.customer.cep,
      ...(uf ? { uf } : {}),
      freightRegion: region,
      ...(city ? { freightCity: city } : {}),
    };
    // Vínculo com a conta: as regras atuais só aceitam customerUid
    // de quem está logado NO navegador; o servidor (SDK cliente,
    // sem sessão) pode ser recusado ao gravar o uid verificado.
    // Nesse caso o pedido nasce como guest (código + WhatsApp
    // funciona igual) em vez de perder a venda — o vínculo volta
    // na fase Admin SDK/regras. Nunca grava uid não verificado.
    let accountLinked = Boolean(customer);
    let ref;
    try {
      ref = await addDoc(collection(db, "orders"), order);
    } catch (err) {
      const codeErr =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code ?? "")
          : "";
      if (!customer || !codeErr.includes("permission-denied")) throw err;
      accountLinked = false;
      const guestOrder = { ...order };
      delete guestOrder.customerUid;
      delete guestOrder.customerEmail;
      ref = await addDoc(collection(db, "orders"), guestOrder);
      Object.assign(order, guestOrder);
      delete (order as Partial<Order>).customerUid;
      delete (order as Partial<Order>).customerEmail;
    }
    const created = { id: ref.id, ...order } as Order;
    const url = await tryCreatePaymentLink(db, ref.id, created, origin);

    return NextResponse.json(
      { ok: true, code, url, accountLinked, order: summaryOf(created) },
      { headers: NO_STORE }
    );
  } catch (err) {
    if (err instanceof CheckoutError) {
      return errorResponse(err.message, err.status);
    }
    console.error(
      "Falha no checkout:",
      err instanceof Error ? err.message : err
    );
    return errorResponse(
      "Não foi possível criar o pedido agora. Tente de novo em instantes.",
      502
    );
  }
}
