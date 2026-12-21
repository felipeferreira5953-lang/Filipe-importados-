"use client";

import { useEffect, useState } from "react";
import { uploadPhoto } from "@/lib/uploadPhoto";
import { brl, whatsappLink } from "@/lib/format";
import {
  DEFAULT_FREIGHT_BY_SIZE,
  FREIGHT_REGIONS,
  classifySize,
  formatCep,
  type FreightBySize,
} from "@/lib/freight";

// Admin antigo: NENHUMA leitura/escrita direta no Firestore pelo
// navegador. Tudo passa pelas rotas /api/admin/* (servidor, cookie
// assinado, Admin SDK quando a service account está no ambiente;
// fallback SDK cliente no servidor enquanto ela não está). É o
// que permite fechar as regras do Firestore sem aposentar esta
// tela de uma vez.
import {
  ORDER_STATUS_LABELS,
  PRODUCT_SIZE_LABELS,
  type FreightRegion,
  type Order,
  type OrderStatus,
  type Product,
  type ProductSize,
  type Review,
} from "@/lib/types";
import { Stars } from "@/lib/Stars";

const STATUSES = Object.keys(ORDER_STATUS_LABELS) as OrderStatus[];

// O link do fornecedor pode ser da Shopee, do WhatsApp ou de outro
// site do fornecedor (ex.: o catálogo lasthub dos sapatos). O botão
// mostra o nome certo de cada um: WhatsApp abre a conversa, Shopee
// abre o anúncio, qualquer outro abre a página do fornecedor.
function supplierButtonLabel(url: string): string {
  if (isWhatsAppUrl(url)) return "💬 Falar no WhatsApp";
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (
      host === "shopee.com.br" ||
      host.endsWith(".shopee.com.br") ||
      host === "shp.ee" ||
      host.endsWith(".shp.ee")
    ) {
      return "🛒 Comprar na Shopee";
    }
  } catch {
    // URL inválida: cai no rótulo genérico abaixo.
  }
  return "🛒 Ver no fornecedor";
}
function isWhatsAppUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === "wa.me" ||
      host.endsWith(".wa.me") ||
      host === "api.whatsapp.com" ||
      host.endsWith(".api.whatsapp.com") ||
      host === "web.whatsapp.com" ||
      host.endsWith(".web.whatsapp.com")
    );
  } catch {
    return url.trim().toLowerCase().startsWith("whatsapp://");
  }
}

// Selo colorido do status do pedido (só apresentação — o texto do
// selo continua sendo o mesmo de ORDER_STATUS_LABELS).
function statusBadgeClass(status: OrderStatus): string {
  switch (status) {
    case "aguardando_pagamento":
      return "admin-status-waiting";
    case "pagamento_confirmado":
      return "admin-status-paid";
    case "em_preparacao":
      return "admin-status-preparing";
    case "enviado":
      return "admin-status-shipped";
    case "entregue":
      return "admin-status-delivered";
    case "cancelado":
      return "admin-status-cancelled";
  }
}

