// A lista de categorias da loja fica no documento
// "settings/categories", mas quem lê é o SERVIDOR: o navegador
// busca em /api/store-settings (whitelist). Nas regras finais o
// cliente não lê settings direto (decisão da migração Firestore,
// 2026-12-21) — assim nenhum campo privado de settings vaza e
// ninguém enumera a coleção. A vitrine mostra todas as pílulas de
// categoria desde a abertura, sem carregar o catálogo inteiro.
// Registrar categoria nova continua sendo escrita do servidor
// (rotas de admin, ao salvar o produto).
export async function loadCategories(): Promise<string[]> {
  try {
    const res = await fetch("/api/store-settings?only=categories");
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as {
      categories?: unknown;
    } | null;
    return Array.isArray(data?.categories)
      ? data.categories.filter(
          (c): c is string => typeof c === "string" && c.length > 0
        )
      : [];
  } catch {
    return [];
  }
}
