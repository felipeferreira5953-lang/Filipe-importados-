export function brl(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

export function whatsappLink(phoneDigits: string, message: string): string {
  return `https://wa.me/${onlyDigits(phoneDigits)}?text=${encodeURIComponent(
    message
  )}`;
}

/**
 * Chave de COMPARAÇÃO de um WhatsApp brasileiro: só DDD + número,
 * sem o DDI 55. Pedidos antigos guardaram o número como digitado
 * (com ou sem 55); comparar por esta chave faz "81999999999" e
 * "5581999999999" serem o mesmo cliente.
 */
export function whatsappKey(value: string): string {
  const digits = onlyDigits(value);
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    return digits.slice(2);
  }
  return digits;
}

/** WhatsApp brasileiro válido: DDD (11–99) + 8 ou 9 dígitos. */
export function isValidWhatsapp(value: string): boolean {
  const key = whatsappKey(value);
  if (key.length !== 10 && key.length !== 11) return false;
  const ddd = Number(key.slice(0, 2));
  if (!Number.isInteger(ddd) || ddd < 11 || ddd > 99) return false;
  // Celular (11 dígitos) começa com 9 depois do DDD.
  if (key.length === 11 && key[2] !== "9") return false;
  return true;
}

/**
 * Normaliza o WhatsApp para GUARDAR: só números, com DDI 55 quando
 * é um número brasileiro válido sem DDI. Número inválido volta só
 * com os dígitos (quem valida é o servidor, no checkout).
 */
export function normalizeWhatsapp(value: string): string {
  const digits = onlyDigits(value);
  if (isValidWhatsapp(digits)) return `55${whatsappKey(digits)}`;
  return digits;
}

/** Chave do sessionStorage onde o checkout guarda o WhatsApp do
 *  pedido da loja própria, p/ a página /pedido/<code> abrir sem
 *  pedir de novo (inclusive na volta do InfinitePay). Sem ela, a
 *  página pede o WhatsApp — código sozinho não mostra o pedido. */
export function orderWhatsappStorageKey(code: string): string {
  return `filipe-importados-pedido-whatsapp-${code}`;
}
