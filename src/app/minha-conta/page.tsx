"use client";

// Minha conta (cliente logado): dados, endereço salvo e os pedidos
// dele (orders com customerUid == uid). Cada cliente só enxerga o
// próprio perfil e os próprios pedidos.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { collection, getDocs, query, where } from "firebase/firestore";
import { useAuth } from "@/lib/auth";
import { getDb } from "@/lib/firebase";
import { formatCep } from "@/lib/freight";
import { OrderCard } from "@/lib/OrderCard";
import type { Order } from "@/lib/types";

export default function MinhaContaPage() {
  const router = useRouter();
  const { user, profile, loading, saveProfile, signOutCustomer } = useAuth();
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [cep, setCep] = useState("");
  const [address, setAddress] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  // Sem sessão, volta para a tela de entrar.
  useEffect(() => {
    if (!loading && !user) router.replace("/entrar");
  }, [loading, user, router]);

  // Preenche o formulário com o perfil salvo.
  useEffect(() => {
    if (!profile) return;
    setName(profile.name ?? "");
    setWhatsapp(profile.whatsapp ?? "");
    setCep(profile.cep ? formatCep(profile.cep) : "");
    setAddress(profile.address ?? "");
  }, [profile]);

  // Pedidos DESTE cliente (vinculados pelo uid na compra logada).
  // Ordena no aparelho p/ não precisar de índice composto.
  useEffect(() => {
    if (!user) return;
    const db = getDb();
    if (!db) {
      setOrdersLoaded(true);
      return;
    }
    let cancelled = false;
    getDocs(
      query(collection(db, "orders"), where("customerUid", "==", user.uid))
    )
      .then((snap) => {
        if (cancelled) return;
        const list = snap.docs.map(
          (d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) })
        );
        list.sort((a, b) => b.createdAt - a.createdAt);
        setOrders(list);
      })
      .catch(() => {
        if (!cancelled) setOrders([]);
      })
      .finally(() => {
        if (!cancelled) setOrdersLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!name.trim()) return setError("Digite seu nome.");
    const cepDigits = cep.replace(/\D/g, "");
    if (cepDigits && cepDigits.length !== 8) {
      return setError("O CEP precisa ter 8 números. Confira e tente de novo.");
    }
    setSaving(true);
    try {
      await saveProfile({
        name: name.trim(),
        whatsapp: whatsapp.replace(/\D/g, ""),
        cep: cepDigits,
        address: address.trim(),
      });
      setNotice(
        "Dados salvos. Na próxima compra, nome, WhatsApp e endereço já vêm preenchidos."
      );
    } catch {
      setError("Não consegui salvar agora. Tente de novo em instantes.");
    } finally {
      setSaving(false);
    }
  }

  if (loading || !user) {
    return (
      <div className="page-enter">
        <h1>Minha conta</h1>
        <p className="muted">Carregando sua conta...</p>
      </div>
    );
  }

  const firstName = (profile?.name || user.displayName || "")
    .trim()
    .split(/\s+/)[0];

  return (
    <div className="page-enter">
      <h1>Minha conta</h1>
      <p className="muted">
        {firstName ? `Olá, ${firstName}! ` : ""}
        Você está logado{user.email ? ` com ${user.email}` : ""}. Seus dados
        e pedidos ficam só na sua conta — ninguém mais vê.
      </p>

      <section className="account-card">
        <h2>Meus dados e endereço</h2>
        <p className="muted">
          Salve aqui para a próxima compra vir preenchida. Você pode mudar
          quando quiser, inclusive na hora de fechar o pedido.
        </p>
        <form className="form-grid" onSubmit={save}>
          <label>
            Seu nome
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              required
            />
          </label>
          <label>
            WhatsApp (com DDD)
            <input
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              autoComplete="tel"
              placeholder="Ex.: 81999999999"
            />
          </label>
          <label>
            CEP
            <input
              inputMode="numeric"
              value={cep}
              onChange={(e) => setCep(formatCep(e.target.value))}
              autoComplete="postal-code"
              placeholder="Ex.: 50000-000"
            />
          </label>
          <label>
            Endereço de entrega
            <textarea
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              autoComplete="street-address"
              placeholder="Rua, número, bairro, cidade - UF"
            />
          </label>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p className="form-success" role="status">
              {notice}
            </p>
          ) : null}
          <button type="submit" disabled={saving}>
            {saving ? "Salvando..." : "Salvar meus dados"}
          </button>
        </form>
      </section>

      <section>
        <h2>Meus pedidos</h2>
        {!ordersLoaded ? (
          <p className="muted">Buscando seus pedidos...</p>
        ) : orders.length === 0 ? (
          <div className="notice">
            <p>
              Nenhum pedido nesta conta ainda. Pedidos feitos sem conta
              continuam em{" "}
              <Link href="/meus-pedidos">Meus pedidos</Link>, com WhatsApp +
              código do pedido.
            </p>
            <Link href="/">Ver produtos da loja</Link>
          </div>
        ) : (
          orders.map((o) => <OrderCard key={o.id} order={o} />)
        )}
      </section>

      <p style={{ marginTop: 24 }}>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            void signOutCustomer().then(() => router.replace("/"));
          }}
        >
          Sair da minha conta
        </button>
      </p>
    </div>
  );
}
