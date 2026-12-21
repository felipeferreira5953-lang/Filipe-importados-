// Núcleo PURO do checkout da loja própria — SÓ SERVIDOR.
//
// Sem imports de runtime (só tipos): a rota /api/checkout faz o
// I/O (Firestore, ViaCEP, Melhor Envio, InfinitePay) e este
// arquivo decide validação, preço, estoque e total. Assim dá p/
// testar a regra sem banco (test/checkout.test.mjs).
//
// Princípio: o navegador manda SÓ productId + quantidade + tamanho
// e os dados de entrega. Preço, nome, frete grátis/a combinar e
// estoque vêm do documento do produto lido no servidor — preço
// mandado pelo navegador é ignorado (nem é lido).

import type { OrderItem, Product } from "./types";
import { isValidWhatsapp, normalizeWhatsapp } from "./format";

export class CheckoutError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type CheckoutCustomer = {
  name: string;
  whatsapp: string; // normalizado, com DDI 55
  address: string;
  cep: string; // só dígitos, 8
  uf?: string; // só p/ quando o ViaCEP falha no servidor
};

export type CheckoutItemInput = {
  productId: string;
  quantity: number;
  size?: string;
};

export type CheckoutInput = {
  requestId: string;
  customer: CheckoutCustomer;
  items: CheckoutItemInput[];
  freightOptionId?: string;
};

const MAX_ITEMS = 50;
const MAX_QTY_PER_LINE = 99;
const MAX_PRICE = 1_000_000;

function cleanString(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** Valida o corpo do POST /api/checkout. Qualquer campo de preço/
 *  total/status vindo do navegador é descartado aqui. */
export function validateCheckoutInput(body: unknown): CheckoutInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const customerRaw = (b.customer ?? {}) as Record<string, unknown>;

  const requestId = cleanString(b.requestId, 64);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(requestId)) {
    throw new CheckoutError(
      "Pedido sem identificação. Recarregue a página e tente de novo."
    );
  }

  const name = cleanString(customerRaw.name, 120);
  const address = cleanString(customerRaw.address, 500);
  const whatsappRaw = cleanString(customerRaw.whatsapp, 20);
  const cep = cleanString(customerRaw.cep, 12).replace(/\D/g, "");
  const uf = cleanString(customerRaw.uf, 2).toUpperCase();

  if (name.length < 2) {
    throw new CheckoutError("Preencha seu nome completo.");
  }
  if (!isValidWhatsapp(whatsappRaw)) {
    throw new CheckoutError(
      "WhatsApp inválido. Digite o DDD + número, ex.: 81999999999."
    );
  }
  if (address.length < 8) {
    throw new CheckoutError(
      "Preencha o endereço de entrega completo (rua, número, bairro e cidade)."
    );
  }
  if (cep.length !== 8) {
    throw new CheckoutError("Digite seu CEP completo (8 números).");
  }

  const rawItems = Array.isArray(b.items) ? b.items : [];
  if (rawItems.length === 0) {
    throw new CheckoutError("Seu carrinho está vazio.");
  }
  if (rawItems.length > MAX_ITEMS) {
    throw new CheckoutError("Carrinho com itens demais. Fale com a loja no WhatsApp.");
  }
  const items: CheckoutItemInput[] = rawItems.map((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const productId = cleanString(item.productId, 128);
    const quantity = item.quantity;
    if (!productId || productId.startsWith("lj:")) {
      // Produto de lojinha tem checkout próprio (/api/lojinha/checkout);
      // aqui ele nunca é aceito (nem misturado).
      throw new CheckoutError("Produto inválido no carrinho. Recarregue a página.");
    }
    if (
      typeof quantity !== "number" ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QTY_PER_LINE
    ) {
      throw new CheckoutError("Quantidade inválida no carrinho.");
    }
    const size = cleanString(item.size, 50);
    return {
      productId,
      quantity,
      ...(size ? { size } : {}),
    };
  });

  const freightOptionId = cleanString(b.freightOptionId, 50);

  return {
    requestId,
    customer: {
      name,
      whatsapp: normalizeWhatsapp(whatsappRaw),
      address,
      cep,
      ...(uf ? { uf } : {}),
    },
    items,
    ...(freightOptionId ? { freightOptionId } : {}),
  };
}

