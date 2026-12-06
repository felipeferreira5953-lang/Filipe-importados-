import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://filipe-importados.vercel.app";
  const lastModified = new Date("2026-12-06");
  return [
    {
      url: `${base}/`,
      lastModified,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${base}/carrinho`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${base}/meus-pedidos`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.5,
    },
  ];
}
