// Pix manual — SÓ SERVIDOR.
//
// A chave Pix NÃO vai mais para o navegador de qualquer visitante
// (antes era NEXT_PUBLIC_PIX_KEY, embutida no JavaScript da loja).
// Agora ela só é entregue, junto do payload copia-e-cola, na
// resposta da consulta de um pedido específico depois de conferir
// código + WhatsApp do comprador.
//
// Variáveis: PIX_KEY / PIX_KEY_TYPE / PIX_RECEIVER_NAME (servidor).
// As NEXT_PUBLIC_PIX_* antigas continuam aceitas AQUI, no servidor,
// p/ não quebrar a loja publicada antes de renomear na Vercel —
// como este arquivo nunca é importado por componente de cliente,
// o valor não entra no bundle. Depois de publicar, renomear na
// Vercel p/ PIX_* e apagar as NEXT_PUBLIC_PIX_* (mesmo valor,
// nenhuma credencial nova).

import { buildPixPayload } from "./pix";

export type PixManual = {
  key: string;
  keyType: string;
  payload: string;
};

export function pixManualForOrder(order: {
  code: string;
  total: number;
}): PixManual | null {
  const key = (process.env.PIX_KEY || process.env.NEXT_PUBLIC_PIX_KEY || "").trim();
  if (!key || !(order.total > 0)) return null;
  const keyType = (
    process.env.PIX_KEY_TYPE ||
    process.env.NEXT_PUBLIC_PIX_KEY_TYPE ||
    "CPF"
  ).trim();
  const receiverName = (
    process.env.PIX_RECEIVER_NAME ||
    process.env.NEXT_PUBLIC_PIX_RECEIVER_NAME ||
    "FILIPE IMPORTADOS"
  ).slice(0, 25);
  return {
    key,
    keyType,
    payload: buildPixPayload({
      key,
      amount: order.total,
      receiverName,
      txid: order.code,
    }),
  };
}
