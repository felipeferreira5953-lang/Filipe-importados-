import { NextResponse } from "next/server";
import { fetchLojinhaOrder } from "@/lib/lojinhas";
import { pixManualForOrder } from "@/lib/pixServer";
import { allowRequest, clientIp } from "@/lib/rateLimit";

// Pix manual de pedido de lojinha — SÓ servidor.
// POST { code, whatsapp } -> { ok, pix }
// A chave Pix da loja não vai mais no JavaScript público: ela só é
// entregue depois que o Worker confirma código + WhatsApp do
// comprador e o pedido está aguardando pagamento.
export async function POST(req: Request) {
  if (!allowRequest(`lojinha-pix:${clientIp(req)}`, 30, 10 * 60 * 1000)) {
    return NextResponse.json(
      { ok: false, error: "Muitas tentativas seguidas. Espere um pouquinho." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }
  const body = (await req.json().catch(() => ({}))) as {
    code?: unknown;
    whatsapp?: unknown;
  };
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const whatsapp =
    typeof body.whatsapp === "string" ? body.whatsapp.replace(/\D/g, "") : "";
  if (!code.startsWith("LJ-") || whatsapp.length < 10) {
    return NextResponse.json(
      { ok: false, error: "Pedido não encontrado com esse código e WhatsApp." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }
  const order = await fetchLojinhaOrder(code, whatsapp);
  if (!order) {
    return NextResponse.json(
      { ok: false, error: "Pedido não encontrado com esse código e WhatsApp." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }
  const awaiting = !order.status || order.status === "aguardando_pagamento";
  return NextResponse.json(
    { ok: true, pix: awaiting ? pixManualForOrder(order) : null },
    { headers: { "Cache-Control": "no-store" } }
  );
}
