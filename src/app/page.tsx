"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { collection, getDocs, limit, orderBy, query, startAfter } from "firebase/firestore";
import type { DocumentData, Firestore, QueryDocumentSnapshot } from "firebase/firestore";
import { getDb, isFirebaseConfigured } from "@/lib/firebase";
import { useCart } from "@/lib/cart";
import { brl } from "@/lib/format";
import { loadReviewStats } from "@/lib/reviews";
import { Stars } from "@/lib/Stars";
import type { Product } from "@/lib/types";

// Vitrine paginada: 5 produtos por vez, do mais novo ao mais antigo.
// Cada visita gasta poucas leituras do banco, p/ caber mais gente no
// plano grátis. O botão "Ver mais produtos" busca a próxima página.
const PAGE_SIZE = 5;

// Lê uma página de produtos do banco. Devolve os produtos, o último
// documento lido (p/ buscar a próxima página) e se ainda há mais.
async function fetchPage(
  db: Firestore,
  after: QueryDocumentSnapshot<DocumentData> | null
): Promise<{
  items: Product[];
  last: QueryDocumentSnapshot<DocumentData> | null;
  more: boolean;
}> {
  const snap = await getDocs(
    query(
      collection(db, "products"),
      orderBy("createdAt", "desc"),
      ...(after ? [startAfter(after)] : []),
      limit(PAGE_SIZE)
    )
  );
  const items = snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<Product, "id">),
  }));
  return {
    items,
    last: snap.docs[snap.docs.length - 1] ?? null,
    more: snap.docs.length === PAGE_SIZE,
  };
}

