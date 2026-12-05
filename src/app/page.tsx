"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { getDb, isFirebaseConfigured } from "@/lib/firebase";
import { useCart } from "@/lib/cart";
import { brl } from "@/lib/format";
import type { Product } from "@/lib/types";

export default function HomePage() {
  const { add, count } = useCart();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("todas");

  useEffect(() => {
    async function load() {
      const db = getDb();
      if (!db) {
        setLoading(false);
        return;
      }
      try {
        const snap = await getDocs(
          query(collection(db, "products"), orderBy("createdAt", "desc"))
        );
        setProducts(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, "id">) }))
        );
      } catch {
        setProducts([]);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const categories = useMemo(
    () => ["todas", ...Array.from(new Set(products.map((p) => p.category)))],
    [products]
  );

  const filtered = products.filter((p) => {
    const okCategory = category === "todas" || p.category === category;
    const q = search.trim().toLowerCase();
    const okSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      (p.description || "").toLowerCase().includes(q);
    return okCategory && okSearch;
  });

  return (
    <>
      <h1>Filipe Importados</h1>
      <p className="muted">
        Grande variedade, praticamente todas as categorias. Frete já incluso
        no preço. Pagamento via Pix. Prazo de entrega: a combinar / confirmar
        com o lojista.
      </p>

      {!isFirebaseConfigured() && (
        <div className="warning">
          <strong>Loja ainda não configurada:</strong> configure as variáveis
          do Firebase no arquivo <code>.env.local</code> (veja o README) para
          os produtos aparecerem aqui.
        </div>
      )}

      <div className="toolbar">
        <input
          placeholder="Buscar produto..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c === "todas" ? "Todas as categorias" : c}
            </option>
          ))}
        </select>
      </div>

      <p className="muted">
        {loading
          ? "Carregando produtos..."
          : `${filtered.length} produto(s) — Carrinho: ${count} item(ns)`}
      </p>

      {!loading && products.length === 0 && (
        <div className="notice">
          <strong>Catálogo vazio por enquanto.</strong>
          <p>
            O lojista ainda não cadastrou produtos. Volte em breve — os
            primeiros produtos serão cadastrados na área do lojista.
          </p>
        </div>
      )}

      <div className="grid">
        {filtered.map((p) => (
          <article key={p.id} className="card">
            {p.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.photoUrl} alt={p.name} />
            ) : (
              <div
                style={{
                  height: 180,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "var(--surface-alt)",
                  color: "var(--muted)",
                }}
              >
                Sem foto
              </div>
            )}
            <div className="card-body">
              <span className="badge">{p.category}</span>
              <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{p.name}</h2>
              {p.description ? <p className="muted">{p.description}</p> : null}
              <p className="price">{brl(p.price)}</p>
              <p className="muted">
                {p.stock > 0 ? `Estoque: ${p.stock}` : "Esgotado"}
              </p>
              <button disabled={p.stock <= 0} onClick={() => add(p)}>
                Adicionar ao carrinho
              </button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
