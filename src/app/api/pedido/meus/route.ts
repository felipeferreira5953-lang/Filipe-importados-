import { NextResponse } from "next/server";
import { collection, getDocs, query, where } from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import { verifyCustomerIdToken } from "@/lib/firebaseAuthServer";
import { toPublicOrder } from "@/lib/orderServer";
import type { Order } from "@/lib/types";

// Pedidos da conta OPCIONAL — SÓ servidor.
// POST { idToken } -> { ok, orders } (só os do uid verificado,
// em formato público + endereço de entrega do próprio cliente).
// Sem conta, o caminho continua código + WhatsApp (/api/pedido/lookup).
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { idToken?: unknown };
  let customer;
  try {
    customer = await verifyCustomerIdToken(body.idToken);
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Sessão da conta inválida.",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!customer) {
    return NextResponse.json(
      { ok: false, error: "Entre na sua conta para ver seus pedidos." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  const db = getDb();
  if (!db) {
    return NextResponse.json(
      { ok: false, error: "Firebase não configurado no servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
  const snap = await getDocs(
    query(collection(db, "orders"), where("customerUid", "==", customer.uid))
  );
  const orders = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }) as Order)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 100)
    .map((o) => toPublicOrder(o, { includeAddress: true }));
  return NextResponse.json(
    { ok: true, orders },
    { headers: { "Cache-Control": "no-store" } }
  );
}
