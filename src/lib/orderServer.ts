// Consulta de pedido da loja própria — SÓ SERVIDOR.
//
// Código do pedido SOZINHO não mostra nada: é preciso o WhatsApp
// da compra (igual a "Meus pedidos" sempre foi, mas agora conferido
// aqui, e a resposta é uma whitelist sem WhatsApp/e-mail/uid).
// O Pix manual (chave + payload) só entra na resposta de um pedido
// aguardando pagamento, depois dessa conferência.
//
// Limite honesto: sem Admin SDK, o servidor lê o Firestore com o
// SDK cliente e a config pública — ou seja, enquanto as regras do
// Firestore estiverem abertas, quem conhecer o projeto ainda lê os
// documentos direto no banco. Estas rotas fecham a loja (telas e
// respostas públicas); fechar o banco é a fase das regras +
// Admin SDK (ver firestore.rules.proposta).

import type { Firestore } from "firebase/firestore";
import { findOrderByCode } from "./infinitepay";
import { pixManualForOrder, type PixManual } from "./pixServer";
import { isOrderCodeShape } from "./checkoutCore";
import { whatsappKey } from "./format";
import type { Order, PublicOrder } from "./types";

export function toPublicOrder(
  order: Order,
  opts: { includeAddress?: boolean } = {}
): PublicOrder {
  return {
    code: order.code,
    status: order.status,
    customerName: order.customerName,
    items: (order.items ?? []).map((i) => ({
      productId: i.productId,
      name: i.name,
      price: i.price,
      quantity: i.quantity,
      ...(i.size ? { size: i.size } : {}),
    })),
    total: order.total,
    ...(typeof order.freight === "number" ? { freight: order.freight } : {}),
    ...(order.freightToConfirm ? { freightToConfirm: true } : {}),
    ...(order.freightService
      ? { freightService: order.freightService }
      : {}),
    ...(order.freightRegion ? { freightRegion: order.freightRegion } : {}),
    ...(order.cep ? { cep: order.cep } : {}),
    ...(order.trackingCode ? { trackingCode: order.trackingCode } : {}),
    paidMarkedByCustomer: Boolean(order.paidMarkedByCustomer),
    ...(order.installments ? { installments: order.installments } : {}),
    // Link de pagamento só enquanto aguardando: pedido pago/
    // cancelado não ganha link novo nem mostra o antigo.
    ...(order.status === "aguardando_pagamento" && order.infinitepayUrl
      ? { infinitepayUrl: order.infinitepayUrl }
      : {}),
    ...(opts.includeAddress && order.address
      ? { address: order.address }
      : {}),
    createdAt: order.createdAt,
  };
}

export type VerifiedOrder = {
  id: string;
  order: Order;
  publicOrder: PublicOrder;
  pix: PixManual | null;
};

/**
 * Busca o pedido e confere o WhatsApp. Devolve null tanto p/
 * código inexistente quanto p/ WhatsApp errado — a resposta não
 * revela se o código existe.
 */
export async function findOrderForCustomer(
  db: Firestore,
  rawCode: unknown,
  rawWhatsapp: unknown
): Promise<VerifiedOrder | null> {
  const code =
    typeof rawCode === "string" ? rawCode.trim().toUpperCase() : "";
  const whatsapp = typeof rawWhatsapp === "string" ? rawWhatsapp : "";
  if (!isOrderCodeShape(code) || !whatsappKey(whatsapp)) return null;
  const found = await findOrderByCode(db, code);
  if (!found) return null;
  if (whatsappKey(found.order.whatsapp || "") !== whatsappKey(whatsapp)) {
    return null;
  }
  return {
    id: found.id,
    order: found.order,
    publicOrder: toPublicOrder(found.order),
    pix:
      found.order.status === "aguardando_pagamento"
        ? pixManualForOrder(found.order)
        : null,
  };
}
