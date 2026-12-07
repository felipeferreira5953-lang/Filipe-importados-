"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  addDoc,
  collection,
  doc,
  getDoc,
} from "firebase/firestore";
import { getDb, isFirebaseConfigured, STORE } from "@/lib/firebase";
import { useCart } from "@/lib/cart";
import { brl, generateOrderCode, normalizeWhatsapp } from "@/lib/format";
import {
  ALL_UFS,
  DEFAULT_FREIGHT,
  formatCep,
  freightForRegion,
  loadFreightTable,
  lookupCep,
  regionFromUF,
  type FreightTable,
} from "@/lib/freight";
import type { FreightRegion, Order, OrderItem } from "@/lib/types";

export default function CartPage() {
  const { items, total, setQty, remove, clear } = useCart();
  const router = useRouter();
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Frete por CEP (tabela do lojista, por região).
  const [freightTable, setFreightTable] =
    useState<FreightTable>(DEFAULT_FREIGHT);
  const [cep, setCep] = useState("");
  const [cepCity, setCepCity] = useState("");
  const [cepUf, setCepUf] = useState("");
  const [cepRegion, setCepRegion] = useState<FreightRegion | null>(null);
  const [freight, setFreight] = useState<number | null>(null);
  const [lookingUpCep, setLookingUpCep] = useState(false);
  const [cepError, setCepError] = useState("");
  const [manualUf, setManualUf] = useState("");

  useEffect(() => {
    const db = getDb();
    if (!db) return;
    loadFreightTable(db).then(setFreightTable);
  }, []);

  // Quando o CEP fica completo (8 dígitos), busca a cidade/UF no
  // ViaCEP e calcula o frete pela tabela do lojista.
  async function handleCepChange(value: string) {
    const formatted = formatCep(value);
    setCep(formatted);
    setCepError("");
    // Se o cliente apagar o CEP, limpa o frete calculado.
    if (formatted.replace(/\D/g, "").length < 8) {
      setCepCity("");
      setCepUf("");
      setCepRegion(null);
      setFreight(null);
      return;
    }
    setLookingUpCep(true);
    try {
      const found = await lookupCep(formatted);
      setCepCity(found.city);
      setCepUf(found.uf);
      setCepRegion(found.region);
      setFreight(freightForRegion(freightTable, found.region));
      setManualUf("");
    } catch (err) {
      setCepCity("");
      setCepUf("");
      setCepRegion(null);
      setFreight(null);
      setCepError(
        err instanceof Error
          ? err.message
          : "Não consegui consultar o CEP. Escolha o estado abaixo."
      );
    } finally {
      setLookingUpCep(false);
    }
  }

  // Fallback quando o ViaCEP falha: o cliente escolhe o estado
  // numa lista e o frete sai da tabela do lojista pela região.
  function handleManualUf(uf: string) {
    setManualUf(uf);
    if (!uf) {
      setCepRegion(null);
      setFreight(null);
      return;
    }
    const region = regionFromUF(uf);
    if (!region) {
      setCepRegion(null);
      setFreight(null);
      return;
    }
    setCepUf(uf);
    setCepCity("");
    setCepRegion(region);
    setFreight(freightForRegion(freightTable, region));
    setCepError("");
  }

  const grandTotal = total + (freight ?? 0);

  async function checkout(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (items.length === 0) return setError("Seu carrinho está vazio.");
    if (!name.trim() || !whatsapp.trim() || !address.trim()) {
      return setError("Preencha nome, WhatsApp e endereço de entrega.");
    }
    if (freight === null || !cepRegion) {
      return setError(
        "Digite seu CEP para calcular o frete (ou escolha o estado abaixo)."
      );
    }
    const db = getDb();
    if (!db) return setError("Firebase não configurado. Veja o README.");

    setSaving(true);
    try {
      const code = generateOrderCode();
      const orderItems: OrderItem[] = items.map((i) => ({
        productId: i.product.id,
        name: i.product.name,
        price: i.product.price,
        quantity: i.quantity,
      }));

      // O estoque NÃO baixa aqui: só VERIFICAMOS se ainda tem o
      // suficiente para o pedido. A baixa acontece só quando o
      // pagamento é confirmado (webhook/check do InfinitePay ou
      // "Confirmar pagamento" do lojista), uma única vez por pedido.
      for (const item of items) {
        const snap = await getDoc(doc(db, "products", item.product.id));
        const stock = (snap.data()?.stock as number) ?? 0;
        if (!snap.exists() || stock < item.quantity) {
          throw new Error(
            `Estoque insuficiente para ${item.product.name}.`
          );
        }
      }

      // Total do pedido = produtos + frete (o frete vai no Pix e no
      // InfinitePay, e o estoque continua baixando só na confirmação).
      const order: Omit<Order, "id"> = {
        code,
        customerName: name.trim(),
        whatsapp: normalizeWhatsapp(whatsapp),
        address: address.trim(),
        items: orderItems,
        total: grandTotal,
        status: "aguardando_pagamento",
        paidMarkedByCustomer: false,
        paymentProvider: "manual_pix",
        stockDecremented: false,
        cep: cep.replace(/\D/g, ""),
        uf: cepUf,
        freightRegion: cepRegion,
        freightCity: cepCity || undefined,
        freight,
        createdAt: Date.now(),
      };
      const ref = await addDoc(collection(db, "orders"), order);
      void ref;
      clear();

      // Pagamento automático via InfinitePay (Checkout Integrado):
      // tenta criar o link e leva o cliente para pagar com Pix (0%)
      // ou cartão em até 12x. Se o InfinitePay não estiver configurado
      // ou falhar, NÃO trava o checkout — cai no Pix manual da
      // página do pedido, como sempre funcionou.
      try {
        const res = await fetch("/api/infinitepay/create-link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          url?: string;
        };
        if (res.ok && data.url) {
          window.location.href = data.url;
          return;
        }
      } catch {
        // Cai no Pix manual abaixo.
      }
      router.push(`/pedido/${code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar o pedido.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-enter">
      <h1>Carrinho</h1>
      {items.length === 0 ? (
        <div className="notice">
          <p>Seu carrinho está vazio.</p>
          <Link href="/">Voltar para a loja</Link>
        </div>
      ) : (
        <>
          <table className="table">
            <thead>
              <tr>
                <th>Produto</th>
                <th>Qtd.</th>
                <th>Preço</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.product.id}>
                  <td>{i.product.name}</td>
                  <td>
                    <div
                      className="qty-stepper"
                      role="group"
                      aria-label={`Quantidade de ${i.product.name}`}
                    >
                      <button
                        type="button"
                        className="qty-btn"
                        aria-label={
                          i.quantity <= 1
                            ? `Remover ${i.product.name} do carrinho`
                            : "Diminuir quantidade"
                        }
                        title={
                          i.quantity <= 1
                            ? "Remover do carrinho"
                            : "Diminuir quantidade"
                        }
                        onClick={() =>
                          setQty(i.product.id, i.quantity - 1)
                        }
                      >
                        −
                      </button>
                      <span aria-live="polite">{i.quantity}</span>
                      <button
                        type="button"
                        className="qty-btn"
                        aria-label="Aumentar quantidade"
                        title={
                          i.quantity >= i.product.stock
                            ? `Estoque máximo: ${i.product.stock}`
                            : "Aumentar quantidade"
                        }
                        disabled={i.quantity >= i.product.stock}
                        onClick={() =>
                          setQty(i.product.id, i.quantity + 1)
                        }
                      >
                        +
                      </button>
                    </div>
                  </td>
                  <td>{brl(i.product.price * i.quantity)}</td>
                  <td>
                    <button
                      className="danger"
                      onClick={() => remove(i.product.id)}
                    >
                      Remover
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="price">Produtos: {brl(total)}</p>
          {freight !== null && cepRegion ? (
            <p>
              Frete para {cepCity ? `${cepCity} - ` : ""}
              {cepUf} ({cepRegion}): <strong>{brl(freight)}</strong>
            </p>
          ) : (
            <p className="muted">
              Digite seu CEP abaixo para calcular o frete.
            </p>
          )}
          <p className="price">
            Total: {brl(grandTotal)}
            {freight === null ? " + frete" : ""}
          </p>

          <h2>Finalizar compra — sem criar conta</h2>
          <p className="muted">
            Não pedimos CPF. Só nome, WhatsApp e endereço para entregar direto
            na sua casa. O frete é calculado pelo seu CEP e somado no total.
            O pagamento é via InfinitePay: Pix sem taxa ou cartão em até 12x,
            com confirmação automática. Se o InfinitePay não estiver
            configurado, o pedido cai no Pix manual na próxima tela.
          </p>
          <form className="form-grid" onSubmit={checkout}>
            <label>
              Seu nome
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            <label>
              WhatsApp (com DDD)
              <input
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="Ex.: 81999999999"
                required
              />
            </label>
            <label>
              Endereço de entrega
              <textarea
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                required
              />
            </label>
            <label>
              CEP (para calcular o frete)
              <input
                inputMode="numeric"
                value={cep}
                onChange={(e) => void handleCepChange(e.target.value)}
                placeholder="Ex.: 50000-000"
                required
              />
            </label>
            {lookingUpCep ? (
              <p className="muted">Buscando seu CEP...</p>
            ) : null}
            {cepError ? (
              <>
                <p style={{ color: "var(--danger)" }}>{cepError}</p>
                <label>
                  Ou escolha seu estado
                  <select
                    value={manualUf}
                    onChange={(e) => handleManualUf(e.target.value)}
                  >
                    <option value="">Escolha o estado</option>
                    {ALL_UFS.map((uf) => (
                      <option key={uf} value={uf}>
                        {uf}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : null}
            {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
            {!isFirebaseConfigured() ? (
              <p className="muted">
                Firebase não configurado — o pedido não pode ser salvo ainda.
              </p>
            ) : null}
            <button type="submit" disabled={saving || lookingUpCep}>
              {saving
                ? "Criando pedido..."
                : "Fechar pedido e pagar (Pix ou cartão)"}
            </button>
          </form>
          <p className="muted">
            Loja: {STORE.shopeeUrl ? "também estamos na Shopee." : ""}
          </p>
        </>
      )}
    </div>
  );
}
