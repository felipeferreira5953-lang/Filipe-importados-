"use client";

import { collection, getDocs, query, where } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import type { Review } from "@/lib/types";

// Avaliações de produtos — leitura pelo cliente, envio pela rota
// /api/reviews/submit (que valida e verifica a compra).

export async function loadReviews(
  db: Firestore,
  productId: string
): Promise<Review[]> {
  const snap = await getDocs(
    query(collection(db, "reviews"), where("productId", "==", productId))
  );
  // Whitelist pública: WhatsApp/hash da avaliação nunca vai p/ a tela.
  const list = snap.docs.map((d) => {
    const r = d.data() as Omit<Review, "id">;
    return {
      id: d.id,
      productId: r.productId,
      name: r.name,
      rating: r.rating,
      comment: r.comment,
      verified: Boolean(r.verified),
      createdAt: r.createdAt,
    } as Review;
  });
  // Mais recentes primeiro (ordenado aqui p/ não precisar de índice).
  return list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

// Todas as avaliações, agrupadas por produto — p/ mostrar a média
// e a quantidade de avaliações nos cartões da vitrine.
export async function loadReviewStats(
  db: Firestore
): Promise<Record<string, { avg: number; count: number }>> {
  const snap = await getDocs(collection(db, "reviews"));
  const byProduct: Record<string, { sum: number; count: number }> = {};
  for (const d of snap.docs) {
    const r = d.data() as Omit<Review, "id">;
    if (!r.productId || typeof r.rating !== "number") continue;
    const cur = byProduct[r.productId] ?? { sum: 0, count: 0 };
    cur.sum += r.rating;
    cur.count += 1;
    byProduct[r.productId] = cur;
  }
  const stats: Record<string, { avg: number; count: number }> = {};
  for (const [productId, { sum, count }] of Object.entries(byProduct)) {
    stats[productId] = { avg: sum / count, count };
  }
  return stats;
}

export function averageOf(reviews: Review[]): {
  avg: number;
  count: number;
} {
  if (!reviews.length) return { avg: 0, count: 0 };
  const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
  return { avg: sum / reviews.length, count: reviews.length };
}

export async function submitReview(input: {
  productId: string;
  name: string;
  whatsapp?: string;
  rating: number;
  comment: string;
}): Promise<{ ok: boolean; verified?: boolean; error?: string }> {
  const res = await fetch("/api/reviews/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return (await res.json().catch(() => ({
    ok: false,
    error: "Não foi possível enviar a avaliação.",
  }))) as { ok: boolean; verified?: boolean; error?: string };
}