export default function AdminPage() {
  const [authed, setAuthed] = useState(false);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [tab, setTab] = useState<
    "products" | "orders" | "freight" | "reviews"
  >("products");

  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(
    null
  );
  // "admin" = servidor no Admin SDK; "client-fallback" = sem
  // service account ainda (regras abertas). Conferência da virada.
  const [serverMode, setServerMode] = useState<string>("");
  // Tabela de frete do lojista, por tamanho e região (editável na
  // aba "Frete").
  const [freightForm, setFreightForm] = useState<
    Record<ProductSize, Record<FreightRegion, string>>
  >({
    P: {
      Nordeste: String(DEFAULT_FREIGHT_BY_SIZE.P.Nordeste),
      Sudeste: String(DEFAULT_FREIGHT_BY_SIZE.P.Sudeste),
      Sul: String(DEFAULT_FREIGHT_BY_SIZE.P.Sul),
      "Centro-Oeste": String(DEFAULT_FREIGHT_BY_SIZE.P["Centro-Oeste"]),
      Norte: String(DEFAULT_FREIGHT_BY_SIZE.P.Norte),
    },
    M: {
      Nordeste: String(DEFAULT_FREIGHT_BY_SIZE.M.Nordeste),
      Sudeste: String(DEFAULT_FREIGHT_BY_SIZE.M.Sudeste),
      Sul: String(DEFAULT_FREIGHT_BY_SIZE.M.Sul),
      "Centro-Oeste": String(DEFAULT_FREIGHT_BY_SIZE.M["Centro-Oeste"]),
      Norte: String(DEFAULT_FREIGHT_BY_SIZE.M.Norte),
    },
    G: {
      Nordeste: String(DEFAULT_FREIGHT_BY_SIZE.G.Nordeste),
      Sudeste: String(DEFAULT_FREIGHT_BY_SIZE.G.Sudeste),
      Sul: String(DEFAULT_FREIGHT_BY_SIZE.G.Sul),
      "Centro-Oeste": String(DEFAULT_FREIGHT_BY_SIZE.G["Centro-Oeste"]),
      Norte: String(DEFAULT_FREIGHT_BY_SIZE.G.Norte),
    },
  });
  const [freightSaved, setFreightSaved] = useState("");
  const [savingFreight, setSavingFreight] = useState(false);
  // CEP de origem (de onde o pacote sai) — necessário para cotar o
  // frete real dos Correios via Melhor Envio. Sem ele, o frete cai
  // na tabela por região.
  const [originCep, setOriginCep] = useState("");
  const [form, setForm] = useState({
    id: "",
    name: "",
    price: "",
    category: "",
    subcategory: "",
    origin: "",
    stock: "",
    photoUrl: "",
    description: "",
    // Link do anúncio do fornecedor (Shopee) — só o lojista vê.
    supplierUrl: "",
    // WhatsApp do fornecedor (só números, com DDI) — só o lojista vê.
    supplierWhatsapp: "",
    freeShipping: false,
    freightToConfirm: false,
    // Tamanhos/opções, separados por vírgula (ex.: 34, 35, 36).
    sizes: "",
    // Tamanho para o frete por tamanho (P/M/G).
    size: "P" as ProductSize,
    // Peso e dimensões (só para produtos de marketplace, que pagam
    // frete — servem para cotar o frete real dos Correios).
    weightKg: "",
    lengthCm: "",
    widthCm: "",
    heightCm: "",
  });

  // Muda um campo de peso/medida e já identifica o tamanho do
  // produto sozinho (pequeno/médio/grande) para o frete. O tamanho
  // continua editável no campo "Tamanho" se o lojista quiser mudar.
  function setMeasure(
    field: "weightKg" | "lengthCm" | "widthCm" | "heightCm",
    value: string
  ) {
    const next = { ...form, [field]: value };
    const num = (v: string): number | null => {
      const n = Number(v.replace(",", "."));
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    setForm({
      ...next,
      size: classifySize({
        weightKg: num(next.weightKg),
        lengthCm: num(next.lengthCm),
        widthCm: num(next.widthCm),
        heightCm: num(next.heightCm),
      }),
    });
  }
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);
  const [confirmingPaymentId, setConfirmingPaymentId] = useState<string | null>(null);
  // Rastreio do pedido (dropshipping): o que o lojista digitou no
  // campo de cada pedido, antes de salvar.
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});
  const [savingTrackingId, setSavingTrackingId] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Permite escolher a mesma foto de novo depois.
    e.target.value = "";
    if (!file) return;
    setUploadingPhoto(true);
    setPhotoError("");
    setError("");
    try {
      const url = await uploadPhoto(file);
      setForm((f) => ({ ...f, photoUrl: url }));
      setSaved("Foto enviada.");
    } catch (err) {
      setPhotoError(
        err instanceof Error
          ? err.message
          : "Não consegui enviar a foto. Tente de novo."
      );
    } finally {
      setUploadingPhoto(false);
    }
  }

  useEffect(() => {
    fetch("/api/admin/check")
      .then((r) => r.json())
      .then((d) => setAuthed(Boolean(d.ok)))
      .finally(() => setChecking(false));
  }, []);

  async function loadAll() {
    try {
      const res = await fetch("/api/admin/data", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        mode?: string;
        products?: Product[];
        orders?: Order[];
        reviews?: Review[];
        freight?: { bySize: FreightBySize; originCep: string };
      };
      if (!data.ok) {
        setError(data.error || "Não consegui carregar os dados do admin.");
        return;
      }
      setServerMode(data.mode || "");
      setProducts(data.products ?? []);
      setOrders(data.orders ?? []);
      setReviews(data.reviews ?? []);
      if (data.freight) {
        const next = {} as Record<
          ProductSize,
          Record<FreightRegion, string>
        >;
        for (const size of ["P", "M", "G"] as const) {
          next[size] = {} as Record<FreightRegion, string>;
          for (const region of FREIGHT_REGIONS) {
            next[size][region] = String(data.freight.bySize[size][region]);
          }
        }
        setFreightForm(next);
        setOriginCep(
          data.freight.originCep ? formatCep(data.freight.originCep) : ""
        );
      }
    } catch {
      setError("Não consegui carregar os dados do admin.");
    }
  }

  async function removeReview(reviewId: string) {
    if (!window.confirm("Excluir esta avaliação?")) return;
    setDeletingReviewId(reviewId);
    try {
      const res = await fetch("/api/admin/delete-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!data.ok) {
        setError(data.error || "Não foi possível excluir a avaliação.");
        return;
      }
      setReviews((list) => list.filter((r) => r.id !== reviewId));
      setSaved("Avaliação excluída.");
    } finally {
      setDeletingReviewId(null);
    }
  }

  useEffect(() => {
    if (authed) {
      loadAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed]);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setLoginError("");
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const data = await res.json();
    if (data.ok) setAuthed(true);
    else setLoginError(data.error || "Senha incorreta.");
  }

  async function saveProduct(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaved("");
    const price = Number(form.price.replace(",", "."));
    const stock = Number(form.stock);
    if (!form.name.trim() || !form.category.trim() || !price || stock < 0) {
      return setError("Preencha nome, categoria, preço e estoque.");
    }
    // Peso e dimensões são opcionais — só para produtos de
    // marketplace, para cotar o frete real dos Correios. Se o lojista
    // preencher, tem que ser um número maior que zero.
    const parseMeasure = (value: string, label: string) => {
      const text = value.trim();
      if (!text) return null;
      const num = Number(text.replace(",", "."));
      if (!Number.isFinite(num) || num <= 0) {
        throw new Error(`${label} tem que ser um número maior que zero.`);
      }
      return num;
    };
    let weightKg: number | null = null;
    let lengthCm: number | null = null;
    let widthCm: number | null = null;
    let heightCm: number | null = null;
    try {
      weightKg = parseMeasure(form.weightKg, "O peso");
      lengthCm = parseMeasure(form.lengthCm, "O comprimento");
      widthCm = parseMeasure(form.widthCm, "A largura");
      heightCm = parseMeasure(form.heightCm, "A altura");
    } catch (err) {
      return setError(
        err instanceof Error ? err.message : "Medida inválida."
      );
    }
    const data = {
      name: form.name.trim(),
      price,
      category: form.category.trim(),
      subcategory: form.subcategory.trim(),
      origin: form.origin.trim(),
      stock,
      photoUrl: form.photoUrl.trim(),
      description: form.description.trim(),
      // Link do fornecedor (Shopee ou WhatsApp) — só o lojista vê,
      // no admin, para comprar o produto certo quando chega o pedido.
      supplierUrl: form.supplierUrl.trim(),
      // WhatsApp do fornecedor (só números, com DDI) — só o lojista
      // vê; sem ele, o pedido não ganha o botão de enviar no WhatsApp.
      supplierWhatsapp: form.supplierWhatsapp,
      // Tamanho para o frete por tamanho: o frete do pedido é o do
      // MAIOR produto do carrinho.
      size: form.size,
      // Frete grátis (Paraguai): o cliente não paga frete por este
      // produto; se o carrinho todo for assim, o pedido sai sem frete.
      freeShipping: form.freeShipping,
      // Frete a combinar: o frete é combinado com o fornecedor na
      // compra e confirmado no WhatsApp depois; o cliente não paga
      // frete no checkout por este produto.
      freightToConfirm: form.freightToConfirm,
      // Tamanhos/opções (ex.: sapato 34, 35, 36): o cliente escolhe
      // um antes de adicionar ao carrinho. Vazio = sem escolha.
      sizes: form.sizes
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      // Peso/dimensões para a cotação real dos Correios (Melhor
      // Envio). null = não informado — o frete cai na tabela.
      weightKg,
      lengthCm,
      widthCm,
      heightCm,
    };
    try {
      const res = await fetch("/api/admin/product", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          product: { ...data, id: form.id || undefined },
        }),
      });
      const result = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!result.ok) {
        return setError(result.error || "Não consegui salvar o produto.");
      }
      setSaved(form.id ? "Produto atualizado." : "Produto cadastrado.");
    } catch {
      return setError("Não consegui salvar o produto. Tente de novo.");
    }
    setForm({
      id: "",
      name: "",
      price: "",
      category: "",
      subcategory: "",
      origin: "",
      stock: "",
      photoUrl: "",
      description: "",
      supplierUrl: "",
      supplierWhatsapp: "",
      freeShipping: false,
      freightToConfirm: false,
      sizes: "",
      size: "P",
      weightKg: "",
      lengthCm: "",
      widthCm: "",
      heightCm: "",
    });
    loadAll();
  }

  function editProduct(p: Product) {
    setForm({
      id: p.id,
      name: p.name,
      price: String(p.price),
      category: p.category,
      subcategory: p.subcategory || "",
      origin: p.origin || "",
      stock: String(p.stock),
      photoUrl: p.photoUrl || "",
      description: p.description || "",
      supplierUrl: p.supplierUrl || "",
      supplierWhatsapp: p.supplierWhatsapp || "",
      freeShipping: p.freeShipping ?? false,
      freightToConfirm: p.freightToConfirm ?? false,
      sizes: (p.sizes ?? []).join(", "),
      size: p.size ?? "P",
      weightKg: p.weightKg != null ? String(p.weightKg) : "",
      lengthCm: p.lengthCm != null ? String(p.lengthCm) : "",
      widthCm: p.widthCm != null ? String(p.widthCm) : "",
      heightCm: p.heightCm != null ? String(p.heightCm) : "",
    });
    window.scrollTo({ top: 0 });
  }

  async function removeProduct(id: string) {
    if (!confirm("Excluir este produto?")) return;
    const res = await fetch("/api/admin/product", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", id }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!data.ok) {
      setError(data.error || "Não consegui excluir o produto.");
      return;
    }
    loadAll();
  }

  async function setStatus(order: Order, status: OrderStatus) {
    // Confirmar o pagamento passa pela rota do servidor, que marca
    // o pedido como pago E baixa o estoque uma única vez. Qualquer
    // outra mudança de status vai pela rota /api/admin/order.
    if (
      status === "pagamento_confirmado" &&
      order.status !== "pagamento_confirmado"
    ) {
      await confirmPayment(order);
      return;
    }
    const res = await fetch("/api/admin/order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "status", orderId: order.id, status }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!data.ok) {
      setError(data.error || "Não consegui mudar o status do pedido.");
      return;
    }
    loadAll();
  }

  // Mensagem pronta p/ o fornecedor com os dados do pedido, p/ o
  // lojista só apertar enviar no WhatsApp, sem digitar nada.
  function supplierMessage(order: Order, items: Order["items"]): string {
    const lines = items.map(
      (i) =>
        `${i.quantity}x ${i.name}${i.size ? ` (tamanho ${i.size})` : ""} — ${brl(
          i.price * i.quantity
        )}`
    );
    return [
      `Olá! Pedido ${order.code} — Filipe Importados.`,
      ...lines,
      `Cliente: ${order.customerName}`,
      `Entrega: ${order.address}${order.cep ? ` — CEP ${order.cep}` : ""}`,
    ].join("\n");
  }

  // Agrupa os itens do pedido pelo WhatsApp do fornecedor de cada
  // produto (quando cadastrado no produto): cada fornecedor recebe
  // só os itens dele, com o endereço do cliente.
  function supplierGroups(order: Order): { phone: string; items: Order["items"] }[] {
    const groups = new Map<string, Order["items"]>();
    for (const item of order.items) {
      const phone =
        products.find((p) => p.id === item.productId)?.supplierWhatsapp || "";
      if (!phone) continue;
      const list = groups.get(phone) ?? [];
      list.push(item);
      groups.set(phone, list);
    }
    return [...groups.entries()].map(([phone, items]) => ({ phone, items }));
  }

  // Salva o código de rastreio do pedido. O cliente passa a ver o
  // código em "Meus pedidos" e na página do pedido.
  async function saveTracking(order: Order) {
    const code = (trackingDrafts[order.id] ?? order.trackingCode ?? "")
      .trim()
      .toUpperCase();
    setSavingTrackingId(order.id);
    try {
      const res = await fetch("/api/admin/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "tracking",
          orderId: order.id,
          trackingCode: code,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
      if (!data.ok) throw new Error("tracking");
      setOrders((prev) =>
        prev.map((x) =>
          x.id === order.id
            ? { ...x, trackingCode: code || undefined }
            : x
        )
      );
      setSaved("Rastreio salvo.");
    } catch {
      setError("Não foi possível salvar o rastreio. Tente novamente.");
    } finally {
      setSavingTrackingId(null);
    }
  }

  // Copia os dados do pedido prontos p/ colar no WhatsApp de
  // qualquer fornecedor (serve também quando o produto não tem o
  // WhatsApp do fornecedor cadastrado).
  async function copyOrder(order: Order) {
    try {
      await navigator.clipboard.writeText(supplierMessage(order, order.items));
      setCopiedOrderId(order.id);
      setTimeout(
        () => setCopiedOrderId((cur) => (cur === order.id ? null : cur)),
        3000
      );
    } catch {
      setError("Não foi possível copiar. Copie o texto do pedido manualmente.");
    }
  }

  // Confirmação do Pix manual: o servidor marca o pedido como pago
  // e baixa o estoque dos itens (uma única vez por pedido).
  async function confirmPayment(order: Order) {
    setError("");
    setSaved("");
    setConfirmingPaymentId(order.id);
    try {
      const res = await fetch("/api/admin/confirm-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(
          data.error || "Não consegui confirmar o pagamento. Tente de novo."
        );
        return;
      }
      setSaved("Pagamento confirmado — estoque baixado.");
    } catch {
      setError("Não consegui confirmar o pagamento. Tente de novo.");
    } finally {
      setConfirmingPaymentId(null);
      loadAll();
    }
  }

  // Salva a tabela de frete do lojista (por tamanho e região) e o
  // CEP de origem no Firestore.
  async function saveFreight(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setFreightSaved("");
    const bySize = {} as FreightBySize;
    for (const size of ["P", "M", "G"] as const) {
      bySize[size] = {} as Record<FreightRegion, number>;
      for (const region of FREIGHT_REGIONS) {
        const value = Number(freightForm[size][region].replace(",", "."));
        if (!Number.isFinite(value) || value < 0) {
          return setError(
            `Valor inválido para o frete ${PRODUCT_SIZE_LABELS[size]} — ${region}.`
          );
        }
        bySize[size][region] = value;
      }
    }
    const originDigits = originCep.replace(/\D/g, "");
    if (originDigits && originDigits.length !== 8) {
      return setError("O CEP de origem tem que ter 8 números.");
    }
    setSavingFreight(true);
    try {
      const res = await fetch("/api/admin/freight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bySize, originCep: originDigits }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!data.ok) {
        throw new Error(data.error || "frete");
      }
      setFreightSaved("Tabela de frete salva.");
    } catch {
      setError("Não consegui salvar a tabela de frete. Tente de novo.");
    } finally {
      setSavingFreight(false);
    }
  }

  async function removeOrder(id: string) {
    if (!confirm("Excluir este pedido?")) return;
    setDeletingOrderId(id);
    setError("");
    try {
      const res = await fetch("/api/admin/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", orderId: id }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
      if (!data.ok) throw new Error("delete-order");
      setOrders((list) => list.filter((o) => o.id !== id));
    } catch {
      setError("Não consegui excluir o pedido. Tente de novo.");
    } finally {
      setDeletingOrderId(null);
    }
  }

  if (checking) return <p>Carregando...</p>;

  if (!authed) {
    return (
      <div className="page-enter">
        <div className="admin-login">
          <h1>Área do lojista</h1>
          <p className="muted">
            Área escondida e separada da loja, só para o lojista cadastrar
            produtos e ver pedidos.
          </p>
          <form className="form-grid" onSubmit={login}>
            <label>
              Senha do lojista
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            {loginError ? (
              <p style={{ color: "var(--danger)" }}>{loginError}</p>
            ) : null}
            <button type="submit">Entrar</button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="page-enter">
      <header className="admin-header">
        <h1>Área do lojista</h1>
        <p className="muted">
          Tudo da sua loja em um só lugar: produtos, pedidos, frete e
          avaliações.
        </p>
        {serverMode ? (
          <p className="muted">
            {serverMode === "admin"
              ? "Servidor conectado com Admin SDK (service account ativa)."
              : "Servidor ainda sem service account (fallback) — não feche as regras do Firestore ainda."}
          </p>
        ) : null}
      </header>
      <div className="admin-stats">
        <div className="admin-stat">
          <span className="admin-stat-num">{products.length}</span>
          <span className="admin-stat-label">Produtos cadastrados</span>
        </div>
        <div className="admin-stat">
          <span className="admin-stat-num">
            {orders.filter((o) => o.status === "aguardando_pagamento").length}
          </span>
          <span className="admin-stat-label">Aguardando pagamento</span>
        </div>
        <div className="admin-stat">
          <span className="admin-stat-num">
            {
              orders.filter(
                (o) =>
                  o.status === "pagamento_confirmado" ||
                  o.status === "em_preparacao"
              ).length
            }
          </span>
          <span className="admin-stat-label">Para enviar</span>
        </div>
        <div className="admin-stat">
          <span className="admin-stat-num">{reviews.length}</span>
          <span className="admin-stat-label">Avaliações</span>
        </div>
      </div>
      <nav className="admin-tabs">
        <div className="tabs admin-tabs-list">
          <button
            className={tab === "products" ? "admin-tab-active" : "secondary"}
            onClick={() => setTab("products")}
          >
            Produtos
          </button>
          <button
            className={tab === "orders" ? "admin-tab-active" : "secondary"}
            onClick={() => setTab("orders")}
          >
            Pedidos{" "}
            <span className="admin-count">{orders.length}</span>
          </button>
          <button
            className={tab === "freight" ? "admin-tab-active" : "secondary"}
            onClick={() => setTab("freight")}
          >
            Frete
          </button>
          <button
            className={tab === "reviews" ? "admin-tab-active" : "secondary"}
            onClick={() => setTab("reviews")}
          >
            Avaliações{" "}
            <span className="admin-count">{reviews.length}</span>
          </button>
        </div>
        <button
          className="secondary admin-logout"
          onClick={async () => {
            await fetch("/api/admin/logout", { method: "POST" });
            setAuthed(false);
          }}
        >
          Sair
        </button>
      </nav>

      {tab === "products" && (
        <>
        <section className="admin-card">
          <h2 className="admin-section-title">
            {form.id ? "Editar produto" : "Cadastrar produto"}
          </h2>
          <form className="form-grid" onSubmit={saveProduct}>
            <div className="admin-form-group">
              <h3 className="admin-group-title">Informações do produto</h3>
              <div className="admin-form-grid">
            <label>
              Nome
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </label>
            <label>
              Preço (R$, sem frete — o frete é calculado pelo CEP)
              <input
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder="Ex.: 99.90"
                required
              />
            </label>
            <label>
              Categoria
              <input
                value={form.category}
                onChange={(e) =>
                  setForm({ ...form, category: e.target.value })
                }
                placeholder="Ex.: Eletrônicos"
                required
              />
            </label>
            <label>
              Subcategoria (opcional)
              <select
                value={form.subcategory}
                onChange={(e) =>
                  setForm({ ...form, subcategory: e.target.value })
                }
              >
                <option value="">Sem subcategoria</option>
                <option value="Feminino">Feminino</option>
                <option value="Masculino">Masculino</option>
                <option value="Unissex">Unissex</option>
              </select>
            </label>
            <label>
              Origem (opcional)
              <select
                value={form.origin}
                onChange={(e) =>
                  setForm({ ...form, origin: e.target.value })
                }
              >
                <option value="">Sem origem</option>
                <option value="Paraguai">Paraguai 🇵🇾</option>
              </select>
            </label>
            <label>
              Estoque
              <input
                type="number"
                min={0}
                value={form.stock}
                onChange={(e) => setForm({ ...form, stock: e.target.value })}
                required
              />
            </label>
            <label>
              Tamanhos / opções (opcional) — ex.: 34, 35, 36, 37, 38
              <input
                value={form.sizes}
                onChange={(e) => setForm({ ...form, sizes: e.target.value })}
                placeholder="Ex.: 34, 35, 36, 37, 38, 39, 40"
              />
            </label>
            </div>
            </div>
            <div className="admin-form-group">
              <h3 className="admin-group-title">Foto e descrição</h3>
              <div className="admin-form-grid">
            <label>
              Foto do produto (URL da imagem)
              <input
                value={form.photoUrl}
                onChange={(e) =>
                  setForm({ ...form, photoUrl: e.target.value })
                }
                placeholder="https://..."
              />
            </label>
            <label>
              Ou enviar foto do celular
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                disabled={uploadingPhoto}
              />
            </label>
            {uploadingPhoto ? <p className="muted">Enviando foto...</p> : null}
            {photoError ? (
              <p style={{ color: "var(--danger)" }}>{photoError}</p>
            ) : null}
            {form.photoUrl ? (
              <img
                src={form.photoUrl}
                alt="Prévia da foto do produto"
                style={{ maxWidth: 160, maxHeight: 160, borderRadius: 8 }}
              />
            ) : null}
            <label>
              Descrição
              <textarea
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
              />
            </label>
              </div>
            </div>
            <div className="admin-form-group">
              <h3 className="admin-group-title">Fornecedor</h3>
              <div className="admin-form-grid">
            <label>
              Link do fornecedor (Shopee ou WhatsApp) — só você vê
              <input
                value={form.supplierUrl}
                onChange={(e) =>
                  setForm({ ...form, supplierUrl: e.target.value })
                }
                placeholder="https://shopee.com.br/... ou https://wa.me/55..."
              />
            </label>
            <label>
              WhatsApp do fornecedor (opcional) — só você vê
              <input
                value={form.supplierWhatsapp}
                onChange={(e) =>
                  setForm({ ...form, supplierWhatsapp: e.target.value })
                }
                placeholder="Ex.: 5581999999999 (só números, com DDI 55)"
              />
            </label>
            <p className="muted admin-form-full" style={{ margin: 0 }}>
              Cole aqui o link do anúncio na Shopee ou o link do WhatsApp
              do fornecedor. Quando chegar um pedido, o botão abre direto
              o anúncio ou a conversa, sem você precisar pesquisar. Se
              preencher o WhatsApp do fornecedor acima, o pedido ganha um
              botão que já abre a conversa com a mensagem pronta.
            </p>
              </div>
            </div>
            <div className="admin-form-group">
              <h3 className="admin-group-title">Frete e medidas</h3>
              <div className="admin-form-grid">
            <label>
              Tamanho — para o frete por tamanho
              <select
                value={form.size}
                onChange={(e) =>
                  setForm({ ...form, size: e.target.value as ProductSize })
                }
              >
                {(["P", "M", "G"] as const).map((s) => (
                  <option key={s} value={s}>
                    {PRODUCT_SIZE_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <p className="muted admin-form-full" style={{ margin: 0 }}>
              O tamanho é detectado sozinho pelo peso e pelas medidas
              abaixo: pequeno até 0,5 kg e 25 cm; médio até 2 kg e 45 cm;
              grande acima disso. Pode mudar no campo acima se quiser. O
              frete do pedido é o do maior produto do carrinho.
            </p>
            <p className="muted admin-form-full" style={{ margin: 0 }}>
              Peso e tamanho — opcional, só para produtos de marketplace
              (que pagam frete). O tamanho é detectado sozinho por aqui e
              o peso e as medidas também servem para cotar o frete real
              dos Correios. Produtos do Paraguai (frete grátis) não
              precisam.
            </p>
            <label>
              Peso (kg) — para calcular o frete dos Correios
              <input
                inputMode="decimal"
                value={form.weightKg}
                onChange={(e) => setMeasure("weightKg", e.target.value)}
                placeholder="Ex.: 0.5"
              />
            </label>
            <label>
              Comprimento (cm)
              <input
                inputMode="decimal"
                value={form.lengthCm}
                onChange={(e) => setMeasure("lengthCm", e.target.value)}
                placeholder="Ex.: 20"
              />
            </label>
            <label>
              Largura (cm)
              <input
                inputMode="decimal"
                value={form.widthCm}
                onChange={(e) => setMeasure("widthCm", e.target.value)}
                placeholder="Ex.: 15"
              />
            </label>
            <label>
              Altura (cm)
              <input
                inputMode="decimal"
                value={form.heightCm}
                onChange={(e) => setMeasure("heightCm", e.target.value)}
                placeholder="Ex.: 10"
              />
            </label>
            <label
              className="admin-form-full"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontWeight: 600,
              }}
            >
              <input
                type="checkbox"
                checked={form.freeShipping}
                onChange={(e) =>
                  setForm({
                    ...form,
                    freeShipping: e.target.checked,
                    // Frete grátis e frete a combinar não combinam:
                    // marcar um desmarca o outro.
                    freightToConfirm: e.target.checked
                      ? false
                      : form.freightToConfirm,
                  })
                }
                style={{ width: "auto" }}
              />
              Frete grátis (fornecedor do Paraguai — sem custo de frete)
            </label>
            <label
              className="admin-form-full"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontWeight: 600,
              }}
            >
              <input
                type="checkbox"
                checked={form.freightToConfirm}
                onChange={(e) =>
                  setForm({
                    ...form,
                    freightToConfirm: e.target.checked,
                    freeShipping: e.target.checked
                      ? false
                      : form.freeShipping,
                  })
                }
                style={{ width: "auto" }}
              />
              Frete a combinar (o frete é combinado com o fornecedor na
              compra e confirmado no WhatsApp depois)
            </label>
              </div>
            </div>
            {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
            {saved ? <p style={{ color: "var(--success)" }}>{saved}</p> : null}
            <button type="submit" disabled={uploadingPhoto}>
              {uploadingPhoto
                ? "Enviando foto..."
                : form.id
                  ? "Salvar alterações"
                  : "Cadastrar produto"}
            </button>
          </form>

        </section>
        <section className="admin-card">
          <h2 className="admin-section-title">
            Produtos cadastrados ({products.length})
          </h2>
          {products.length === 0 ? (
            <p className="muted">
              Nenhum produto ainda — o catálogo começa vazio (0 produtos).
            </p>
          ) : null}
          <div className="admin-table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Foto</th>
                <th>Produto</th>
                <th className="admin-num">Preço</th>
                <th className="admin-num">Estoque</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={p.photoUrl}
                        alt=""
                        className="admin-thumb"
                      />
                    ) : null}
                  </td>
                  <td>
                    {p.name}
                    <br />
                    <span className="muted">
                      {p.category}
                      {p.subcategory ? ` · ${p.subcategory}` : ""} ·{" "}
                      {PRODUCT_SIZE_LABELS[p.size ?? "P"]}
                    </span>
                    {p.weightKg != null ||
                    p.lengthCm != null ||
                    p.widthCm != null ||
                    p.heightCm != null ? (
                      <>
                        <br />
                        <span className="muted">
                          {p.weightKg != null
                            ? `${String(p.weightKg).replace(".", ",")} kg`
                            : ""}
                          {p.lengthCm != null &&
                          p.widthCm != null &&
                          p.heightCm != null
                            ? ` · ${p.lengthCm}×${p.widthCm}×${p.heightCm} cm`
                            : ""}
                        </span>
                      </>
                    ) : null}
                    {p.freeShipping ? (
                      <>
                        <br />
                        <span className="badge badge-free">Frete grátis</span>
                      </>
                    ) : null}
                    {p.freightToConfirm ? (
                      <>
                        <br />
                        <span className="badge">Frete a combinar</span>
                      </>
                    ) : null}
                    {p.sizes && p.sizes.length > 0 ? (
                      <>
                        <br />
                        <span className="muted">
                          Tamanhos: {p.sizes.join(", ")}
                        </span>
                      </>
                    ) : null}
                    {p.supplierUrl ? (
                      <>
                        <br />
                        <a
                          href={p.supplierUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {supplierButtonLabel(p.supplierUrl)}
                        </a>
                      </>
                    ) : null}
                  </td>
                  <td className="admin-num">{brl(p.price)}</td>
                  <td className="admin-num">
                    {p.stock}
                    {p.stock === 0 ? (
                      <>
                        <br />
                        <span className="badge admin-status-cancelled">
                          Esgotado
                        </span>
                      </>
                    ) : null}
                  </td>
                  <td className="admin-actions">
                    <button
                      className="secondary"
                      onClick={() => editProduct(p)}
                    >
                      Editar
                    </button>{" "}
                    <button
                      className="danger"
                      onClick={() => removeProduct(p.id)}
                    >
                      Excluir
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
        </>
      )}

      {tab === "freight" && (
        <section className="admin-card">
          <h2 className="admin-section-title">Frete por tamanho e região</h2>
          <p className="muted">
            Quando o cliente digita o CEP no checkout, a loja descobre a
            região dele e soma o frete desta tabela ao pedido — o valor do
            MAIOR produto do carrinho (pequeno, médio ou grande). É o SEU
            frete — não é o frete da Shopee nem de outra plataforma. Os
            valores iniciais vieram do frete real da Shopee, com margem
            para não levar prejuízo no envio.
          </p>
          <p className="muted">
            Para cotar o frete REAL dos Correios (PAC e SEDEX, via Melhor
            Envio), preencha também o CEP de origem abaixo e o peso e as
            dimensões de cada produto de marketplace. Sem isso, o frete
            continua sendo o da tabela. O token do Melhor Envio é
            configurado na Vercel (ver o README) — sem ele, nada muda.
          </p>
          <form className="form-grid" onSubmit={saveFreight}>
            <div className="admin-form-group">
              <h3 className="admin-group-title">CEP de origem</h3>
            <label>
              CEP de origem (de onde o pacote sai)
              <input
                inputMode="numeric"
                value={originCep}
                onChange={(e) => setOriginCep(formatCep(e.target.value))}
                placeholder="Ex.: 50000-000"
              />
            </label>
            </div>
            {(["P", "M", "G"] as const).map((size) => (
              <div key={size} className="admin-form-group">
                <h3 className="admin-group-title">
                  {PRODUCT_SIZE_LABELS[size]}
                </h3>
                <div className="admin-form-grid">
                {FREIGHT_REGIONS.map((region) => (
                  <label key={region}>
                    {region} (R$)
                    <input
                      value={freightForm[size][region]}
                      onChange={(e) =>
                        setFreightForm((f) => ({
                          ...f,
                          [size]: {
                            ...f[size],
                            [region]: e.target.value,
                          },
                        }))
                      }
                      placeholder="Ex.: 20"
                      required
                    />
                  </label>
                ))}
                </div>
              </div>
            ))}
            {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
            {freightSaved ? (
              <p style={{ color: "var(--success)" }}>{freightSaved}</p>
            ) : null}
            <button type="submit" disabled={savingFreight}>
              {savingFreight ? "Salvando..." : "Salvar tabela de frete"}
            </button>
          </form>
        </section>
      )}

      {tab === "orders" && (
        <>
          <h2 className="admin-section-title">Pedidos</h2>
          {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
          {saved ? <p style={{ color: "var(--success)" }}>{saved}</p> : null}
          {orders.length === 0 ? (
            <p className="muted">Nenhum pedido ainda.</p>
          ) : null}
          {orders.map((o) => (
            <article key={o.id} className="card admin-order-card">
              <div className="card-body">
                <div className="admin-order-head">
                  <h3>{o.code}</h3>
                  <span className={`badge ${statusBadgeClass(o.status)}`}>
                    {ORDER_STATUS_LABELS[o.status]}
                  </span>
                  <span className="price admin-order-total">
                    {brl(o.total)}
                  </span>
                </div>
                <div className="admin-order-section">
                  <h4 className="admin-order-section-title">
                    Cliente e entrega
                  </h4>
                <p>
                  {o.customerName} — WhatsApp: {o.whatsapp}
                  <br />
                  Entrega: {o.address}
                  {typeof o.freight === "number" ? (
                    <>
                      <br />
                      {o.freight === 0 ? (
                        o.freightToConfirm ? (
                          <>Frete a combinar (confirmar no WhatsApp)</>
                        ) : (
                          <>Frete grátis</>
                        )
                      ) : (
                        <>
                          Frete
                          {o.freightService
                            ? ` — ${o.freightService}`
                            : ""}
                          : {brl(o.freight)}
                          {o.freightRegion ? ` (${o.freightRegion})` : ""}
                          {o.freightCity ? ` — ${o.freightCity}` : ""}
                          {o.uf ? `/${o.uf}` : ""}
                          {o.freightToConfirm
                            ? " + frete a combinar (confirmar no WhatsApp)"
                            : ""}
                        </>
                      )}
                      {o.cep ? ` — CEP ${o.cep}` : ""}
                    </>
                  ) : null}
                </p>
                </div>
                <div className="admin-order-section">
                  <h4 className="admin-order-section-title">
                    Itens do pedido
                  </h4>
                <ul>
                  {o.items.map((i, idx) => {
                    const supplierUrl =
                      products.find((p) => p.id === i.productId)
                        ?.supplierUrl || "";
                    return (
                      <li key={idx}>
                        {i.quantity}x {i.name}
                        {i.size ? ` (tamanho ${i.size})` : ""} —{" "}
                        {brl(i.price * i.quantity)}
                        {supplierUrl ? (
                          <>
                            {" — "}
                            <a
                              href={supplierUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {supplierButtonLabel(supplierUrl)}
                            </a>
                          </>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                <p className="muted">
                  Cliente marcou “Já paguei”:{" "}
                  {o.paidMarkedByCustomer ? "sim" : "não"}
                  {o.receiptFileName
                    ? ` — comprovante: ${o.receiptFileName}`
                    : ""}
                </p>
                </div>
                <div className="admin-order-section">
                  <h4 className="admin-order-section-title">
                    Rastreio e envio ao fornecedor
                  </h4>
                <div style={{ display: "grid", gap: 8 }}>
                  <label>
                    Código de rastreio
                    <input
                      placeholder="Ex.: AB123456789BR"
                      value={trackingDrafts[o.id] ?? o.trackingCode ?? ""}
                      onChange={(e) =>
                        setTrackingDrafts((prev) => ({
                          ...prev,
                          [o.id]: e.target.value,
                        }))
                      }
                    />
                  </label>
                  <div className="tabs" style={{ margin: 0 }}>
                    <button
                      type="button"
                      onClick={() => saveTracking(o)}
                      disabled={savingTrackingId === o.id}
                    >
                      {savingTrackingId === o.id
                        ? "Salvando..."
                        : "Salvar rastreio"}
                    </button>
                    {o.status === "aguardando_pagamento" ? (
                      <span className="muted">
                        Confirme o pagamento antes de enviar ao fornecedor.
                      </span>
                    ) : (
                      <>
                        {supplierGroups(o).map(({ phone, items }) => (
                          <a
                            key={phone}
                            href={whatsappLink(
                              phone,
                              supplierMessage(o, items)
                            )}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <button type="button" className="secondary">
                              📲 Enviar ao fornecedor no WhatsApp
                            </button>
                          </a>
                        ))}
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => copyOrder(o)}
                        >
                          {copiedOrderId === o.id
                            ? "Copiado ✓"
                            : "Copiar dados do pedido"}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                </div>
                <div className="admin-order-section">
                  <h4 className="admin-order-section-title">Ações</h4>
                <div className="tabs">
                  <button
                    onClick={() => confirmPayment(o)}
                    disabled={confirmingPaymentId === o.id}
                  >
                    {confirmingPaymentId === o.id
                      ? "Confirmando..."
                      : "Confirmar pagamento"}
                  </button>
                  <select
                    value={o.status}
                    onChange={(e) =>
                      setStatus(o, e.target.value as OrderStatus)
                    }
                    style={{ width: "auto" }}
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {ORDER_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                  <a
                    href={whatsappLink(
                      o.whatsapp,
                      `Olá ${o.customerName}! Aqui é da Filipe Importados, sobre o pedido ${o.code}.`
                    )}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <button type="button" className="secondary">
                      Falar com o cliente no WhatsApp
                    </button>
                  </a>
                </div>
                <div style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => removeOrder(o.id)}
                    disabled={deletingOrderId === o.id}
                  >
                    {deletingOrderId === o.id
                      ? "Excluindo..."
                      : "Excluir pedido"}
                  </button>
                </div>
                </div>
              </div>
            </article>
          ))}
        </>
      )}

      {tab === "reviews" && (
        <section className="admin-card">
          <h2 className="admin-section-title">Avaliações dos clientes</h2>
          <p className="muted">
            Avaliações com o selo “Compra verificada” são de clientes cujo
            WhatsApp bate com um pedido pago deste produto. Você pode
            excluir avaliações ofensivas ou falsas aqui.
          </p>
          {reviews.length === 0 ? (
            <p className="muted">Nenhuma avaliação ainda.</p>
          ) : null}
          {reviews.map((r) => {
            const productName =
              products.find((p) => p.id === r.productId)?.name ||
              "Produto removido";
            return (
              <article
                key={r.id}
                className="card admin-review"
              >
                <div className="card-body">
                  <p className="review-head">
                    <strong>{productName}</strong> — {r.name}{" "}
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
                  <div>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => removeReview(r.id)}
                      disabled={deletingReviewId === r.id}
                    >
                      {deletingReviewId === r.id
                        ? "Excluindo..."
                        : "Excluir avaliação"}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
