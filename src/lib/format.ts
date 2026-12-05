export function brl(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

/** Gera o código do pedido, ex.: FI-4821 */
export function generateOrderCode(): string {
  return `FI-${Math.floor(1000 + Math.random() * 9000)}`;
}

export function whatsappLink(phoneDigits: string, message: string): string {
  return `https://wa.me/${onlyDigits(phoneDigits)}?text=${encodeURIComponent(
    message
  )}`;
}

/** Normaliza o WhatsApp digitado pelo cliente para só números. */
export function normalizeWhatsapp(value: string): string {
  const digits = onlyDigits(value);
  return digits;
}