export type PricedOrder = {
  orderItems: OrderItem[];
  subtotal: number; // reais, 2 casas
  /** Produtos que pagam frete (nem grátis, nem a combinar). */
  shippable: { product: Product; quantity: number }[];
  anyFreightToConfirm: boolean;
  allFreeOrToConfirm: boolean;
};

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Recalcula itens/subtotal a partir dos produtos lidos no servidor
 * e confere estoque (somando todas as linhas do mesmo produto) e
 * tamanho escolhido. O estoque NÃO baixa aqui — baixa só na
 * confirmação do pagamento, como sempre.
 */
export function priceOrder(
  items: CheckoutItemInput[],
  productsById: Map<string, Product | null>
): PricedOrder {
  const qtyByProduct = new Map<string, number>();
  for (const item of items) {
    qtyByProduct.set(
      item.productId,
      (qtyByProduct.get(item.productId) ?? 0) + item.quantity
    );
  }

  const orderItems: OrderItem[] = [];
  const shippableById = new Map<string, { product: Product; quantity: number }>();
  let subtotalCents = 0;
  let anyFreightToConfirm = false;
  let allFreeOrToConfirm = true;

  for (const item of items) {
    const product = productsById.get(item.productId) ?? null;
    if (!product) {
      throw new CheckoutError(
        "Um produto do carrinho não está mais disponível. Recarregue a página.",
        409
      );
    }
    if (
      typeof product.price !== "number" ||
      !Number.isFinite(product.price) ||
      product.price <= 0 ||
      product.price > MAX_PRICE
    ) {
      throw new CheckoutError(
        `O produto ${product.name} está sem preço válido. Fale com a loja no WhatsApp.`,
        409
      );
    }
    const sizes = product.sizes ?? [];
    if (sizes.length > 0) {
      if (!item.size || !sizes.includes(item.size)) {
        throw new CheckoutError(
          `Escolha um tamanho válido para ${product.name}.`
        );
      }
    }
    const stock =
      typeof product.stock === "number" && Number.isFinite(product.stock)
        ? Math.floor(product.stock)
        : 0;
    if (stock < (qtyByProduct.get(item.productId) ?? 0)) {
      throw new CheckoutError(
        `Estoque insuficiente para ${product.name}.`,
        409
      );
    }

    const price = round2(product.price);
    subtotalCents += Math.round(price * 100) * item.quantity;
    orderItems.push({
      productId: product.id,
      name: product.name,
      price,
      quantity: item.quantity,
      ...(sizes.length > 0 && item.size ? { size: item.size } : {}),
    });

    if (product.freightToConfirm && !product.freeShipping) {
      anyFreightToConfirm = true;
    }
    if (!product.freeShipping && !product.freightToConfirm) {
      allFreeOrToConfirm = false;
      const entry = shippableById.get(product.id);
      if (entry) entry.quantity += item.quantity;
      else shippableById.set(product.id, { product, quantity: item.quantity });
    }
  }

  return {
    orderItems,
    subtotal: subtotalCents / 100,
    shippable: [...shippableById.values()],
    anyFreightToConfirm,
    allFreeOrToConfirm,
  };
}

/** Total final = subtotal recalculado + frete recalculado. */
export function orderTotal(subtotal: number, freight: number): number {
  return (Math.round(subtotal * 100) + Math.round(freight * 100)) / 100;
}

// Código do pedido NÃO adivinhável: FI- + 10 caracteres de um
// alfabeto sem letras confusas (sem I, L, O, U), sorteados com
// crypto — 32^10 ≈ 1 quatrilhão de combinações. O código antigo
// (FI- + 4 dígitos, 9 mil combinações) era enumerável; pedidos
// antigos continuam consultáveis por código + WhatsApp.
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function generateOrderCode(): string {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  let suffix = "";
  for (const byte of bytes) {
    suffix += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return `FI-${suffix}`;
}

/** Formato aceito na consulta: código novo ou antigo (FI-1234). */
export function isOrderCodeShape(code: string): boolean {
  return /^FI-[A-Z0-9]{4,16}$/.test(code);
}
