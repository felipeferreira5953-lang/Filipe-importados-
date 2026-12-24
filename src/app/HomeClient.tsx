"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, startAfter, where } from "firebase/firestore";
import type { DocumentData, Firestore, QueryDocumentSnapshot } from "firebase/firestore";
import { getDb, isFirebaseConfigured } from "@/lib/firebase";
import { loadCategories } from "@/lib/categories";
import { brl } from "@/lib/format";
import type { Product } from "@/lib/types";
import { toPublicProduct } from "@/lib/publicProduct";
import {
  LOJINHAS_PANEL_URL,
  fetchLojinhaProducts,
  isLojinhaProduct,
  sellerNameOf,
} from "@/lib/lojinhas";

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
  // Whitelist pública: fornecedor (supplierUrl/supplierWhatsapp)
  // nunca entra na vitrine nem no carrinho/localStorage.
  const items = snap.docs
    .map((d) => toPublicProduct(d.data(), d.id))
    .filter((p): p is Product => p !== null);
  return {
    items,
    last: snap.docs[snap.docs.length - 1] ?? null,
    more: snap.docs.length === PAGE_SIZE,
  };
}

// Busca: lê o RESTANTE da categoria numa viagem só (sem limit),
// a partir do último documento já lido. Lê exatamente os mesmos
// documentos que as páginas de 5 leriam — mesma quantidade de
// leituras no Firestore, só sem as idas e vindas que travavam o
// "Buscando..." quando um lote falhava no caminho.
async function fetchRest(
  db: Firestore,
  after: QueryDocumentSnapshot<DocumentData> | null,
  category: string
): Promise<{ items: Product[]; last: QueryDocumentSnapshot<DocumentData> | null }> {
  const snap = await getDocs(
    query(
      collection(db, "products"),
      ...(category !== "todas" ? [where("category", "==", category)] : []),
      orderBy("createdAt", "desc"),
      ...(after ? [startAfter(after)] : [])
    )
  );
  const items = snap.docs
    .map((d) => toPublicProduct(d.data(), d.id))
    .filter((p): p is Product => p !== null);
  return { items, last: snap.docs[snap.docs.length - 1] ?? after };
}

// Normaliza p/ busca sem acento: "tenis" acha "Tênis" e "camera"
// acha "Câmera", do jeito que o cliente digita no celular.
function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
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


