import { NextResponse } from "next/server";
import { getServerDb } from "@/lib/firestoreServer";
import { findOrderForCustomer } from "@/lib/orderServer";
import { allowRequest, clientIp } from "@/lib/rateLimit";

// Consulta do pedido da loja própria — SÓ servidor.
// POST { code, whatsapp } -> { ok, order, pix }
// Código sozinho não mostra nada; WhatsApp errado e código
// inexistente respondem igual (404 genérico). O Pix manual só vai
// p/ pedido aguardando pagamento, depois da conferência.
export async function POST(req: Request) {
  if (!allowRequest(`pedido-lookup:${clientIp(req)}`, 30, 10 * 60 * 1000)) {
    return NextResponse.json(
      { ok: false, error: "Muitas tentativas seguidas. Espere um pouquinho." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }
  const body = (await req.json().catch(() => ({}))) as {
    code?: unknown;
    whatsapp?: unknown;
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
  const { db, configError } = getServerDb();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: configError ?? "Firebase não configurado no servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
  const found = await findOrderForCustomer(db, body.code, body.whatsapp);
  if (!found) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Pedido não encontrado com esse código e WhatsApp. Confira os dois e tente de novo.",
      },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }
  return NextResponse.json(
    { ok: true, order: found.publicOrder, pix: found.pix },
    { headers: { "Cache-Control": "no-store" } }
  );
}
