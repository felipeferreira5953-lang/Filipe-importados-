// Geração do payload Pix "copia e cola" (padrão EMV / BR Code).
// Usado apenas para o Pix MANUAL (fallback), e SÓ no servidor
// (src/lib/pixServer.ts): a chave Pix do lojista não vai para o
// navegador de qualquer visitante. Não há verificação automática
// no banco neste modo. O pagamento automático desta versão é o
// InfinitePay (ver src/lib/infinitepay.ts); o Mercado Pago ficou
// só como alternativa futura — ver TODO_MERCADO_PAGO.md.

function emv(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function buildPixPayload(opts: {
  key: string;
  amount: number;
  receiverName: string;
  txid: string;
}): string {
  const gui = emv("00", "br.gov.bcb.pix") + emv("01", opts.key);
  const merchantAccount = emv("26", gui);
  const txid = opts.txid.replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "FI";
  let payload =
    emv("00", "01") +
    merchantAccount +
    emv("52", "0000") +
    emv("53", "986") +
    emv("54", opts.amount.toFixed(2)) +
    emv("58", "BR") +
    emv("59", opts.receiverName.slice(0, 25)) +
    emv("60", "BRASIL") +
    emv("62", emv("05", txid)) +
    "6304";
  payload += crc16Ccitt(payload);
  return payload;
}
