"use client";

import { useEffect, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  updateDoc,
} from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import { uploadPhoto } from "@/lib/uploadPhoto";
import { brl, whatsappLink } from "@/lib/format";
import {
  ORDER_STATUS_LABELS,
  type Order,
  type OrderStatus,
  type Product,
} from "@/lib/types";

const STATUSES = Object.keys(ORDER_STATUS_LABELS) as OrderStatus[];

export default function AdminPage() {
  const [authed, setAuthed] = useState(false);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [tab, setTab] = useState<"products" | "orders">("products");

  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [form, setForm] = useState({
    id: "",
    name: "",
    price: "",
    category: "",
    stock: "",
    photoUrl: "",
    description: "",
  });
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);
  const [confirmingPaymentId, setConfirmingPaymentId] = useState<string | null>(null);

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
    const db = getDb();
    if (!db) return;
    const p = await getDocs(
      query(collection(db, "products"), orderBy("createdAt", "desc"))
    );
    setProducts(
      p.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, "id">) }))
    );
    const o = await getDocs(
      query(collection(db, "orders"), orderBy("createdAt", "desc"))
    );
    setOrders(
      o.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }))
    );
  }

  useEffect(() => {
    if (authed) loadAll();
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
    const db = getDb();
    if (!db) return setError("Firebase não configurado.");
    const price = Number(form.price.replace(",", "."));
    const stock = Number(form.stock);
    if (!form.name.trim() || !form.category.trim() || !price || stock < 0) {
      return setError("Preencha nome, categoria, preço e estoque.");
    }
    const data = {
      name: form.name.trim(),
      price,
      category: form.category.trim(),
      stock,
      photoUrl: form.photoUrl.trim(),
      description: form.description.trim(),
      createdAt: Date.now(),
    };
    if (form.id) {
      await updateDoc(doc(db, "products", form.id), data);
      setSaved("Produto atualizado.");
    } else {
      await addDoc(collection(db, "products"), data);
      setSaved("Produto cadastrado.");
    }
    setForm({
      id: "",
      name: "",
      price: "",
      category: "",
      stock: "",
      photoUrl: "",
      description: "",
    });
    loadAll();
  }

  function editProduct(p: Product) {
    setForm({
      id: p.id,
      name: p.name,
      price: String(p.price),
      category: p.category,
      stock: String(p.stock),
      photoUrl: p.photoUrl || "",
      description: p.description || "",
    });
    window.scrollTo({ top: 0 });
  }

  async function removeProduct(id: string) {
    if (!confirm("Excluir este produto?")) return;
    const db = getDb();
    if (!db) return;
    await deleteDoc(doc(db, "products", id));
    loadAll();
  }

  async function setStatus(order: Order, status: OrderStatus) {
    // Confirmar o pagamento passa pela rota do servidor, que marca
    // o pedido como pago E baixa o estoque uma única vez. Qualquer
    // outra mudança de status continua direta no Firestore.
    if (
      status === "pagamento_confirmado" &&
      order.status !== "pagamento_confirmado"
    ) {
      await confirmPayment(order);
      return;
    }
    const db = getDb();
    if (!db) return;
    await updateDoc(doc(db, "orders", order.id), { status });
    loadAll();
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

  async function removeOrder(id: string) {
    if (!confirm("Excluir este pedido?")) return;
    const db = getDb();
    if (!db) return;
    setDeletingOrderId(id);
    setError("");
    try {
      await deleteDoc(doc(db, "orders", id));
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
      <>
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
      </>
    );
  }

  return (
    <>
      <h1>Área do lojista</h1>
      <div className="tabs">
        <button
          className={tab === "products" ? undefined : "secondary"}
          onClick={() => setTab("products")}
        >
          Produtos
        </button>
        <button
          className={tab === "orders" ? undefined : "secondary"}
          onClick={() => setTab("orders")}
        >
          Pedidos ({orders.length})
        </button>
        <button
          className="secondary"
          onClick={async () => {
            await fetch("/api/admin/logout", { method: "POST" });
            setAuthed(false);
          }}
        >
          Sair
        </button>
      </div>

      {tab === "products" && (
        <>
          <h2>{form.id ? "Editar produto" : "Cadastrar produto"}</h2>
          <form className="form-grid" onSubmit={saveProduct}>
            <label>
              Nome
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </label>
            <label>
              Preço (R$, frete incluso)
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

          <h2>Produtos cadastrados ({products.length})</h2>
          {products.length === 0 ? (
            <p className="muted">
              Nenhum produto ainda — o catálogo começa vazio (0 produtos).
            </p>
          ) : null}
          <table className="table">
            <thead>
              <tr>
                <th>Produto</th>
                <th>Preço</th>
                <th>Estoque</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.name}
                    <br />
                    <span className="muted">{p.category}</span>
                  </td>
                  <td>{brl(p.price)}</td>
                  <td>{p.stock}</td>
                  <td>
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
        </>
      )}

      {tab === "orders" && (
        <>
          <h2>Pedidos</h2>
          {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
          {saved ? <p style={{ color: "var(--success)" }}>{saved}</p> : null}
          {orders.length === 0 ? (
            <p className="muted">Nenhum pedido ainda.</p>
          ) : null}
          {orders.map((o) => (
            <article key={o.id} className="card" style={{ marginBottom: 16 }}>
              <div className="card-body">
                <h3>
                  {o.code} — {ORDER_STATUS_LABELS[o.status]} —{" "}
                  <span className="price">{brl(o.total)}</span>
                </h3>
                <p>
                  {o.customerName} — WhatsApp: {o.whatsapp}
                  <br />
                  Entrega: {o.address}
                </p>
                <ul>
                  {o.items.map((i, idx) => (
                    <li key={idx}>
                      {i.quantity}x {i.name} — {brl(i.price * i.quantity)}
                    </li>
                  ))}
                </ul>
                <p className="muted">
                  Cliente marcou “Já paguei”:{" "}
                  {o.paidMarkedByCustomer ? "sim" : "não"}
                  {o.receiptFileName
                    ? ` — comprovante: ${o.receiptFileName}`
                    : ""}
                </p>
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
            </article>
          ))}
        </>
      )}
    </>
  );
}
