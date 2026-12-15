import type { MetadataRoute } from "next";
import { SITE_URL, fetchProductsSeo } from "@/lib/seo";

// Sitemap dinâmico: home, FAQ e produtos vendendo (estoque > 0)
// lidos do Firestore, renovado a cada hora. Sem rota de categoria
// na loja (o filtro é na própria home), então categorias não entram.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await fetchProductsSeo();
  const now = new Date();
  return [
    {
      url: `${SITE_URL}/`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${SITE_URL}/perguntas-frequentes`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    ...products
      .filter((p) => p.stock > 0)
      .map((p) => ({
        url: `${SITE_URL}/produto/${p.id}`,
        lastModified: p.createdAt ? new Date(p.createdAt) : now,
        changeFrequency: "weekly" as const,
        priority: 0.8,
      })),
  ];
}
