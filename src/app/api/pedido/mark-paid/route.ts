import { NextResponse } from "next/server";
import { doc, updateDoc } from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import { findOrderForCustomer } from "@/lib/orderServer";
import { allowRequest, clientIp } from "@/lib/rateLimit";

// "Já paguei" do Pix manual — SÓ servidor, com código + WhatsApp
// conferidos. Marca paidMarkedByCustomer (o lojista confirma no
// admin; isto NÃO confirma pagamento sozinho). Pedido que já saiu
// de "aguardando pagamento" não é alterado.
export async function POST(req: Request) {
  if (!allowRequest(`pedido-mark-paid:${clientIp(req)}`, 20, 10 * 60 * 1000)) {
    return NextResponse.json(
      { ok: false, error: "Muitas tentativas seguidas. Espere um pouquinho." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }
  const body = (await req.json().catch(() => ({}))) as {
    code?: unknown;
    whatsapp?: unknown;
    receiptFileName?: unknown;
  };
  if (
    typeof body.code !== "string" ||
    typeof body.whatsapp !== "string" ||
    !body.whatsapp.replace(/\D/g, "")
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: "Pedido não encontrado com esse código e WhatsApp.",
      },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }
  const db = getDb();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: "Firebase não configurado no servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
  const found = await findOrderForCustomer(db, body.code, body.whatsapp);
  if (!found) {
    return NextResponse.json(
      { ok: false, error: "Pedido não encontrado com esse código e WhatsApp." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (found.order.status === "aguardando_pagamento") {
    const receiptFileName =
      typeof body.receiptFileName === "string"
        ? body.receiptFileName.trim().slice(0, 200)
        : "";
    await updateDoc(doc(db, "orders", found.id), {
      paidMarkedByCustomer: true,
      ...(receiptFileName ? { receiptFileName } : {}),
    });
  }
  return NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
