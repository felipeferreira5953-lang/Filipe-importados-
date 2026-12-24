"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { getDb, isFirebaseConfigured, STORE } from "@/lib/firebase";
import { useCart } from "@/lib/cart";
import { brl } from "@/lib/format";
import type { Product, Review } from "@/lib/types";
import { averageOf, loadReviews, submitReview } from "@/lib/reviews";
import { Stars } from "@/lib/Stars";
import { fetchLojinhaProduct, fetchLojinhaProducts, sellerNameOf } from "@/lib/lojinhas";
import { toPublicProduct } from "@/lib/publicProduct";
import {
  formatCep,
  freightForSizeRegion,
  loadFreightSettings,
  lookupCep,
  productSize,
} from "@/lib/freight";

// Descrição curta: primeiras frases da descrição existente (sem
// inventar especificação), p/ quem decide rápido. Devolve também o
// restante, p/ o texto completo não repetir o começo.
// Ponto entre dígitos (Bluetooth 5.3, 1.53", ANC 4.0) NÃO é fim de
// frase — só corta em . ! ? seguido de espaço/fim, nunca no meio de
// um número, e o restante sempre começa em palavra inteira.
function splitDescription(description?: string): { short: string; full: string; hasMore: boolean } {
  const full = (description || "").trim();
  if (!full) return { short: "", full: "", hasMore: false };
  // Descrição curta já cabe: mostra completa direto, sem botão.
  if (full.length <= 140) return { short: full, full, hasMore: false };
  // Prévia: primeiras frases completas até ~110 caracteres.
  // Ponto entre dígitos (Bluetooth 5.3, 1.53") não encerra frase.
  const ends: number[] = [];
  for (let i = 0; i < full.length; i++) {
    const ch = full[i];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;
    if (ch === "." && /\d/.test(full[i - 1] || "") && /\d/.test(full[i + 1] || "")) continue;
    let j = i;
    while (j + 1 < full.length && full[j + 1] === ".") j++;
    let k = j + 1;
    while (k < full.length && "\"')\]]".includes(full[k])) k++;
    if (k >= full.length || /\s/.test(full[k])) ends.push(k);
    i = j;
  }
  let shortEnd = 0;
  for (const end of ends) {
    if (end > 130) break;
    shortEnd = end;
    if (shortEnd >= 80) break;
  }
  let short = shortEnd ? full.slice(0, shortEnd).trim() : "";
  if (!short) {
    const cut = full.slice(0, 110);
    short = cut.slice(0, Math.max(cut.lastIndexOf(" "), 0)).trimEnd() + "…";
  }
  return { short, full, hasMore: true };
}

function freightLabel(p: Product): string {
  if (p.freeShipping) return "Frete grátis";
  if (p.freightToConfirm) return "Frete a combinar";
  return "Frete pelo CEP";
}

