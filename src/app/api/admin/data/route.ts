import { adminError, adminOk, requireAdminDb } from "@/lib/adminApi";
import { loadFreightSettingsServer } from "@/lib/freightServer";

// Dados do admin antigo — SÓ servidor, só lojista logado.
// GET -> { ok, mode, products, orders, reviews, freight }
// products já vem com os dados do fornecedor mesclados de
// product_private/{id} (privado ganha do legado que ainda estiver
// no documento público). mode diz se o servidor está no Admin SDK
// ("admin") ou no fallback SDK cliente ("client-fallback") — é a
// conferência da virada antes de fechar as regras.
export async function GET() {
  const { db, errorResponse } = requireAdminDb();
  if (!db) return errorResponse;

  try {
    const [productDocs, privateDocs, orderDocs, reviewDocs, freight] =
      await Promise.all([
        db.list("products", { orderByField: "createdAt", direction: "desc" }),
        db.list("product_private").catch(() => []),
        db.list("orders", { orderByField: "createdAt", direction: "desc" }),
        db.list("reviews"),
        loadFreightSettingsServer(db),
      ]);

    const privateById = new Map(
      privateDocs.map((d) => [d.id, d.data ?? {}])
    );
    const products = productDocs.map((d) => {
      const priv = privateById.get(d.id) ?? {};
      return {
        ...(d.data ?? {}),
        // Fornecedor: privado é a fonte; legado no documento
        // público só aparece se o privado ainda não tiver.
        ...(typeof priv.supplierUrl === "string"
          ? { supplierUrl: priv.supplierUrl }
          : {}),
        ...(typeof priv.supplierWhatsapp === "string"
          ? { supplierWhatsapp: priv.supplierWhatsapp }
          : {}),
        id: d.id,
      };
    });
    const orders = orderDocs.map((d) => ({ ...(d.data ?? {}), id: d.id }));
    const reviews = reviewDocs
      .map(
        (d) =>
          ({ ...(d.data ?? {}), id: d.id }) as Record<string, unknown> & {
            id: string;
          }
      )
      .sort(
        (a, b) =>
          (typeof b.createdAt === "number" ? b.createdAt : 0) -
          (typeof a.createdAt === "number" ? a.createdAt : 0)
      );

    return adminOk({
      mode: db.mode,
      products,
      orders,
      reviews,
      freight: {
        bySize: freight.bySize,
        originCep: freight.originCep ?? "",
      },
    });
  } catch (err) {
    console.error(
      "Falha ao carregar dados do admin:",
      err instanceof Error ? err.message : err
    );
    return adminError("Não consegui carregar os dados do admin.", 500);
  }
}
