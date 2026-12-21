import { adminError, adminOk, requireAdminDb } from "@/lib/adminApi";
import { ORDER_STATUS_LABELS, type OrderStatus } from "@/lib/types";

// Ações de pedido do admin antigo — SÓ servidor, só lojista logado.
// POST { action: "status", orderId, status }
// POST { action: "tracking", orderId, trackingCode }
// POST { action: "delete", orderId }
// Confirmar pagamento continua na rota própria
// (/api/admin/confirm-payment), que baixa o estoque na transação;
// aqui "pagamento_confirmado" é recusado p/ ninguém confirmar sem
// baixar estoque por esta porta.
export async function POST(req: Request) {
  const { db, errorResponse } = requireAdminDb();
  if (!db) return errorResponse;

  const body = (await req.json().catch(() => ({}))) as {
    action?: unknown;
    orderId?: unknown;
    status?: unknown;
    trackingCode?: unknown;
  };
  const orderId = typeof body.orderId === "string" ? body.orderId.trim() : "";
  if (!orderId) return adminError("Pedido não informado.");

  try {
    if (body.action === "status") {
      const status = body.status as OrderStatus;
      if (
        typeof status !== "string" ||
        !(status in ORDER_STATUS_LABELS)
      ) {
        return adminError("Status inválido.");
      }
      if (status === "pagamento_confirmado") {
        return adminError(
          "Use o botão Confirmar pagamento (ele baixa o estoque)."
        );
      }
      await db.update("orders", orderId, { status });
      return adminOk({});
    }
    if (body.action === "tracking") {
      const code =
        typeof body.trackingCode === "string"
          ? body.trackingCode.trim().toUpperCase().slice(0, 100)
          : "";
      await db.update("orders", orderId, { trackingCode: code || null });
      return adminOk({});
    }
    if (body.action === "delete") {
      await db.delete("orders", orderId);
      return adminOk({});
    }
    return adminError("Ação inválida.");
  } catch (err) {
    console.error(
      "Falha em ação de pedido no admin:",
      err instanceof Error ? err.message : err
    );
    return adminError("Não consegui concluir a ação no pedido.", 500);
  }
}
