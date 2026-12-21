"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, startAfter, where } from "firebase/firestore";
import type { DocumentData, Firestore, QueryDocumentSnapshot } from "firebase/firestore";
import { getDb, isFirebaseConfigured } from "@/lib/firebase";
import { loadCategories } from "@/lib/categories";
import { useCart } from "@/lib/cart";
import { brl } from "@/lib/format";
import type { Product } from "@/lib/types";

// Vitrine paginada: 5 produtos por vez, do mais novo ao mais antigo,
// em qualquer categoria (inclusive "Todas"). Cada visita gasta poucas
// leituras do banco, p/ caber mais gente no plano grátis. O botão
// "Ver mais produtos" busca a próxima página da categoria atual.
// A consulta por categoria usa um índice composto no Firestore
// (products: category asc, createdAt desc).
const PAGE_SIZE = 5;

// Lê uma página de produtos do banco, já filtrada pela categoria.
// Devolve os produtos, o último documento lido (p/ buscar a próxima
// página) e se ainda há mais.
async function fetchPage(
  db: Firestore,
  after: QueryDocumentSnapshot<DocumentData> | null,
  category: string
): Promise<{
  items: Product[];
  last: QueryDocumentSnapshot<DocumentData> | null;
  more: boolean;
}> {
  const snap = await getDocs(
    query(
      collection(db, "products"),
      ...(category !== "todas" ? [where("category", "==", category)] : []),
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

// Categorias da loja: aparecem desde a abertura, sem esperar o
// banco carregar, p/ a fileira de pílulas não surgir do nada e
// empurrar a vitrine p/ baixo (era isso que parecia bug na abertura).
// O banco só confirma/completa a lista depois.
const DEFAULT_CATEGORIES = [
  "Eletrônicos",
  "Calçados",
  "Perfumes",
  "Fones de Ouvido",
  "Smartwatch",
  "Caixas de Som",
  "Acessórios",
  "Casa e Utilidades",
  "Beleza e Cuidados",
];

// Carrossel de banners estilo Shopee, logo abaixo do hero: passa
// sozinho a cada 4s, aceita arrastar/deslizar (scroll-snap), tem
// pontinhos clicáveis e pausa enquanto o cliente interage. Sem
// bibliotecas: só React + CSS, p/ não pesar a loja.
type BannerSlide = {
  title: string;
  text: string;
  button: string;
  image?: string;
  emoji?: string;
  href?: string;
  category?: string;
};

const BANNER_SLIDES: BannerSlide[] = [
  {
    title: "Filipe Importados",
    text: "Pix aprovado na hora • até 12x no cartão",
    button: "Ver produtos",
    image: "/panda-mascote-3d.webp",
    href: "#catalogo",
  },
  {
    title: "Kit 4 Perfumes Árabes 25ml",
    text: "Yara, Asad, Khamrah e 9PM — R$ 249,99",
    button: "Ver o kit",
    image: "https://i.postimg.cc/dVdGHn8j/kit1-arabe-final.jpg",
    href: "/produto/yPVP4URO8Ono2kioPHNl",
  },
  {
    title: "Calçados importados",
    text: "Tênis das marcas que você conhece — frete a combinar",
    button: "Ver calçados",
    emoji: "👟",
    category: "Calçados",
  },
  {
    title: "Eletrônicos e smartwatch",
    text: "Fone, smartwatch e acessórios com preço de importado",
    button: "Ver eletrônicos",
    emoji: "⌚",
    category: "Eletrônicos",
  },
];

function BannerCarousel({
  onPickCategory,
}: {
  onPickCategory: (c: string) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(0);
  const activeRef = useRef(0);
  // Automático pausado até este instante (interação do cliente).
  const pauseUntilRef = useRef(0);
  // Posição do toque/clique inicial, p/ não abrir o slide ao arrastar.
  const dragStartXRef = useRef<number | null>(null);

  const goTo = useCallback((i: number) => {
    const track = trackRef.current;
    const slide = track?.children[i] as HTMLElement | undefined;
    if (!track || !slide) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    track.scrollTo({
      left: slide.offsetLeft,
      behavior: reduced ? "auto" : "smooth",
    });
  }, []);

  // Avanço automático a cada 4s (não roda com reduced-motion, com a
  // aba escondida ou logo depois de o cliente mexer no carrossel).
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    const id = window.setInterval(() => {
      if (document.hidden || Date.now() < pauseUntilRef.current) return;
      goTo((activeRef.current + 1) % BANNER_SLIDES.length);
    }, 4000);
    return () => window.clearInterval(id);
  }, [goTo]);

  function handleScroll() {
    const track = trackRef.current;
    if (!track) return;
    let best = 0;
    let bestDist = Infinity;
    Array.from(track.children).forEach((child, i) => {
      const dist = Math.abs(
        (child as HTMLElement).offsetLeft - track.scrollLeft
      );
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    });
    activeRef.current = best;
    setActive(best);
  }

  function pause() {
    pauseUntilRef.current = Date.now() + 8000;
  }

  function handleClickCapture(e: React.MouseEvent) {
    // Arrastou p/ deslizar: não abre o slide sem querer.
    if (
      dragStartXRef.current !== null &&
      Math.abs(e.clientX - dragStartXRef.current) > 12
    ) {
      e.preventDefault();
      e.stopPropagation();
    }
    dragStartXRef.current = null;
  }

  return (
    <section className="banner-carousel" aria-label="Destaques da loja">
      <div
        className="banner-track"
        ref={trackRef}
        onScroll={handleScroll}
        onPointerDown={(e) => {
          dragStartXRef.current = e.clientX;
          pause();
        }}
        onPointerUp={pause}
        onTouchStart={pause}
        onTouchEnd={pause}
        onMouseEnter={pause}
        onClickCapture={handleClickCapture}
      >
        {BANNER_SLIDES.map((s) => {
          const inner = (
            <>
              <span className="banner-text">
                <span className="banner-title">{s.title}</span>
                <span className="banner-sub">{s.text}</span>
                <span className="banner-button">{s.button} →</span>
              </span>
              {s.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="banner-image"
                  src={s.image}
                  alt={s.title}
                  loading="lazy"
                />
              ) : (
                <span className="banner-emoji" aria-hidden="true">
                  {s.emoji}
                </span>
              )}
            </>
          );
          return (
            <div className="banner-slide" key={s.title}>
              {s.category ? (
                <a
                  className="banner-card"
                  href="#catalogo"
                  aria-label={`${s.title}: ${s.text}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onPickCategory(s.category as string);
                    document
                      .getElementById("catalogo")
                      ?.scrollIntoView({ behavior: "smooth" });
                  }}
                >
                  {inner}
                </a>
              ) : s.href?.startsWith("/") ? (
                <Link
                  className="banner-card"
                  href={s.href}
                  aria-label={`${s.title}: ${s.text}`}
                >
                  {inner}
                </Link>
              ) : (
                <a
                  className="banner-card"
                  href={s.href}
                  aria-label={`${s.title}: ${s.text}`}
                >
                  {inner}
                </a>
              )}
            </div>
          );
        })}
      </div>
      <div className="banner-dots">
        {BANNER_SLIDES.map((s, i) => (
          <button
            key={s.title}
            type="button"
            className={i === active ? "banner-dot banner-dot-active" : "banner-dot"}
            aria-label={`Ir para o banner ${i + 1}: ${s.title}`}
            aria-current={i === active}
            onClick={() => {
              pause();
              goTo(i);
            }}
          />
        ))}
      </div>
    </section>
  );
}

export default function HomePage() {
  const { count } = useCart();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("todas");
  const [subcategory, setSubcategory] = useState("todas");
  // Trocar de categoria zera a subcategoria.
  function pickCategory(c: string) {
    setCategory(c);
    setSubcategory("todas");
  }
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Produtos já vistos nesta visita (de todas as páginas e categorias):
  // as pílulas de categoria/subcategoria são montadas a partir deles,
  // p/ não sumirem quando a categoria muda e a vitrine recomeça.
  const [seen, setSeen] = useState<Product[]>([]);
  // Categorias guardadas no banco ("settings/categories"): a vitrine
  // mostra todas desde a abertura, sem esperar o catálogo carregar.
  const [storedCategories, setStoredCategories] = useState<string[]>([]);
  useEffect(() => {
    const db = getDb();
    if (!db) return;
    loadCategories(db)
      .then(setStoredCategories)
      .catch(() => {});
  }, []);
  const addSeen = useCallback((items: Product[]) => {
    setSeen((prev) => {
      const ids = new Set(prev.map((p) => p.id));
      const fresh = items.filter((it) => !ids.has(it.id));
      return fresh.length ? [...prev, ...fresh] : prev;
    });
  }, []);
  // Refs espelham o estado p/ as funções de carregar (que são
  // estáveis) sempre enxergarem o valor atual.
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const hasMoreRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const loadingAllRef = useRef(false);
  const loadingRef = useRef(true);
  const categoryRef = useRef(category);
  categoryRef.current = category;
  // Soma uma página aos produtos já carregados, sem duplicar.
  const appendPage = useCallback(
    (page: {
      items: Product[];
      last: QueryDocumentSnapshot<DocumentData> | null;
      more: boolean;
    }) => {
      setProducts((prev) => {
        const ids = new Set(prev.map((p) => p.id));
        return [...prev, ...page.items.filter((it) => !ids.has(it.id))];
      });
      lastDocRef.current = page.last;
      setLastDoc(page.last);
      hasMoreRef.current = page.more;
      setHasMore(page.more);
    },
    []
  );
  // Busca a próxima página (5 produtos) da categoria atual e soma
  // aos já carregados.
  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || loadingRef.current || !hasMoreRef.current)
      return;
    const db = getDb();
    if (!db) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await fetchPage(
        db,
        lastDocRef.current,
        categoryRef.current
      );
      appendPage(page);
      addSeen(page.items);
    } catch {
      // Mantém os produtos já carregados; o cliente pode tentar de novo.
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [appendPage, addSeen]);

  // Carrega o restante da categoria atual, página por página. Usado
  // quando o cliente busca, p/ a busca ver tudo.
  const loadAll = useCallback(async () => {
    if (loadingAllRef.current) return;
    const db = getDb();
    if (!db) return;
    loadingAllRef.current = true;
    try {
      while (hasMoreRef.current) {
        const page = await fetchPage(
          db,
          lastDocRef.current,
          categoryRef.current
        );
        appendPage(page);
        addSeen(page.items);
      }
    } catch {
      // Mantém os produtos já carregados.
    } finally {
      loadingAllRef.current = false;
    }
  }, [appendPage, addSeen]);

  // Trocar de categoria recomeça a vitrine: primeira página (5
  // produtos) da nova categoria. Também roda na abertura da loja.
  useEffect(() => {
    let cancelled = false;
    async function loadFirst() {
      const db = getDb();
      if (!db) {
        loadingRef.current = false;
        setLoading(false);
        return;
      }
      loadingRef.current = true;
      setLoading(true);
      setProducts([]);
      lastDocRef.current = null;
      setLastDoc(null);
      hasMoreRef.current = false;
      setHasMore(false);
      try {
        const page = await fetchPage(db, null, category);
        if (cancelled) return;
        setProducts(page.items);
        addSeen(page.items);
        lastDocRef.current = page.last;
        setLastDoc(page.last);
        hasMoreRef.current = page.more;
        setHasMore(page.more);
      } catch {
        if (!cancelled) setProducts([]);
      } finally {
        if (!cancelled) {
          loadingRef.current = false;
          setLoading(false);
        }
      }
    }
    loadFirst();
    return () => {
      cancelled = true;
    };
  }, [category, addSeen]);

  const filtering =
    search.trim() !== "" || category !== "todas" || subcategory !== "todas";

  const filtered = products.filter((p) => {
    const okCategory = category === "todas" || p.category === category;
    // Sem subcategoria, o produto vale como Unissex: aparece em
    // todos os filtros de subcategoria da categoria dele.
    const sub = p.subcategory || "Unissex";
    const okSubcategory =
      subcategory === "todas" ||
      sub === subcategory ||
      sub === "Unissex";
    const q = search.trim().toLowerCase();
    const okSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      (p.description || "").toLowerCase().includes(q);
    return okCategory && okSubcategory && okSearch;
  });

  // A busca precisa enxergar o catálogo inteiro: carrega o restante
  // da categoria. Sem busca, o filtro de subcategoria só usa o que
  // já carregou; se a página atual não tiver nada dele, busca a
  // próxima página sozinho.
  useEffect(() => {
    if (loading) return;
    if (search.trim() !== "" && hasMore) {
      loadAll();
    } else if (filtering && hasMore && filtered.length === 0) {
      loadMore();
    }
  }, [
    search,
    category,
    subcategory,
    hasMore,
    loading,
    filtering,
    filtered.length,
    loadAll,
    loadMore,
  ]);

  const categories = useMemo(() => {
    // Sem duplicar: a lista do banco repete as categorias fixas
    // acima, então cada nome entra uma vez só, na ordem.
    const all: string[] = [];
    const add = (c: string) => {
      if (c && !all.includes(c)) all.push(c);
    };
    add("todas");
    DEFAULT_CATEGORIES.forEach(add);
    storedCategories.forEach(add);
    for (const c of new Set(seen.map((p) => p.category))) add(c);
    return all;
  }, [seen, storedCategories]);

  // Subcategorias da categoria escolhida (sem "Unissex": o unissex
  // aparece tanto no filtro Feminino quanto no Masculino).
  const subcategories = useMemo(() => {
    if (category === "todas") return [];
    const found = new Set<string>();
    for (const p of seen) {
      if (
        p.category === category &&
        p.subcategory &&
        p.subcategory !== "Unissex"
      ) {
        found.add(p.subcategory);
      }
    }
    return [...found].sort();
  }, [seen, category]);

  return (
    <div className="page-enter">
      <section className="hero">
        <div className="hero-main">
          <p className="hero-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="hero-panda"
              src="/panda-mascote-3d.webp"
              alt="Mascote panda da Filipe Importados"
              width={72}
              height={73}
            />{" "}
            Filipe Importados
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

      <BannerCarousel onPickCategory={pickCategory} />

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
      </div>

      {categories.length > 1 && (
        <div className="pills" aria-label="Filtrar por categoria">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              className={category === c ? "pill pill-active" : "pill"}
              aria-pressed={category === c}
              onClick={() => pickCategory(c)}
            >
              {c === "todas" ? "Todas" : c}
            </button>
          ))}
        </div>
      )}

      {subcategories.length > 0 && (
        <div className="pills" aria-label="Filtrar por subcategoria">
          {["todas", ...subcategories].map((s) => (
            <button
              key={s}
              type="button"
              className={subcategory === s ? "pill pill-active" : "pill"}
              aria-pressed={subcategory === s}
              onClick={() => setSubcategory(s)}
            >
              {s === "todas" ? "Todos" : s}
            </button>
          ))}
        </div>
      )}

      <p className="muted">
        {loading
          ? "Carregando produtos..."
          : search.trim() !== "" && hasMore
            ? "Buscando em todos os produtos..."
            : `Mostrando ${filtered.length} produto(s) — Carrinho: ${count} item(ns)`}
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

      {loading && products.length === 0 ? (
        <div className="grid" aria-hidden="true">
          {Array.from({ length: PAGE_SIZE }).map((_, i) => (
            <div key={i} className="card skeleton-card">
              <div className="skeleton skeleton-card-photo" />
              <div className="skeleton-card-body">
                <div className="skeleton skeleton-line" />
                <div className="skeleton skeleton-line skeleton-line-short" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid">
          {filtered.map((p, i) => (
            <article
              key={p.id}
              className="card product-card"
              style={{ animationDelay: `${Math.min(i, 9) * 40}ms` }}
            >
            <Link
              href={`/produto/${p.id}`}
              aria-label={`Ver ${p.name}`}
              className="product-photo-link"
            >
              {p.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="product-photo" src={p.photoUrl} alt={`${p.name} — ${p.category} na Filipe Importados`} loading="lazy" />
              ) : (
                <div className="product-photo-placeholder">Sem foto</div>
              )}
              {p.stock <= 0 ? (
                <span className="product-soldout">Esgotado</span>
              ) : null}
            </Link>
            <div className="card-body card-body-compact">
              <h2 className="product-card-name">
                <Link className="product-name-link" href={`/produto/${p.id}`}>
                  {p.name}
                </Link>
              </h2>
              <p className="price product-price">{brl(p.price)}</p>
              <p className="product-seller">
                <span className="product-seller-check" aria-hidden="true">
                  ✓
                </span>{" "}
                Filipe Importados
              </p>
            </div>
          </article>
        ))}
        </div>
      )}

      {!loading && hasMore && (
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
