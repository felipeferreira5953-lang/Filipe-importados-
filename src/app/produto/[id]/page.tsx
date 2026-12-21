import type { Metadata } from "next";
import { cache } from "react";
import { fetchLojinhaProduct } from "@/lib/lojinhas";
import ProductClient from "./ProductClient";
import {
  SITE_NAME,
  SITE_URL,
  fetchProductSeo,
  fetchReviewStatsSeo,
  productDescription,
} from "@/lib/seo";

export const revalidate = 3600;

type Props = { params: { id: string } };

// Produto de lojinha ("lj:<uuid>") vem do Worker/D1; o do Felipe,
// do Firestore (SEO). cache() evita buscar duas vezes na mesma
// requisição (metadata + página).
const loadProduct = cache(async (id: string) => {
  if (id.startsWith("lj:")) {
    const p = await fetchLojinhaProduct(id);
    if (!p) return null;
    return {
      id: p.id,
      name: p.name,
      price: p.price,
      category: p.category,
      stock: p.stock,
      photoUrl: p.photoUrl,
      description: p.description,
      createdAt: p.createdAt,
      sellerName: p.sellerName,
    };
  }
  const p = await fetchProductSeo(id);
  return p ? { ...p, sellerName: undefined as string | undefined } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await loadProduct(params.id);
  if (!product) {
    return {
      title: `Produto | ${SITE_NAME}`,
      alternates: { canonical: `/produto/${params.id}` },
    };
  }
  const title = `${product.name} | ${SITE_NAME}`;
  const description = productDescription(product);
  const url = `${SITE_URL}/produto/${product.id}`;
  const images = product.photoUrl
    ? [{ url: product.photoUrl, alt: product.name }]
    : [{ url: "/icons/icon-512.png", alt: SITE_NAME }];
  return {
    title,
    description,
    alternates: { canonical: `/produto/${product.id}` },
    openGraph: {
      title,
      description,
      url,
      siteName: SITE_NAME,
      locale: "pt_BR",
      type: "website",
      images,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: images.map((i) => i.url),
    },
  };
}

export default async function ProductPage({ params }: Props) {
  const product = await loadProduct(params.id);
  let jsonLd: Record<string, unknown> | null = null;
  if (product) {
    const { avg, count } = product.sellerName
      ? { avg: 0, count: 0 }
      : await fetchReviewStatsSeo(product.id);
    jsonLd = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.name,
      description: productDescription(product),
      ...(product.photoUrl ? { image: [product.photoUrl] } : {}),
      ...(product.category ? { category: product.category } : {}),
      sku: product.id,
      brand: { "@type": "Brand", name: product.sellerName || SITE_NAME },
      offers: {
        "@type": "Offer",
        url: `${SITE_URL}/produto/${product.id}`,
        priceCurrency: "BRL",
        price: product.price.toFixed(2),
        availability:
          product.stock > 0
            ? "https://schema.org/InStock"
            : "https://schema.org/OutOfStock",
        seller: {
          "@type": "Organization",
          name: product.sellerName || SITE_NAME,
        },
      },
      // Só com avaliações reais de clientes — nunca inventar.
      ...(count > 0
        ? {
            aggregateRating: {
              "@type": "AggregateRating",
              ratingValue: Number(avg.toFixed(1)),
              reviewCount: count,
            },
          }
        : {}),
    };
  }
  return (
    <>
      {jsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            // Nome/descrição são texto do lojista: sem escapar, um
            // "</script>" no nome fecharia a tag e injetaria script.
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
      ) : null}
      <ProductClient />
    </>
  );
}
