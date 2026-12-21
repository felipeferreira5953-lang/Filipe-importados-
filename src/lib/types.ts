/** Tamanho do produto para o frete por tamanho: P = pequeno,
 *  M = médio, G = grande. O frete cobrado no pedido é o do MAIOR
 *  produto do carrinho (que não tenha frete grátis). */
export type ProductSize = "P" | "M" | "G";

export const PRODUCT_SIZE_LABELS: Record<ProductSize, string> = {
  P: "Pequeno",
  M: "Médio",
  G: "Grande",
};

export type Product = {
  id: string;
  name: string;
  price: number; // em reais; preço do produto (o frete é calculado pelo CEP no checkout)
  category: string;
  // Subcategoria (ex.: sapato Feminino, Masculino ou Unissex).
  // Opcional; sem ela o produto aparece em todas as subcategorias
  // da categoria. Na vitrine, "Unissex" aparece tanto no filtro
  // Feminino quanto no Masculino.
  subcategory?: string;
  // Origem do produto (ex.: "Paraguai"). Quando preenchida, a
  // página do produto mostra o selo de importado com a bandeira.
  origin?: string;
  stock: number;
  photoUrl?: string;
  description?: string;
  // Link do anúncio do fornecedor (ex.: Shopee). SÓ o lojista vê,
  // no admin — o cliente não vê. Serve para o lojista ir direto ao
  // anúncio certo quando chega um pedido, sem pesquisar e sem o
  // risco de comprar o produto errado.
  supplierUrl?: string;
  // WhatsApp do fornecedor (só números, com DDI, ex.:
  // 5581999999999). SÓ o lojista vê, no admin: quando preenchido, o
  // pedido ganha um botão "Enviar ao fornecedor no WhatsApp" com a
  // mensagem do pedido já pronta.
  supplierWhatsapp?: string;
  // Tamanho para o frete por tamanho (P/M/G). Sem o campo, vale "P".
  size?: ProductSize;
  // Frete grátis: produto de fornecedor do Paraguai em que o lojista
  // não paga frete. Se TODOS os itens do carrinho forem assim, o
  // pedido não cobra frete; produto sem o campo cobra normalmente.
  freeShipping?: boolean;
  // Frete a combinar: o frete é combinado com o fornecedor na hora
  // da compra e confirmado no WhatsApp depois da compra — o cliente
  // não paga frete no checkout por este produto. Não combina com
  // frete grátis (um produto é um ou outro, nunca os dois).
  freightToConfirm?: boolean;
  // Tamanhos/opções (ex.: sapato 34, 35, 36...). Quando preenchido,
  // o cliente escolhe um antes de adicionar ao carrinho, e o tamanho
  // vai no pedido p/ o lojista pedir o certo ao fornecedor. Sem o
  // campo (ou vazio), o produto não tem escolha de tamanho. O estoque
  // continua sendo um só por produto, não por tamanho.
  sizes?: string[];
  // Peso e dimensões (só para produtos de marketplace, que TÊM frete):
  // servem para cotar o frete real dos Correios via Melhor Envio.
  // Produtos do Paraguai (frete grátis) não precisam preencher.
  // Peso em kg; dimensões em cm. Opcional — sem eles, o frete cai
  // na tabela por região do lojista.
  // Lojinha parceira (marketplace): produto vindo do Worker/D1 das
  // lojinhas, não do Firestore do Felipe. O id vem prefixado
  // ("lj:<uuid>") p/ nunca colidir com um id do Firestore. Produto
  // sem sellerId é do próprio Felipe (Filipe Importados).
  sellerId?: string;
  sellerName?: string;
  sellerSlug?: string;
  weightKg?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  createdAt?: number;
};

