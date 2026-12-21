"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { doc, getDoc } from "firebase/firestore";
import { getDb, isFirebaseConfigured } from "@/lib/firebase";
import { useCart } from "@/lib/cart";
import { brl } from "@/lib/format";
import type { Product, Review } from "@/lib/types";
import { averageOf, loadReviews, submitReview } from "@/lib/reviews";
import { Stars } from "@/lib/Stars";
import { fetchLojinhaProduct, sellerNameOf } from "@/lib/lojinhas";
import { toPublicProduct } from "@/lib/publicProduct";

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
  const [added, setAdded] = useState(false);
  const [selectedSize, setSelectedSize] = useState("");
  const goToCartTimer = useRef<number | null>(null);

  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [formMsg, setFormMsg] = useState("");

  useEffect(() => {
    return () => {
      if (goToCartTimer.current) window.clearTimeout(goToCartTimer.current);
    };
  }, []);

  const isLojinha = id.startsWith("lj:");

  useEffect(() => {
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
          {product.description ? (
            <p className="muted">{product.description}</p>
          ) : null}
          <p className="price product-price">{brl(product.price)}</p>
          <p className="muted">
            {product.stock > 0 ? `Estoque: ${product.stock}` : "Esgotado"}
          </p>
          <p className="muted">
            {product.freeShipping
              ? "Frete grátis neste produto."
              : product.freightToConfirm
                ? "Frete a combinar: o valor do frete é confirmado no seu WhatsApp após a compra (não é cobrado no checkout)."
                : "Frete calculado pelo seu CEP no carrinho, pela tabela da loja."}
          </p>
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
              : product.sizes !== undefined &&
                  product.sizes.length > 0 &&
                  !selectedSize
                ? "Escolha o tamanho"
                : "Adicionar ao carrinho"}
          </button>
          {notice ? (
            <p className="warning" role="alert">
              {notice}
            </p>
          ) : null}
          <p className="muted">
            Prazo de entrega: confirmamos no seu WhatsApp após a compra.
            {isLojinha
              ? " Um lojista por pedido: este produto é da lojinha acima."
              : ""}
          </p>
        </div>
      </div>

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
