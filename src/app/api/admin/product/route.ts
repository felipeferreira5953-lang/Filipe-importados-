import { adminError, adminOk, requireAdminDb } from "@/lib/adminApi";
import { DELETE_FIELD } from "@/lib/firestoreServer";
import { normalizeWhatsapp } from "@/lib/format";

// Salvar/excluir produto pelo admin antigo — SÓ servidor, só
// lojista logado. O navegador não escreve mais em products direto.
// POST { action: "save", product: {...} } -> { ok, id }
// POST { action: "delete", id }          -> { ok }
//
// Campos públicos vão p/ products/{id}; fornecedor
// (supplierUrl/supplierWhatsapp) vai p/ product_private/{id}
// (coleção fechada nas regras novas). Transição:
// - Com Admin SDK: fornecedor SÓ no privado e os campos legados
//   são apagados do documento público ao salvar (senão o produto
//   editado vazaria o fornecedor depois de fechar as regras).
//   Vigia de preços, planilha e admin separado já leem o
//   fornecedor de product_private (legado como reserva) e gravam
//   no mesmo esquema (alinhamento local de 2026-12-21).
// - No fallback (sem service account, regras abertas): grava nos
//   dois lugares, p/ nada quebrar antes da virada.
// Campos que esta rota não conhece (ex.: paused do vigia) são
// preservados: update é merge, nunca sobrescreve o documento.
export async function POST(req: Request) {
  const { db, errorResponse } = requireAdminDb();
  if (!db) return errorResponse;

  const body = (await req.json().catch(() => ({}))) as {
    action?: unknown;
    id?: unknown;
    product?: Record<string, unknown>;
  };

  try {
    if (body.action === "delete") {
      const id = typeof body.id === "string" ? body.id.trim() : "";
      if (!id) return adminError("Produto não informado.");
      await db.delete("products", id);
      await db.delete("product_private", id).catch(() => undefined);
      return adminOk({});
    }

    if (body.action !== "save" || !body.product) {
      return adminError("Ação inválida.");
    }
    const input = body.product;
    const text = (v: unknown, max: number): string =>
      typeof v === "string" ? v.trim().slice(0, max) : "";
    const measure = (v: unknown): number | null | undefined => {
      if (v === null || v === undefined || v === "") return null;
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : undefined;
    };

    const name = text(input.name, 200);
    const category = text(input.category, 100);
    const price = Number(input.price);
    const stock = Number(input.stock);
    if (!name || !category || !Number.isFinite(price) || price <= 0) {
      return adminError("Preencha nome, categoria, preço e estoque.");
    }
    if (!Number.isFinite(stock) || stock < 0) {
      return adminError("Estoque inválido.");
    }
    const weightKg = measure(input.weightKg);
    const lengthCm = measure(input.lengthCm);
    const widthCm = measure(input.widthCm);
    const heightCm = measure(input.heightCm);
    if (
      weightKg === undefined ||
      lengthCm === undefined ||
      widthCm === undefined ||
      heightCm === undefined
    ) {
      return adminError("Peso e medidas têm que ser números maiores que zero.");
    }
    const sizes = Array.isArray(input.sizes)
      ? input.sizes
          .filter((s): s is string => typeof s === "string")
          .map((s) => s.trim().slice(0, 30))
          .filter(Boolean)
          .slice(0, 50)
      : [];
    const supplierUrl = text(input.supplierUrl, 2000);
    const supplierWhatsapp = normalizeWhatsapp(
      text(input.supplierWhatsapp, 30)
    ).slice(0, 15);

    const publicData: Record<string, unknown> = {
      name,
      price,
      category,
      subcategory: text(input.subcategory, 100),
      origin: text(input.origin, 100),
      stock: Math.floor(stock),
      photoUrl: text(input.photoUrl, 2000),
      description: text(input.description, 5000),
      size:
        input.size === "M" || input.size === "G" || input.size === "P"
          ? input.size
          : "P",
      freeShipping: Boolean(input.freeShipping),
      freightToConfirm: Boolean(input.freightToConfirm),
      sizes,
      weightKg,
      lengthCm,
      widthCm,
      heightCm,
      // Fallback: fornecedor também no público (transição).
      // Admin SDK: nunca no público (ver update abaixo).
      ...(db.mode === "client-fallback"
        ? { supplierUrl, supplierWhatsapp }
        : {}),
    };
    const privateData = {
      supplierUrl,
      supplierWhatsapp,
      updatedAt: Date.now(),
    };

    const id = typeof input.id === "string" ? input.id.trim() : "";
    let productId: string;
    if (id) {
      const existing = await db.getDoc("products", id);
      if (!existing.exists) return adminError("Produto não encontrado.", 404);
      // Editar não muda a data de cadastro (a vitrine ordena por
      // ela); produto legado sem createdAt ganha a de agora.
      const createdAt =
        typeof existing.data?.createdAt === "number"
          ? existing.data.createdAt
          : Date.now();
      await db.update("products", id, {
        ...publicData,
        createdAt,
        // Com Admin SDK, apaga o fornecedor legado do documento
        // público (ele já foi p/ product_private).
        ...(db.mode === "admin"
          ? {
              supplierUrl: DELETE_FIELD,
              supplierWhatsapp: DELETE_FIELD,
            }
          : {}),
      });
      productId = id;
    } else {
      productId = await db.add("products", {
        ...publicData,
        createdAt: Date.now(),
      });
    }
    await db.set("product_private", productId, privateData, { merge: true });

    // Mantém a lista de categorias da vitrine atualizada. Se
    // falhar, o produto já foi salvo — só a lista fica atrasada.
    await db
      .unionArray("settings", "categories", "categories", category)
      .catch(() => undefined);

    return adminOk({ id: productId });
  } catch (err) {
    console.error(
      "Falha ao salvar produto no admin:",
      err instanceof Error ? err.message : err
    );
    return adminError("Não consegui salvar o produto.", 500);
  }
}