export type OrderItem = {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  // Tamanho escolhido pelo cliente (quando o produto tem opções).
  size?: string;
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

/** Perfil da conta OPCIONAL do cliente, salvo em users/{uid}.
 *  Cada cliente só lê/escreve o próprio documento (regras do
 *  Firestore). O endereço salvo pré-preenche o checkout, sempre
 *  editável. Sem conta, nada disto existe e a compra é igual. */
export type CustomerProfile = {
  name: string;
  email?: string;
  whatsapp?: string; // só números, com DDD
  cep?: string; // só dígitos, 8
  address?: string; // endereço completo de entrega
  createdAt?: number;
  updatedAt?: number;
};

export type Order = {
  id: string;
  code: string; // ex.: FI-7K3M9QX2AB — código não adivinhável que o cliente usa com o WhatsApp em "Meus pedidos" (pedidos antigos: FI-1234)
  // Idempotência do checkout: o mesmo requestId (tentativa repetida
  // do mesmo carrinho) não cria pedido duplicado no servidor.
  checkoutRequestId?: string;
  // Conta opcional: quando o cliente compra logado, o pedido guarda
  // o uid (e o e-mail) para aparecer em "Minha conta > Meus
  // pedidos". Pedido sem conta não tem estes campos e continua
  // sendo consultado por WhatsApp + código, como sempre.
  customerUid?: string;
  customerEmail?: string;
  customerName: string;
  whatsapp: string; // só números, ex.: 5581999999999
  address: string;
  items: OrderItem[];
  total: number;
  status: OrderStatus;
  // Código de rastreio do envio (Correios etc.), preenchido pelo
  // lojista no admin quando o fornecedor envia. O cliente vê o código
  // em "Meus pedidos" e na página do pedido, com link para rastrear.
  trackingCode?: string;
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
  // Frete a combinar: algum item do pedido tem frete a combinar — o
  // frete (R$ 0 no checkout) é confirmado no WhatsApp depois da
  // compra. Quando o pedido também tem frete cobrado, só parte do
  // frete fica para confirmar.
  freightToConfirm?: boolean;
  // Serviço escolhido na cotação real (ex.: "Correios PAC").
  // Só existe quando o frete veio do Melhor Envio.
  freightService?: string;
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
  // Tamanho escolhido pelo cliente (quando o produto tem opções).
  // O mesmo produto com tamanhos diferentes são linhas separadas.
  size?: string;
};

/** Avaliação de um produto, feita por um cliente.
 *  `verified` = o WhatsApp informado bate com um pedido com
 *  pagamento confirmado que contém este produto ("Compra
 *  verificada"). Sem WhatsApp, a avaliação aparece sem o selo.
 *  Avaliações começam vazias — nunca inventar avaliação falsa:
 *  as estrelas só aparecem quando clientes reais avaliarem. */
export type Review = {
  id: string;
  productId: string;
  name: string;
  rating: number; // 1 a 5
  comment: string;
  // Legado: avaliações antigas guardaram o WhatsApp em texto puro.
  // As novas guardam só o hash (whatsappHash) p/ verificar a compra
  // e não duplicar — o número não vai p/ a tela pública.
  whatsapp?: string;
  whatsappHash?: string;
  verified?: boolean;
  createdAt: number;
};

/** Pedido como o CLIENTE pode ver (resposta das rotas de consulta):
 *  sem WhatsApp, sem e-mail, sem uid, sem dados internos. O endereço
 *  só entra na consulta da conta logada (dono do pedido). */
export type PublicOrder = {
  code: string;
  status: OrderStatus;
  customerName: string;
  items: OrderItem[];
  total: number;
  freight?: number;
  freightToConfirm?: boolean;
  freightService?: string;
  freightRegion?: FreightRegion;
  cep?: string;
  trackingCode?: string;
  paidMarkedByCustomer: boolean;
  installments?: number;
  infinitepayUrl?: string;
  address?: string;
  createdAt: number;
};

/** Uma opção de frete da cotação real (Melhor Envio / Correios). */
export type FreightQuoteOption = {
  id: string; // id do serviço no Melhor Envio (ex.: "1" = PAC)
  name: string; // ex.: "Correios PAC"
  price: number; // em reais
  deliveryTime?: number; // prazo em dias úteis
};

/** Produto como vem da API pública do Worker das lojinhas
 *  (GET /api/public/products). É mapeado para `Product` (com id
 *  "lj:<uuid>") em src/lib/lojinhas.ts. */
export type LojinhaApiProduct = {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerSlug?: string;
  name: string;
  price: number; // em reais
  category: string;
  subcategory?: string;
  origin?: string;
  stock: number;
  photoUrl?: string;
  description?: string;
  size?: ProductSize;
  freeShipping?: boolean;
  freightToConfirm?: boolean;
  sizes?: string[];
  createdAt?: number | string;
};

export type LojinhaOrderItem = {
  productId?: string;
  name?: string;
  price?: number;
  quantity: number;
  size?: string;
};

/** Pedido de lojinha, guardado no Worker/D1 (não no Firestore).
 *  O código começa com "LJ-". Campos opcionais porque a loja só
 *  depende de code/sellerName/total/freight/freightToConfirm; o
 *  resto é exibido quando o Worker manda. */
export type LojinhaOrder = {
  id?: string;
  code: string;
  sellerId?: string;
  sellerName?: string;
  sellerSlug?: string;
  status?: OrderStatus | string;
  items?: LojinhaOrderItem[];
  subtotal?: number;
  freight?: number;
  freightToConfirm?: boolean;
  freightRegion?: FreightRegion | string;
  total: number;
  customerName?: string;
  createdAt?: number | string;
};