// Página do produto: foto, preço, avaliações e formulário p/
// o cliente avaliar. A avaliação com WhatsApp de um pedido pago
// ganha o selo "Compra verificada".
export default function ProductClient() {
  const params = useParams();
  const id = String(params.id || "");
  const router = useRouter();
  const { add, items, notice } = useCart();

  const [product, setProduct] = useState<Product | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [related, setRelated] = useState<Product[]>([]);
  const [added, setAdded] = useState(false);
  const [selectedSize, setSelectedSize] = useState("");
  const [showFullDesc, setShowFullDesc] = useState(false);
  const goToCartTimer = useRef<number | null>(null);

  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [formMsg, setFormMsg] = useState("");
  const [cep, setCep] = useState("");
  const [freightMsg, setFreightMsg] = useState("");
  const [calculatingFreight, setCalculatingFreight] = useState(false);

  useEffect(() => {
    return () => {
      if (goToCartTimer.current) window.clearTimeout(goToCartTimer.current);
    };
  }, []);

  const isLojinha = id.startsWith("lj:");

  useEffect(() => {
    setSelectedSize("");
    setAdded(false);
    setShowFullDesc(false);
    setRelated([]);
    async function load() {
      // Produto de lojinha parceira: vem da API do Worker/D1, não do
      // Firestore. Sem avaliações (a lojinha ainda não tem sistema de
      // avaliação — nunca inventar estrela/selo).
      if (id.startsWith("lj:")) {
        try {
          const found = await fetchLojinhaProduct(id);
          if (!found) setNotFound(true);
          else setProduct(found);
        } catch {
          setNotFound(true);
        } finally {
          setLoading(false);
        }
        return;
      }
      const db = getDb();
      if (!db || !isFirebaseConfigured()) {
        setLoading(false);
        return;
      }
      try {
        const snap = await getDoc(doc(db, "products", id));
        // Whitelist pública: dados do fornecedor não vão p/ a tela
        // nem p/ o carrinho.
        const publicProduct = snap.exists()
          ? toPublicProduct(snap.data(), snap.id)
          : null;
        if (!publicProduct) {
          setNotFound(true);
        } else {
          setProduct(publicProduct);
          setReviews(await loadReviews(db, id));
        }
      } catch {
        setNotFound(true);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [id]);

  // Relacionados: mesma categoria, só cards p/ a página do produto
  // (não adiciona ao carrinho, então não mistura lojistas). Leitura
  // leve: no máximo 8 documentos, reaproveitando o índice da vitrine.
  useEffect(() => {
    if (!product) return;
    let cancelled = false;
    async function loadRelated() {
      try {
        let items: Product[] = [];
        if (isLojinha) {
          items = await fetchLojinhaProducts();
        } else {
          const db = getDb();
          if (!db || !isFirebaseConfigured()) return;
          const snap = await getDocs(
            query(
              collection(db, "products"),
              where("category", "==", product!.category),
              orderBy("createdAt", "desc"),
              limit(8)
            )
          );
          items = snap.docs
            .map((d) => toPublicProduct(d.data(), d.id))
            .filter((p): p is Product => p !== null);
        }
        if (cancelled) return;
        setRelated(
          items
            .filter(
              (p) =>
                p.id !== product!.id &&
                p.category === product!.category &&
                p.stock > 0
            )
            .slice(0, 6)
        );
      } catch {
        // Relacionados são um extra: se falhar, a página segue normal.
      }
    }
    loadRelated();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product?.id]);

  function handleAdd() {
    if (!product) return;
    // Produto com tamanhos (ex.: sapato): só adiciona depois que o
    // cliente escolhe o tamanho.
    const sizes = product.sizes ?? [];
    if (sizes.length > 0 && !selectedSize) return;
    const inCartTotal = items
      .filter((i) => i.product.id === product.id)
      .reduce((s, i) => s + i.quantity, 0);
    if (inCartTotal >= product.stock) return;
    // Um lojista por pedido: se o carrinho é de outro lojista, o add
    // bloqueia, mostra o aviso (notice) e nada é apagado.
    if (!add(product, selectedSize || undefined)) return;
    setAdded(true);
    if (goToCartTimer.current) window.clearTimeout(goToCartTimer.current);
    goToCartTimer.current = window.setTimeout(() => {
      router.push("/carrinho");
    }, 650);
  }

  async function handleFreightCalc() {
    if (!product) return;
    setCalculatingFreight(true);
    setFreightMsg("");
    try {
      const found = await lookupCep(cep);
      const settings = await loadFreightSettings();
      const value = freightForSizeRegion(
        settings.bySize,
        productSize(product),
        found.region
      );
      setFreightMsg(
        `Frete para ${found.city}/${found.uf}: ${brl(value)} (tabela da loja, confirmado no carrinho)`
      );
    } catch (e) {
      setFreightMsg(
        e instanceof Error ? e.message.replace("Escolha o estado abaixo.", "Confira o CEP e tente de novo.") : "Não consegui consultar o CEP agora."
      );
    } finally {
      setCalculatingFreight(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormMsg("");
    setSending(true);
    const res = await submitReview({
      productId: id,
      name,
      whatsapp: whatsapp || undefined,
      rating,
      comment,
    });
    setSending(false);
    if (!res.ok) {
      setFormMsg(res.error || "Não foi possível enviar a avaliação.");
      return;
    }
    setFormMsg(
      res.verified
        ? "Avaliação enviada! Obrigado — marcada como compra verificada ✓"
        : "Avaliação enviada! Obrigado."
    );
    setComment("");
    const db = getDb();
    if (db) setReviews(await loadReviews(db, id));
  }

  // Carregando: esqueleto no mesmo formato da página, p/ nada pular
  // de lugar quando o produto chegar — a transição fica suave.
  if (loading) {
    return (
      <div className="page-enter">
        <p>
          <Link href="/">← Voltar para a loja</Link>
        </p>
        <div className="product-detail" aria-hidden="true">
          <div className="skeleton skeleton-photo" />
          <div className="product-detail-info">
            <div className="skeleton skeleton-line skeleton-line-short" />
            <div className="skeleton skeleton-line skeleton-line-title" />
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-line skeleton-line-short" />
            <div className="skeleton skeleton-line skeleton-line-price" />
            <div className="skeleton skeleton-line skeleton-line-button" />
          </div>
        </div>
      </div>
    );
  }
  if (notFound || !product) {
    return (
      <div className="notice">
        <strong>Produto não encontrado.</strong>
        <p>
          <Link href="/">Voltar para a loja</Link>
        </p>
      </div>
    );
  }

  const { avg, count } = averageOf(reviews);
  const { short: shortDesc, full: fullDesc, hasMore: descHasMore } = splitDescription(product.description);

  return (
    <div className="page-enter">
      <p>
        <Link href="/">← Voltar para a loja</Link>
      </p>
      <div className="product-detail fade-in" key={product.id}>
        {product.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="product-detail-photo"
            src={product.photoUrl}
            alt={`${product.name} — ${product.category} na Filipe Importados`}
          />
        ) : (
          <div className="product-photo-placeholder">Sem foto</div>
        )}
        <div className="product-detail-info">
          <span className="badge">{product.category}</span>{" "}
          {product.subcategory ? (
            <span className="badge">{product.subcategory}</span>
          ) : null}{" "}
          {product.origin === "Paraguai" ? (
            <span className="badge">🇵🇾 Importado do Paraguai</span>
          ) : product.origin ? (
            <span className="badge">Origem: {product.origin}</span>
          ) : null}{" "}
          {product.freeShipping ? (
            <span className="badge badge-free">Frete grátis</span>
          ) : null}{" "}
          {product.freightToConfirm ? (
            <span className="badge">Frete a combinar</span>
          ) : null}
          <h1 style={{ margin: "8px 0", fontSize: "1.4rem" }}>
            {product.name}
          </h1>
          {shortDesc ? <p className="product-short-desc">{shortDesc}</p> : null}
          {isLojinha ? null : count > 0 ? (
            <p style={{ margin: "4px 0" }}>
              <Stars value={avg} count={count} />
            </p>
          ) : (
            <p className="muted" style={{ margin: "4px 0" }}>
              Sem avaliações ainda — seja o primeiro a avaliar!
            </p>
          )}
          <p className="product-seller" style={{ borderTop: "none", paddingTop: 0 }}>
            <span className="product-seller-name">
              Vendido por <strong>{sellerNameOf(product)}</strong>
              {isLojinha ? " (lojinha parceira)" : ""}
            </span>
            <span
              className="product-seller-check"
              aria-label="Lojista verificado"
              title="Lojista verificado"
            >
              ✓
            </span>
          </p>
          {descHasMore ? (
            <div className="more-info">
              <button
                type="button"
                className="more-info-button"
                aria-expanded={showFullDesc}
                aria-controls="product-full-desc"
                onClick={() => setShowFullDesc((v) => !v)}
              >
                {showFullDesc ? "Menos informações" : "Mais informações"}
                <span className={showFullDesc ? "more-info-chevron open" : "more-info-chevron"} aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
                </span>
              </button>
              {showFullDesc ? (
                <p className="muted more-info-text" id="product-full-desc">{fullDesc}</p>
              ) : null}
            </div>
          ) : null}
          <p className="price product-detail-price">{brl(product.price)}</p>
          <p className="product-pay-line">
            no Pix ou cartão em até 12x de {brl(product.price / 12)}
            <span className="muted">
              {" "}
              · {product.stock > 0 ? "em estoque" : "esgotado"}
            </span>
          </p>
          <div className="freight-box">
            <div className="freight-box-row">
              <span className="freight-box-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></svg>
              </span>
              <div className="freight-box-main">
                <p className="freight-box-title">
                  {product.freeShipping
                    ? "Frete grátis"
                    : product.freightToConfirm
                      ? "Frete a combinar — confirmado no WhatsApp"
                      : "Calcule o frete pelo CEP"}
                </p>
                {product.freeShipping ? (
                  <p className="muted freight-box-text">Você não paga frete neste item.</p>
                ) : product.freightToConfirm ? (
                  <p className="muted freight-box-text">O valor do frete é confirmado no seu WhatsApp após a compra — não é cobrado no checkout.</p>
                ) : (
                  <div className="freight-cep-row">
                    <input
                      className="freight-cep-input"
                      value={cep}
                      onChange={(e) => setCep(formatCep(e.target.value))}
                      inputMode="numeric"
                      placeholder="Digite seu CEP"
                      aria-label="Digite seu CEP"
                      maxLength={9}
                    />
                    <button type="button" className="freight-cep-button" onClick={handleFreightCalc} disabled={calculatingFreight}>
                      {calculatingFreight ? "Calculando..." : "Calcular"}
                    </button>
                  </div>
                )}
                {freightMsg ? <p className="freight-box-result" role="status">{freightMsg}</p> : null}
              </div>
            </div>
            <p className="freight-box-deadline">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>
              Prazo confirmado no WhatsApp
            </p>
          </div>
          <ul className="trust-seals" aria-label="Garantias da compra">
            <li>
              <span className="trust-seal-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></svg>
              </span>
              <span className="trust-seal-label">Compra protegida</span>
              <span className="trust-seal-sub">Seus dados seguros</span>
            </li>
            <li>
              <span className="trust-seal-icon trust-seal-icon-whats" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>
              </span>
              <span className="trust-seal-label">Atendimento no WhatsApp</span>
              <span className="trust-seal-sub">Resposta rápida</span>
            </li>
          </ul>
          {product.sizes && product.sizes.length > 0 ? (
            <div>
              <p style={{ margin: "8px 0 6px", fontWeight: 600 }}>
                Tamanho
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {product.sizes.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSelectedSize(s)}
                    className={
                      selectedSize === s ? "pill pill-active" : "pill"
                    }
                    aria-pressed={selectedSize === s}
                  >
                    {s}
                  </button>
                ))}
              </div>
              {!selectedSize ? (
                <p className="muted" style={{ margin: "6px 0 0" }}>
                  Escolha o tamanho para adicionar ao carrinho.
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="buy-actions">
            <button
              className={added ? "add-button added" : "add-button"}
              disabled={
                product.stock <= 0 ||
                (product.sizes !== undefined &&
                  product.sizes.length > 0 &&
                  !selectedSize)
              }
              onClick={handleAdd}
            >
              {added
                ? "Adicionado ✓"
                : product.stock <= 0
                  ? "Esgotado"
                  : product.sizes !== undefined &&
                      product.sizes.length > 0 &&
                      !selectedSize
                    ? "Escolha o tamanho"
                    : (<><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="8" cy="21" r="1" /><circle cx="19" cy="21" r="1" /><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" /></svg> Comprar agora</>)}
            </button>
            {STORE.whatsapp ? (
              <a
                className="whatsapp-button"
                href={`https://wa.me/${STORE.whatsapp}?text=${encodeURIComponent(
                  `Olá! Tenho interesse neste produto da Filipe Importados: ${product.name} (${brl(product.price)})`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>
                Pedir no WhatsApp
              </a>
            ) : null}
          </div>
          {notice ? (
            <p className="warning" role="alert">
              {notice}
            </p>
          ) : null}
          {isLojinha ? (
            <p className="muted">
              Um lojista por pedido: este produto é da lojinha acima.
            </p>
          ) : null}
        </div>
      </div>

      {/* Barra de compra fixa no celular, acima da navegação inferior */}
      <div className="sticky-buy" aria-label="Comprar este produto">
        <div className="sticky-buy-price">
          <strong>{brl(product.price)}</strong>
          <span>Pix ou cartão até 12x</span>
        </div>
        {STORE.whatsapp ? (
          <a
            className="sticky-buy-whats"
            href={`https://wa.me/${STORE.whatsapp}?text=${encodeURIComponent(
              `Olá! Tenho interesse neste produto da Filipe Importados: ${product.name} (${brl(product.price)})`
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Pedir no WhatsApp"
          >
            WhatsApp
          </a>
        ) : null}
        <button
          type="button"
          className={added ? "sticky-buy-button added" : "sticky-buy-button"}
          disabled={
            product.stock <= 0 ||
            (product.sizes !== undefined &&
              product.sizes.length > 0 &&
              !selectedSize)
          }
          onClick={handleAdd}
        >
          {added
            ? "Adicionado ✓"
            : product.stock <= 0
              ? "Esgotado"
              : product.sizes !== undefined &&
                  product.sizes.length > 0 &&
                  !selectedSize
                ? "Escolha o tamanho"
                : "Comprar agora"}
        </button>
      </div>

      {related.length > 0 ? (
        <section className="related-section" aria-label="Você também pode gostar">
          <h2 className="section-title">Você também pode gostar</h2>
          <div className="grid">
            {related.map((p) => (
              <article key={p.id} className="card product-card">
                <Link href={`/produto/${p.id}`} aria-label={`Ver ${p.name}`} className="product-photo-link">
                  {p.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="product-photo" src={p.photoUrl} alt={`${p.name} — ${p.category} na Filipe Importados`} loading="lazy" />
                  ) : (
                    <div className="product-photo-placeholder">Filipe Importados</div>
                  )}
                </Link>
                <div className="card-body card-body-compact">
                  <h3 className="product-card-name">
                    <Link className="product-name-link" href={`/produto/${p.id}`}>{p.name}</Link>
                  </h3>
                  <p className="product-meta">
                    <span>{p.category}</span>
                    <span>{freightLabel(p)}</span>
                  </p>
                  <p className="price product-price">{brl(p.price)}</p>
                  <p className="product-seller">
                    <span className="product-seller-name">{sellerNameOf(p)}</span>
                    <span className="product-seller-check" aria-label="Lojista verificado" title="Lojista verificado">✓</span>
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {isLojinha ? null : (
      <section className="reviews">
        <h2>
          Avaliações {count > 0 ? `(${count})` : ""}
        </h2>
        {reviews.length === 0 ? (
          <p className="muted">
            Nenhuma avaliação ainda. Comprou este produto? Conte o que
            achou — sua opinião ajuda outros clientes.
          </p>
        ) : (
          <ul className="review-list">
            {reviews.map((r) => (
              <li key={r.id} className="review-item">
                <p className="review-head">
                  <strong>{r.name}</strong>{" "}
                  <Stars value={r.rating} size="0.9rem" />
                  {r.verified ? (
                    <span className="badge badge-verified">
                      Compra verificada ✓
                    </span>
                  ) : null}
                </p>
                <p className="review-comment">{r.comment}</p>
                <p className="muted review-date">
                  {new Date(r.createdAt).toLocaleDateString("pt-BR")}
                </p>
              </li>
            ))}
          </ul>
        )}

        <h3>Deixe sua avaliação</h3>
        <form className="form-grid review-form" onSubmit={handleSubmit}>
          <label>
            Seu nome
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={50}
              placeholder="Ex.: Maria"
            />
          </label>
          <label>
            WhatsApp da compra (opcional)
            <input
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              inputMode="tel"
              placeholder="Só p/ confirmar que você comprou"
            />
          </label>
          <label>
            Sua nota
            <span className="star-picker" role="radiogroup" aria-label="Nota">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={
                    n <= rating ? "star-picked" : "star-unpicked"
                  }
                  aria-label={`${n} ${n === 1 ? "estrela" : "estrelas"}`}
                  aria-checked={n === rating}
                  role="radio"
                  onClick={() => setRating(n)}
                >
                  ★
                </button>
              ))}
            </span>
          </label>
          <label>
            Seu comentário
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              required
              maxLength={500}
              rows={3}
              placeholder="O que você achou do produto?"
            />
          </label>
          <button type="submit" disabled={sending}>
            {sending ? "Enviando..." : "Enviar avaliação"}
          </button>
          {formMsg ? <p className="muted">{formMsg}</p> : null}
        </form>
      </section>
      )}
    </div>
  );
}