export default function HomePage() {
  const { add, count, items } = useCart();
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [reviewStats, setReviewStats] = useState<
    Record<string, { avg: number; count: number }>
  >({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("todas");
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Refs espelham o estado da paginação p/ as funções de carregar
  // (que são estáveis) sempre enxergarem o valor atual.
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const hasMoreRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const loadingAllRef = useRef(false);
  // Feedback ao adicionar: o botão vira "Adicionado ✓" por um
  // instante e depois a loja leva o cliente para o carrinho.
  const [addedId, setAddedId] = useState<string | null>(null);
  const goToCartTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (goToCartTimer.current) window.clearTimeout(goToCartTimer.current);
    };
  }, []);

  function handleAdd(p: Product) {
    // Se já tem no carrinho a quantidade máxima do estoque, não
    // adiciona de novo (o carrinho já trava nesse limite).
    const inCart = items.find((i) => i.product.id === p.id);
    if (inCart && inCart.quantity >= p.stock) return;
    add(p);
    setAddedId(p.id);
    if (goToCartTimer.current) window.clearTimeout(goToCartTimer.current);
    goToCartTimer.current = window.setTimeout(() => {
      router.push("/carrinho");
    }, 650);
  }

  // Busca a próxima página (5 produtos) e soma aos já carregados.
  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || !hasMoreRef.current) return;
    const db = getDb();
    if (!db) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await fetchPage(db, lastDocRef.current);
      setProducts((prev) => [...prev, ...page.items]);
      lastDocRef.current = page.last;
      setLastDoc(page.last);
      hasMoreRef.current = page.more;
      setHasMore(page.more);
    } catch {
      // Mantém os produtos já carregados; o cliente pode tentar de novo.
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, []);

  // Carrega o restante do catálogo, página por página. Usado quando o
  // cliente busca ou filtra por categoria, p/ a busca ver tudo.
  const loadAll = useCallback(async () => {
    if (loadingAllRef.current) return;
    const db = getDb();
    if (!db) return;
    loadingAllRef.current = true;
    try {
      while (hasMoreRef.current) {
        const page = await fetchPage(db, lastDocRef.current);
        setProducts((prev) => [...prev, ...page.items]);
        lastDocRef.current = page.last;
        setLastDoc(page.last);
        hasMoreRef.current = page.more;
        setHasMore(page.more);
      }
    } catch {
      // Mantém os produtos já carregados.
    } finally {
      loadingAllRef.current = false;
    }
  }, []);

  useEffect(() => {
    async function load() {
      const db = getDb();
      if (!db) {
        setLoading(false);
        return;
      }
      try {
        const page = await fetchPage(db, null);
        setProducts(page.items);
        lastDocRef.current = page.last;
        setLastDoc(page.last);
        hasMoreRef.current = page.more;
        setHasMore(page.more);
        try {
          setReviewStats(await loadReviewStats(db));
        } catch {
          setReviewStats({});
        }
      } catch {
        setProducts([]);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  // Busca e filtro por categoria precisam enxergar o catálogo inteiro:
  // quando o cliente usa um dos dois, carrega o restante dos produtos.
  const filtering = search.trim() !== "" || category !== "todas";
  useEffect(() => {
    if (filtering && hasMore) {
      loadAll();
    }
  }, [search, category, hasMore, filtering, loadAll]);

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
    <div className="page-enter">
      <section className="hero">
        <div className="hero-main">
          <p className="hero-brand">
            <span className="brand-logo hero-logo">FI</span> Filipe
            Importados
          </p>
          <h1 className="hero-title">
            Produtos importados direto na sua casa
          </h1>
          <p className="hero-text">
            Grande variedade • Pagamento via Pix • Prazo confirmado no WhatsApp
          </p>
          <ul className="hero-badges" aria-label="Vantagens">
            <li>
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="10" fill="#4d9fff" />
                <path
                  d="M8 12.5l2.5 2.5L16 9.5"
                  stroke="#fff"
                  strokeWidth="2"
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="hero-badge-full">Frete calculado pelo CEP</span>
              <span className="hero-badge-short">Frete pelo CEP</span>
            </li>
            <li>
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <rect
                  x="7"
                  y="7"
                  width="10"
                  height="10"
                  transform="rotate(45 12 12)"
                  fill="#4d9fff"
                />
                <rect x="10.5" y="10.5" width="3" height="3" fill="#fff" />
              </svg>
              <span className="hero-badge-full">Pague com Pix</span>
              <span className="hero-badge-short">Pague com Pix</span>
            </li>
            <li>
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M2 6h12v10H2z" fill="#4d9fff" />
                <path d="M14 10h4l3.5 3.5V16h-7.5z" fill="#4d9fff" />
                <circle cx="7" cy="18" r="1.8" fill="#fff" />
                <circle cx="17" cy="18" r="1.8" fill="#fff" />
              </svg>
              <span className="hero-badge-full">Entrega em casa</span>
              <span className="hero-badge-short">Entrega em casa</span>
            </li>
          </ul>
        </div>
        <aside className="hero-card">
          <p className="hero-card-title">Confira o catálogo</p>
          <a className="hero-button" href="#catalogo">
            Ver produtos agora →
          </a>
        </aside>
      </section>

      {!isFirebaseConfigured() && (
        <div className="warning">
          <strong>Loja ainda não configurada:</strong> configure as variáveis
          do Firebase no arquivo <code>.env.local</code> (veja o README) para
          os produtos aparecerem aqui.
        </div>
      )}

      <div className="toolbar" id="catalogo">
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

      {categories.length > 1 && (
        <div className="pills" aria-label="Filtrar por categoria">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              className={category === c ? "pill pill-active" : "pill"}
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
            >
              {c === "todas" ? "Todas" : c}
            </button>
          ))}
        </div>
      )}

      <p className="muted">
        {loading
          ? "Carregando produtos..."
          : filtering && hasMore
            ? "Buscando em todos os produtos..."
            : `Mostrando ${filtering ? filtered.length : products.length} produto(s) — Carrinho: ${count} item(ns)`}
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
          <article key={p.id} className="card product-card">
            <Link href={`/produto/${p.id}`} aria-label={`Ver ${p.name}`}>
              {p.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="product-photo" src={p.photoUrl} alt={p.name} />
              ) : (
                <div className="product-photo-placeholder">Sem foto</div>
              )}
            </Link>
            <div className="card-body">
              <span className="badge">{p.category}</span>{" "}
              {p.freeShipping ? (
                <span className="badge badge-free">Frete grátis</span>
              ) : null}
              <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
                <Link className="product-name-link" href={`/produto/${p.id}`}>
                  {p.name}
                </Link>
              </h2>
              {reviewStats[p.id] && reviewStats[p.id]!.count > 0 ? (
                <p style={{ margin: 0 }}>
                  <Stars
                    value={reviewStats[p.id]!.avg}
                    count={reviewStats[p.id]!.count}
                    size="0.9rem"
                  />
                </p>
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  Sem avaliações ainda
                </p>
              )}
              {p.description ? <p className="muted">{p.description}</p> : null}
              <p className="price product-price">{brl(p.price)}</p>
              <p className="muted">
                {p.stock > 0 ? `Estoque: ${p.stock}` : "Esgotado"}
              </p>
              <button
                className={
                  addedId === p.id ? "add-button added" : "add-button"
                }
                disabled={p.stock <= 0}
                onClick={() => handleAdd(p)}
              >
                {addedId === p.id
                  ? "Adicionado ✓"
                  : "Adicionar ao carrinho"}
              </button>
            </div>
          </article>
        ))}
      </div>

      {!loading && hasMore && !filtering && (
        <div style={{ textAlign: "center", marginTop: 20 }}>
          <button
            type="button"
            className="hero-button"
            onClick={loadMore}
            disabled={loadingMore}
            style={{
              border: "none",
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: "1rem",
            }}
          >
            {loadingMore ? "Carregando..." : "Ver mais produtos"}
          </button>
        </div>
      )}
    </div>
  );
}