// Ícones certos de cada categoria (SVG leve, cor do botão).
const CATEGORY_ICON_PATHS: Record<string, React.ReactNode> = {
  todas: (<><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></>),
  "Eletrônicos": (<><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/></>),
  Perfumes: (<><path d="M10 2.5h4M11 2.5v3h2v-3M9 8.5h6l1 13H8l1-13Z"/><path d="M9.5 8.5V6a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2.5"/></>),
  "Calçados": (<path d="M3 16.5c4-.5 7-2 9.5-5l2 2c2 1.5 4.5 2 6.5 2v3H3v-2Z"/>),
  Smartwatch: (<><rect x="7" y="6" width="10" height="12" rx="3"/><path d="M10 6l.7-3.5h2.6L14 6M10 18l.7 3.5h2.6L14 18M12 10v2.5l1.8 1"/></>),
  "Fones de Ouvido": (<><path d="M4 15v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="7" rx="1.5"/><rect x="17" y="14" width="4" height="7" rx="1.5"/></>),
  "Casa e Utilidades": (<path d="M4 11 12 4l8 7M6.5 9.5V20h11V9.5M10 20v-5h4v5"/>),
  "Beleza e Cuidados": (<><path d="M12 21c-4-3.5-7-6.5-7-10a7 7 0 0 1 14 0c0 3.5-3 6.5-7 10Z"/><path d="M12 21V11M12 14c-2 0-3.5-1.2-4-3 2 0 3.5 1.2 4 3Zm0-3c2 0 3.5-1.2 4-3-2 0-3.5 1.2-4 3Z"/></>),
  "Caixas de Som": (<><rect x="6" y="3" width="12" height="18" rx="2"/><circle cx="12" cy="14" r="3.5"/><circle cx="12" cy="7.5" r="1.3"/></>),
  "Acessórios": (<><path d="M6 8h12l-1 13H7L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></>),
};
function CategoryIcon({ name }: { name: string }) {
  return (
    <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {CATEGORY_ICON_PATHS[name] ?? CATEGORY_ICON_PATHS["Acessórios"]}
    </svg>
  );
}

// Pílula de frete do card: sempre o frete REAL do produto.
function freightLabel(p: Product): string {
  if (p.freeShipping) return "Frete grátis";
  if (p.freightToConfirm) return "Frete a combinar";
  return "Frete pelo CEP";
}

// Avatar do lojista no card: Felipe continua "FI"; lojinha usa as
// iniciais do nome dela.
function sellerInitials(p: Product): string {
  if (!isLojinhaProduct(p)) return "FI";
  const words = sellerNameOf(p).trim().split(/\s+/).filter(Boolean);
  const initials = words
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return initials || "LJ";
}

export default function HomePage() {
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
  // Busca carregando o catálogo inteiro (uma viagem só). O aviso
  // "Buscando..." depende DESTE estado, não de hasMore: se a
  // leitura falhar, o aviso desliga e mostra o que já achou.
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  // Produtos já vistos nesta visita (de todas as páginas e categorias):
  // as pílulas de categoria/subcategoria são montadas a partir deles,
  // p/ não sumirem quando a categoria muda e a vitrine recomeça.
  const [seen, setSeen] = useState<Product[]>([]);
  // Categorias guardadas no banco ("settings/categories", lidas
  // pela rota /api/store-settings): a vitrine mostra todas desde a
  // abertura, sem esperar o catálogo carregar.
  const [storedCategories, setStoredCategories] = useState<string[]>([]);
  // Produtos das lojinhas parceiras (Worker/D1), misturados na mesma
  // grade. Se a API falhar, fica [] e a vitrine segue só com os
  // produtos do Felipe — nunca esconde o Firebase.
  const [lojinhaProducts, setLojinhaProducts] = useState<Product[]>([]);
  useEffect(() => {
    loadCategories()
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
  useEffect(() => {
    let cancelled = false;
    fetchLojinhaProducts()
      .then((items) => {
        if (cancelled || items.length === 0) return;
        setLojinhaProducts(items);
        addSeen(items);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [addSeen]);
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

  // Carrega o restante da categoria atual numa viagem só. Usado
  // quando o cliente busca, p/ a busca ver tudo. Se falhar, desliga
  // o "Buscando...", mantém o que já achou e avisa — nunca trava.
  // Não tenta de novo sozinho (searchFailed) p/ não entrar em loop;
  // trocar de categoria ou limpar a busca libera nova tentativa.
  const loadAll = useCallback(async () => {
    if (loadingAllRef.current || !hasMoreRef.current) return;
    const db = getDb();
    if (!db) return;
    const cat = categoryRef.current;
    loadingAllRef.current = true;
    setSearching(true);
    try {
      const rest = await fetchRest(db, lastDocRef.current, cat);
      // Categoria trocou no caminho: descarta, a nova vitrine manda.
      if (categoryRef.current !== cat) return;
      appendPage({ items: rest.items, last: rest.last, more: false });
      addSeen(rest.items);
      setSearchFailed(false);
    } catch {
      if (categoryRef.current === cat) setSearchFailed(true);
    } finally {
      loadingAllRef.current = false;
      setSearching(false);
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
      setSearchFailed(false);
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

  // Mesmo filtro (busca/categoria/subcategoria) p/ Felipe e lojinhas.
  const matchesFilter = (p: Product) => {
    const okCategory = category === "todas" || p.category === category;
    // Sem subcategoria, o produto vale como Unissex: aparece em
    // todos os filtros de subcategoria da categoria dele.
    const sub = p.subcategory || "Unissex";
    const okSubcategory =
      subcategory === "todas" ||
      sub === subcategory ||
      sub === "Unissex";
    const q = normalizeText(search);
    const okSearch =
      !q ||
      normalizeText(p.name).includes(q) ||
      normalizeText(p.category || "").includes(q) ||
      normalizeText(p.subcategory || "").includes(q) ||
      normalizeText(p.description || "").includes(q) ||
      normalizeText(sellerNameOf(p)).includes(q);
    return okCategory && okSubcategory && okSearch;
  };
  const filtered = products.filter(matchesFilter);
  // Grade final: Felipe + lojinhas juntos, do mais novo ao mais
  // antigo. A paginação ("Ver mais") continua sendo só do Firebase;
  // os produtos das lojinhas já vêm todos de uma vez da API.
  const displayed = [...filtered, ...lojinhaProducts.filter(matchesFilter)]
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));

  // A busca precisa enxergar o catálogo inteiro: carrega o restante
  // da categoria. Sem busca, o filtro de subcategoria só usa o que
  // já carregou; se a página atual não tiver nada dele, busca a
  // próxima página sozinho.
  useEffect(() => {
    if (loading) return;
    if (search.trim() === "" && searchFailed) setSearchFailed(false);
    if (search.trim() !== "" && hasMore && !searchFailed) {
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
    searchFailed,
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
      {/* Busca igual protótipo: campo grande + botão azul de lupa,
          logo abaixo do topo. A busca continua vendo o catálogo
          inteiro (loadAll) como antes. */}
      <form
        className="search-row"
        id="catalogo"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          document
            .getElementById("recomendados")
            ?.scrollIntoView({ behavior: "smooth" });
        }}
      >
        <input
          type="search"
          placeholder="Buscar produtos..."
          aria-label="Buscar produtos"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button type="submit" className="search-button" aria-label="Buscar">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
            <path d="m15.5 15.5 5 5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      </form>

      {/* Categorias em quadrados arredondados roláveis, igual protótipo */}
      {categories.length > 1 && (
        <div className="cats" aria-label="Filtrar por categoria">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              className={category === c ? "catbtn catbtn-active" : "catbtn"}
              aria-pressed={category === c}
              onClick={() => pickCategory(c)}
            >
              <CategoryIcon name={c} />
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

      {/* Banner marketplace igual protótipo (primeiro banner visível) */}
      <section className="banner-market" aria-label="Marketplace Filipe Importados — lojinhas abertas">
        <small>LOJINHAS ABERTAS</small>
        <h1>
          Marketplace
          <br />
          Filipe Importados
        </h1>
        <p>Todos os produtos juntos, cada um com seu lojista.</p>
        <a className="banner-market-button" href="#recomendados">
          Ver agora ›
        </a>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="banner-market-panda"
          src="/panda-mascote-3d.webp"
          alt=""
          width={118}
          height={120}
          loading="lazy"
        />
      </section>

      {!isFirebaseConfigured() && (
        <div className="warning">
          <strong>Loja ainda não configurada:</strong> configure as variáveis
          do Firebase no arquivo <code>.env.local</code> (veja o README) para
          os produtos aparecerem aqui.
        </div>
      )}

      <h2 className="section-title" id="recomendados">
        Recomendados para você
      </h2>

      {(loading || searching) && (
        <p className="muted" role="status">
          {loading
            ? "Carregando produtos..."
            : "Buscando em todos os produtos..."}
        </p>
      )}

      {searchFailed && search.trim() !== "" && (
        <p className="muted" role="status">
          Não consegui carregar todos os produtos agora — mostrando o
          que já achei. Toque em “Ver mais produtos” ou tente de novo
          em instantes.
        </p>
      )}

      {!loading && products.length === 0 && lojinhaProducts.length === 0 && (
        <div className="notice">
          <strong>Catálogo vazio por enquanto.</strong>
          <p>
            O lojista ainda não cadastrou produtos. Volte em breve — os
            primeiros produtos serão cadastrados na área do lojista.
          </p>
        </div>
      )}

      {!loading &&
        (products.length > 0 || lojinhaProducts.length > 0) &&
        displayed.length === 0 && (
        <div className="notice">
          <strong>Nenhum produto encontrado nesse filtro.</strong>
          <p>Troque a categoria ou limpe a busca para ver tudo de novo.</p>
        </div>
      )}

      {loading && products.length === 0 && lojinhaProducts.length === 0 ? (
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
          {displayed.map((p, i) => (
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
                  <img
                    className="product-photo"
                    src={p.photoUrl}
                    alt={`${p.name} — ${p.category} na Filipe Importados`}
                    loading="lazy"
                  />
                ) : (
                  <div className="product-photo-placeholder">
                    Filipe Importados
                  </div>
                )}
                {p.stock <= 0 ? (
                  <span className="product-soldout">Esgotado</span>
                ) : null}
              </Link>
              <div className="card-body card-body-compact">
                <h3 className="product-card-name">
                  <Link className="product-name-link" href={`/produto/${p.id}`}>
                    {p.name}
                  </Link>
                </h3>
                <p className="product-meta">
                  <span>{p.category}</span>
                  <span>{freightLabel(p)}</span>
                </p>
                <p className="price product-price">{brl(p.price)}</p>
                <p className="product-seller">
                  <span className="product-seller-avatar" aria-hidden="true">
                    {sellerInitials(p)}
                  </span>
                  <span className="product-seller-name">{sellerNameOf(p)}</span>
                  <span
                    className="product-seller-check"
                    aria-label="Lojista verificado"
                    title="Lojista verificado"
                  >
                    ✓
                  </span>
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

      {/* Lojinhas abertas: cadastro de lojista no painel do Worker */}
      <h2 className="section-title" id="lojinhas">
        Lojinhas
      </h2>
      <p className="muted" style={{ marginTop: -6 }}>
        Venda na Filipe Importados com sua própria lojinha: seus produtos
        aparecem aqui na vitrine, junto com os da loja.
      </p>
      <p>
        <a
          className="lojinhas-cta"
          href={LOJINHAS_PANEL_URL}
          aria-label="Quero vender aqui — abrir o painel do lojista"
        >
          Quero vender aqui ›
        </a>
      </p>
      <div className="lojinhas">
        <div className="shop-card">
          <b>Sem mensalidade</b>
          <p>Você só paga quando vender</p>
          <p className="shop-strong">12% de comissão por venda</p>
        </div>
        <div className="shop-card">
          <b>Dropshipping</b>
          <p>Venda sem estoque: o fornecedor envia direto pro cliente</p>
          <p>Um lojista por pedido</p>
        </div>
        <div className="shop-card">
          <b>Repasse em dia fixo</b>
          <p>
            Repasse semanal em dia fixo, depois da entrega e do prazo de
            arrependimento de 7 dias
          </p>
        </div>
        <div className="shop-card">
          <b>Link e painel próprios</b>
          <p>Sua lojinha com link próprio e painel do lojista</p>
          <p>Pix ou cartão em até 12x pro cliente</p>
        </div>
      </div>

      {/* Carrossel de destaques existente, depois das lojinhas */}
      <div style={{ marginTop: 26 }}>
        <BannerCarousel onPickCategory={pickCategory} />
      </div>
    </div>
  );
}
