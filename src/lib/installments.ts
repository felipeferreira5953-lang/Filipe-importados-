// Parcelamento no cartão via InfinitePay (Checkout Integrado).
//
// O Checkout Integrado cobra as taxas do Link de Pagamento, plano
// "Em 1 dia útil" (recebimento no dia útil seguinte), iguais para
// todas as bandeiras. Fonte: https://www.infinitepay.io/taxas
// (consultado em 07/12/2026).
//
// O lojista REPASSA a taxa ao cliente: a criação do link usa
// options.assured_installments: 0 (ver
// src/app/api/infinitepay/create-link/route.ts), então o cliente
// paga total / (1 - taxa) e o lojista recebe o valor cheio do
// pedido. O Pix continua sem taxa.
//
// Os valores aqui são uma SIMULAÇÃO: a InfinitePay confirma o valor
// exato na página de pagamento. A InfinitePay só mostra parcelas de
// no mínimo R$ 1,00 — por isso pedidos pequenos mostram menos que
// 12x. Se a InfinitePay mudar a tabela, atualize os valores abaixo.

export const INFINITE_PAY_INSTALLMENT_FEES: Record<number, number> = {
  1: 0.042,
  2: 0.0609,
  3: 0.0701,
  4: 0.0791,
  5: 0.088,
  6: 0.0967,
  7: 0.1259,
  8: 0.1342,
  9: 0.1425,
  10: 0.1506,
  11: 0.1587,
  12: 0.1666,
};

export type InstallmentOption = {
  n: number; // número de parcelas
  fee: number; // taxa da InfinitePay (ex.: 0.1666 = 16,66%)
  total: number; // total pago pelo cliente (com a taxa)
  per: number; // valor de cada parcela
};

/** Opções de parcelamento para um total (produtos + frete). */
export function installmentOptions(total: number): InstallmentOption[] {
  if (!(total > 0)) return [];
  const out: InstallmentOption[] = [];
  for (let n = 1; n <= 12; n++) {
    const fee = INFINITE_PAY_INSTALLMENT_FEES[n];
    const gross = total / (1 - fee);
    const per = gross / n;
    // A InfinitePay só mostra parcelas de no mínimo R$ 1,00.
    if (per < 1) continue;
    out.push({ n, fee, total: gross, per });
  }
  return out;
}
