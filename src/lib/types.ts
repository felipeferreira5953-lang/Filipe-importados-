export type Product = {
  id: string;
  name: string;
  price: number; // em reais; preço do produto (o frete é calculado pelo CEP no checkout)
  category: string;
  stock: number;
  photoUrl?: string;
  description?: string;
  // Frete grátis: produto de fornecedor do Paraguai em que o lojista
  // não paga frete. Se TODOS os itens do carrinho forem assim, o
  // pedido não cobra frete; produto sem o campo cobra normalmente.
  freeShipping?: boolean;
  createdAt?: number;
};

export type OrderItem = {
  productId: string;
  name: string;
  price: number;
  quantity: number;
};

export type OrderStatus =
  | "aguardando_pagamento"
  | "pagamento_confirmado"
  | "em_preparacao"
  | "enviado"
  | "entregue"
  | "cancelado";

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  aguardando_pagamento: "Aguardando pagamento",
  pagamento_confirmado: "Pagamento confirmado",
  em_preparacao: "Em preparação",
  enviado: "Enviado",
  entregue: "Entregue",
  cancelado: "Cancelado",
};

export type Order = {
  id: string;
  code: string; // ex.: FI-1234 — código que o cliente usa em "Meus pedidos"
  customerName: string;
  whatsapp: string; // só números, ex.: 5581999999999
  address: string;
  items: OrderItem[];
  total: number;
  status: OrderStatus;
  paidMarkedByCustomer: boolean;
  receiptFileName?: string;
  receiptNote?: string;
  createdAt: number;
  // Pagamento automático via InfinitePay (Checkout Integrado).
  // "manual_pix" = Pix manual com a chave do lojista (fallback).
  paymentProvider?: "infinitepay" | "manual_pix";
  infinitepayUrl?: string;
  infinitepayTransactionNsu?: string;
  infinitepaySlug?: string;
  paymentConfirmedAt?: number;
  paymentMethod?: string; // ex.: "pix" ou "credit_card" (capture_method)
  installments?: number;
  // Baixa de estoque: o estoque SÓ baixa quando o pagamento é
  // confirmado (e uma única vez). Falso/absente = ainda não baixado.
  stockDecremented?: boolean;
  // Frete por CEP (tabela do lojista, por região). O total do pedido
  // é produtos + frete; o frete vai no Pix e no InfinitePay.
  cep?: string; // só dígitos, 8
  uf?: string;
  freightRegion?: FreightRegion;
  freightCity?: string;
  freight?: number; // em reais
};

/** Regiões da tabela de frete do lojista. */
export type FreightRegion =
  | "Norte"
  | "Nordeste"
  | "Centro-Oeste"
  | "Sudeste"
  | "Sul";

export type CartItem = {
  product: Product;
  quantity: number;
};
