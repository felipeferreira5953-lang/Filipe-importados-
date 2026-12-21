// Produto PÚBLICO — whitelist de campos que podem ir para o
// navegador do cliente (vitrine, página do produto, carrinho e
// localStorage).
//
// O documento do produto no Firestore também guarda dados do
// lojista (supplierUrl, supplierWhatsapp). Enquanto esses campos
// morarem no mesmo documento público, qualquer leitura direta do
// Firestore os expõe — fechar isso de verdade exige separar os
// dados privados e fechar as regras (ver firestore.rules.proposta).
// O que ESTE arquivo garante: nenhuma resposta/tela pública da loja
// carrega fornecedor, mesmo que o documento tenha campos novos.
//
// Regra: campo novo no produto NÃO aparece aqui por padrão. Só
// entra se for pensado p/ o cliente ver.

import type { Product, ProductSize } from "./types";

function asString(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

function asNumber(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/**
 * Mapeia um documento bruto de produto (Firestore ou carrinho
 * salvo) p/ o produto público. Devolve null p/ item malformado
 * (sem id/nome/preço válido) — um produto ruim não quebra a loja.
 * supplierUrl/supplierWhatsapp (e qualquer outro campo fora da
 * whitelist) NUNCA passam daqui.
 */
export function toPublicProduct(raw: unknown, id?: string): Product | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const productId = id ?? asString(r.id);
  const name = asString(r.name);
  const price = asNumber(r.price);
  if (!productId || !name || price === undefined || price < 0) return null;

  const size: ProductSize | undefined =
    r.size === "M" || r.size === "G" || r.size === "P" ? r.size : undefined;
  const sizes = Array.isArray(r.sizes)
    ? r.sizes.filter(
        (s): s is string => typeof s === "string" && s !== ""
      )
    : undefined;
  const stock = asNumber(r.stock);

  return {
    id: productId,
    name,
    price,
    category: asString(r.category) ?? "Produtos",
    ...(asString(r.subcategory)
      ? { subcategory: asString(r.subcategory) }
      : {}),
    ...(asString(r.origin) ? { origin: asString(r.origin) } : {}),
    stock: stock !== undefined ? Math.max(0, Math.floor(stock)) : 0,
    ...(asString(r.photoUrl) ? { photoUrl: asString(r.photoUrl) } : {}),
    ...(asString(r.description)
      ? { description: asString(r.description) }
      : {}),
    ...(size ? { size } : {}),
    ...(r.freeShipping ? { freeShipping: true } : {}),
    ...(r.freightToConfirm && !r.freeShipping
      ? { freightToConfirm: true }
      : {}),
    ...(sizes && sizes.length > 0 ? { sizes } : {}),
    ...(asString(r.sellerId) ? { sellerId: asString(r.sellerId) } : {}),
    ...(asString(r.sellerName)
      ? { sellerName: asString(r.sellerName) }
      : {}),
    ...(asString(r.sellerSlug)
      ? { sellerSlug: asString(r.sellerSlug) }
      : {}),
    ...(asNumber(r.createdAt) !== undefined
      ? { createdAt: asNumber(r.createdAt) }
      : {}),
  };
}
