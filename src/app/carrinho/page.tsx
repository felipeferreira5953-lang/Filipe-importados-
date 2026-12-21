"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  addDoc,
  collection,
  doc,
  getDoc,
} from "firebase/firestore";
import { getDb, isFirebaseConfigured, STORE } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { useCart } from "@/lib/cart";
import { brl, generateOrderCode, normalizeWhatsapp } from "@/lib/format";
import { installmentOptions } from "@/lib/installments";
import {
  ALL_UFS,
  DEFAULT_FREIGHT_BY_SIZE,
  formatCep,
  freightForSizeRegion,
  largestSize,
  loadFreightSettings,
  lookupCep,
  regionFromUF,
  type FreightBySize,
} from "@/lib/freight";
import type {
  FreightQuoteOption,
  FreightRegion,
  Order,
  OrderItem,
} from "@/lib/types";
import {
  isLojinhaProduct,
  lojinhaWhatsappStorageKey,
  sellerKeyOf,
  sellerNameOf,
  workerProductId,
} from "@/lib/lojinhas";

export default function CartPage() {
  const { items, total, setQty, remove, clear, notice } = useCart();
  // Um lojista por pedido (o add já bloqueia misturar; aqui é a
  // conferência final, inclusive p/ carrinho antigo salvo).
  const sellerKeys = new Set(items.map((i) => sellerKeyOf(i.product)));
  const mixedSellers = sellerKeys.size > 1;
  const isLojinhaCart =
    items.length > 0 && items.every((i) => isLojinhaProduct(i.product));
  const cartSellerName =
    items.length > 0 ? sellerNameOf(items[0].product) : "";
  // Idempotência do checkout de lojinha: o mesmo requestId é reusado
  // se o cliente tentar de novo com o mesmo carrinho/WhatsApp, p/ o
  // Worker não duplicar o pedido.
  const lojinhaRequestRef = useRef<{ signature: string; id: string } | null>(
    null
  );
  // Conta OPCIONAL: logado, pré-preenche os dados salvos e o pedido
  // guarda o uid. Sem conta, o checkout é exatamente o de sempre.
  const { user, profile, saveProfile } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Frete por CEP (tabela do lojista, por tamanho e região).
  const [freightBySize, setFreightBySize] =
    useState<FreightBySize>(DEFAULT_FREIGHT_BY_SIZE);
  const [cep, setCep] = useState("");
  const [cepCity, setCepCity] = useState("");
  const [cepUf, setCepUf] = useState("");
  const [cepRegion, setCepRegion] = useState<FreightRegion | null>(null);
  const [freight, setFreight] = useState<number | null>(null);
  const [lookingUpCep, setLookingUpCep] = useState(false);
  const [cepError, setCepError] = useState("");
  const [manualUf, setManualUf] = useState("");

  // Frete grátis: se TODOS os produtos do carrinho forem de fornecedor
  // do Paraguai com frete grátis, o pedido não cobra frete e o CEP não
  // é preciso para calcular o frete (continua sendo pedido no endereço).
  const allFreeShipping =
    items.length > 0 && items.every((i) => i.product.freeShipping);
  const someFreeShipping =
    !allFreeShipping && items.some((i) => i.product.freeShipping);
  // Frete a combinar: algum produto tem o frete combinado com o
  // fornecedor na hora da compra — o cliente não paga frete no
  // checkout por ele; o valor é confirmado no WhatsApp depois.
  const anyFreightToConfirm = items.some(
    (i) => i.product.freightToConfirm
  );
  // Sem frete a cobrar no checkout: todos os itens são frete grátis
  // ou frete a combinar. Nesse caso o CEP não é preciso p/ o frete.
  const noFreightToCharge =
    items.length > 0 &&
    items.every(
      (i) => i.product.freeShipping || i.product.freightToConfirm
    );
  // Frete efetivo: 0 quando nada é cobrado no checkout; senão o cotado.
  const effectiveFreight = noFreightToCharge ? 0 : freight;

  const grandTotal = total + (effectiveFreight ?? 0);

  // Cotação de frete: "table" = tabela por região do lojista;
  // "melhorenvio" = frete real dos Correios (PAC/SEDEX), com opções
  // para o cliente escolher. Sem token do Melhor Envio, sem CEP de
  // origem ou sem peso/dimensões, a rota devolve a tabela.
  const [quoteSource, setQuoteSource] = useState<
    "table" | "melhorenvio" | null
  >(null);
  const [quoteOptions, setQuoteOptions] = useState<FreightQuoteOption[]>([]);
  const [selectedOptionId, setSelectedOptionId] = useState("");
  const [quoting, setQuoting] = useState(false);
  // Ignora respostas de cotações antigas (o cliente digitou outro
  // CEP ou mudou a quantidade enquanto a anterior carregava).
  const quoteReqId = useRef(0);

  useEffect(() => {
    const db = getDb();
    if (!db) return;
    loadFreightSettings(db).then((settings) =>
      setFreightBySize(settings.bySize)
    );
  }, []);

  // Cliente logado: pré-preenche nome, WhatsApp, endereço e CEP
  // salvos na conta (uma vez só, tudo editável). O CEP salvo já
  // dispara a consulta de frete, igual a digitar na mão.
  const prefilledRef = useRef(false);
  useEffect(() => {
    if (prefilledRef.current || !user || !profile) return;
    prefilledRef.current = true;
    if (profile.name) setName((v) => v || profile.name);
    if (profile.whatsapp) setWhatsapp((v) => v || profile.whatsapp || "");
    if (profile.address) setAddress((v) => v || profile.address || "");
    if (profile.cep && profile.cep.replace(/\D/g, "").length === 8) {
      void handleCepChange(profile.cep);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, profile]);

  // Pergunta o frete ao servidor: ele tenta o Melhor Envio (frete
  // real) e cai na tabela quando não dá para cotar. O CEP já foi
  // validado por quem chama (ViaCEP ou escolha manual do estado).
  const requestQuote = useCallback(
    async (
      region: FreightRegion,
      cepDigits: string
    ): Promise<void> => {
      if (items.length === 0) return;
      // Carrinho de lojinha: frete SÓ pela tabela da loja (por CEP/
      // região e tamanho), sem Melhor Envio — os produtos D1 não
      // estão no Firestore p/ a cotação real.
      if (items.every((i) => isLojinhaProduct(i.product))) {
        setQuoteOptions([]);
        setSelectedOptionId("");
        setQuoteSource("table");
        setFreight(
          freightForSizeRegion(
            freightBySize,
            largestSize(
              items
                .filter(
                  (i) => !i.product.freeShipping && !i.product.freightToConfirm
                )
                .map((i) => i.product)
            ),
            region
          )
        );
        return;
      }
      const myId = ++quoteReqId.current;
      setQuoting(true);
      try {
        const res = await fetch("/api/freight/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cep: cepDigits,
            region,
            items: items.map((i) => ({
              productId: i.product.id,
              quantity: i.quantity,
            })),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          source?: string;
          freight?: number | null;
          options?: FreightQuoteOption[];
        };
        if (quoteReqId.current !== myId) return;
        if (data.source === "melhorenvio" && data.options?.length) {
          const options = [...data.options].sort(
            (a, b) => a.price - b.price
          );
          setQuoteOptions(options);
          setSelectedOptionId(options[0].id);
          setFreight(options[0].price);
          setQuoteSource("melhorenvio");
        } else {
          setQuoteOptions([]);
          setSelectedOptionId("");
          setQuoteSource("table");
          setFreight(
            typeof data.freight === "number" ? data.freight : null
          );
        }
      } catch {
        if (quoteReqId.current !== myId) return;
        // Sem resposta do servidor: usa a tabela que já foi carregada
        // (frete do maior produto do carrinho que paga frete).
        setQuoteOptions([]);
        setSelectedOptionId("");
        setQuoteSource("table");
        setFreight(
          freightForSizeRegion(
            freightBySize,
            largestSize(
              items
                .filter(
                  (i) => !i.product.freeShipping && !i.product.freightToConfirm
                )
                .map((i) => i.product)
            ),
            region
          )
        );
      } finally {
        if (quoteReqId.current === myId) setQuoting(false);
      }
    },
    [freightBySize, items]
  );

  // Se a quantidade mudar depois do CEP, a cotação pode ficar
  // desatualizada: consulta o frete de novo com o CEP que já foi
  // digitado (o frete grátis dispensa a consulta).
  const itemsSignature = items
    .map((i) => `${i.product.id}:${i.quantity}`)
    .join(",");
  useEffect(() => {
    if (cepRegion && !noFreightToCharge) {
      void requestQuote(cepRegion, cep.replace(/\D/g, ""));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsSignature]);

  // Quando o CEP fica completo (8 dígitos), busca a cidade/UF no
  // ViaCEP e cota o frete (real, via Melhor Envio, ou tabela).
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
      setQuoteOptions([]);
      setSelectedOptionId("");
      setQuoteSource(null);
      return;
    }
    setLookingUpCep(true);
    try {
      const found = await lookupCep(formatted);
      setCepCity(found.city);
      setCepUf(found.uf);
      setCepRegion(found.region);
      setManualUf("");
      await requestQuote(found.region, formatted.replace(/\D/g, ""));
    } catch (err) {
      setCepCity("");
      setCepUf("");
      setCepRegion(null);
      setFreight(null);
      setQuoteOptions([]);
      setSelectedOptionId("");
      setQuoteSource(null);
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
  // numa lista e o frete sai da tabela do lojista pela região
  // (ou da cotação real, se o CEP digitado for válido).
  function handleManualUf(uf: string) {
    setManualUf(uf);
    if (!uf) {
      setCepRegion(null);
      setFreight(null);
      setQuoteOptions([]);
      setSelectedOptionId("");
      setQuoteSource(null);
      return;
    }
    const region = regionFromUF(uf);
    if (!region) {
      setCepRegion(null);
      setFreight(null);
      setQuoteOptions([]);
      setSelectedOptionId("");
      setQuoteSource(null);
      return;
    }
    setCepUf(uf);
    setCepCity("");
    setCepRegion(region);
    setCepError("");
    void requestQuote(region, cep.replace(/\D/g, ""));
  }

  async function checkout(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (items.length === 0) return setError("Seu carrinho está vazio.");
    if (!name.trim() || !whatsapp.trim() || !address.trim()) {
      return setError("Preencha nome, WhatsApp e endereço de entrega.");
    }
    // Sem frete a cobrar no checkout (tudo frete grátis ou frete a
    // combinar), o CEP não é preciso para o cálculo do frete (o CEP
    // continua sendo pedido no endereço); senão, o frete da tabela
    // precisa estar calculado para fechar o pedido.
    if (!noFreightToCharge && (freight === null || !cepRegion)) {
      return setError(
        "Digite seu CEP para calcular o frete (ou escolha o estado abaixo)."
      );
    }
    if (mixedSellers) {
      return setError(
        "Um lojista por pedido: seu carrinho mistura produtos de lojistas diferentes. Remova os itens de um deles p/ finalizar."
      );
    }

    // Checkout de lojinha parceira: o pedido é criado no Worker/D1
    // pela rota do servidor (preço recalculado lá) e o pagamento é
    // InfinitePay igual ao da loja, com Pix manual de fallback na
    // página /pedido-lojinha/<code>. Não usa o Firestore.
    if (isLojinhaCart) {
      if (!cepRegion) {
        return setError(
          "Digite seu CEP para calcular o frete (ou escolha o estado abaixo)."
        );
      }
      setSaving(true);
      try {
        const whatsappDigits = normalizeWhatsapp(whatsapp);
        const signature = `${whatsappDigits}|${items
          .map((i) => `${i.product.id}:${i.quantity}:${i.size ?? ""}`)
          .join(",")}`;
        if (lojinhaRequestRef.current?.signature !== signature) {
          lojinhaRequestRef.current = {
            signature,
            id:
              typeof crypto !== "undefined" && "randomUUID" in crypto
                ? crypto.randomUUID()
                : `lj-${Date.now()}-${Math.floor(Math.random() * 1e9)}`,
          };
        }
        const res = await fetch("/api/lojinha/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId: lojinhaRequestRef.current.id,
            customer: {
              name: name.trim(),
              whatsapp: whatsappDigits,
              address: address.trim(),
              cep: cep.replace(/\D/g, ""),
            },
            freightRegion: cepRegion,
            items: items.map((i) => ({
              productId: workerProductId(i.product.id),
              quantity: i.quantity,
              ...(i.size ? { size: i.size } : {}),
            })),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          code?: string;
          url?: string | null;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.code) {
          throw new Error(
            data.error ||
              "Não foi possível criar o pedido na lojinha. Tente de novo."
          );
        }
        try {
          sessionStorage.setItem(
            lojinhaWhatsappStorageKey(data.code),
            whatsappDigits
          );
        } catch {
          // Sem sessionStorage, a página do pedido pede o WhatsApp.
        }
        if (user) {
          void saveProfile({
            name: name.trim(),
            whatsapp: whatsappDigits,
            address: address.trim(),
            ...(cep.replace(/\D/g, "")
              ? { cep: cep.replace(/\D/g, "") }
              : {}),
          }).catch(() => {});
        }
        clear();
        if (data.url) {
          window.location.href = data.url;
          return;
        }
        router.push(`/pedido-lojinha/${encodeURIComponent(data.code)}`);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Erro ao criar o pedido."
        );
      } finally {
        setSaving(false);
      }
      return;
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
        ...(i.size ? { size: i.size } : {}),
      }));

      // O estoque NÃO baixa aqui: só VERIFICAMOS se ainda tem o
      // suficiente para o pedido. A baixa acontece só quando o
      // pagamento é confirmado (webhook/check do InfinitePay ou
      // "Confirmar pagamento" do lojista), uma única vez por pedido.
      // O estoque é um só por produto: soma as quantidades de todas
      // as linhas dele (todos os tamanhos) antes de comparar.
      const qtyByProduct = new Map<string, number>();
      for (const item of items) {
        qtyByProduct.set(
          item.product.id,
          (qtyByProduct.get(item.product.id) ?? 0) + item.quantity
        );
      }
      for (const [productId, qty] of qtyByProduct) {
        const snap = await getDoc(doc(db, "products", productId));
        const stock = (snap.data()?.stock as number) ?? 0;
        if (!snap.exists() || stock < qty) {
          const name =
            items.find((i) => i.product.id === productId)?.product.name ??
            "produto";
          throw new Error(`Estoque insuficiente para ${name}.`);
        }
      }

      // Total do pedido = produtos + frete (o frete vai no Pix e no
      // InfinitePay, e o estoque continua baixando só na confirmação).
      // Frete grátis ou a combinar: effectiveFreight é 0 e o pedido
      // guarda frete 0; quando há frete a combinar, o pedido guarda
      // a marcação p/ o lojista confirmar o frete no WhatsApp. Os
      // campos de CEP/região só vão quando o cliente digitou o CEP.
      // Quando o frete veio da cotação real, guarda também o serviço
      // escolhido (ex.: "Correios PAC").
      const cepDigits = cep.replace(/\D/g, "");
      const chosenOption =
        quoteSource === "melhorenvio"
          ? quoteOptions.find((o) => o.id === selectedOptionId)
          : undefined;
      const order: Omit<Order, "id"> = {
        code,
        // Compra logada: vincula o pedido à conta do cliente p/
        // aparecer em "Minha conta". Sem conta, sem estes campos.
        ...(user ? { customerUid: user.uid } : {}),
        ...(user?.email ? { customerEmail: user.email } : {}),
        customerName: name.trim(),
        whatsapp: normalizeWhatsapp(whatsapp),
        address: address.trim(),
        items: orderItems,
        total: grandTotal,
        status: "aguardando_pagamento",
        paidMarkedByCustomer: false,
        paymentProvider: "manual_pix",
        stockDecremented: false,
        freight: effectiveFreight ?? 0,
        createdAt: Date.now(),
        ...(anyFreightToConfirm ? { freightToConfirm: true } : {}),
        ...(chosenOption ? { freightService: chosenOption.name } : {}),
        ...(cepDigits ? { cep: cepDigits } : {}),
        ...(cepUf ? { uf: cepUf } : {}),
        ...(cepRegion ? { freightRegion: cepRegion } : {}),
        ...(cepCity ? { freightCity: cepCity } : {}),
      };
      const ref = await addDoc(collection(db, "orders"), order);
      void ref;
      // Logado: guarda nome/WhatsApp/endereço/CEP desta compra na
      // conta p/ a próxima vir preenchida. Se falhar, não trava o
      // pedido — o pagamento segue normalmente.
      if (user) {
        void saveProfile({
          name: name.trim(),
          whatsapp: normalizeWhatsapp(whatsapp),
          address: address.trim(),
          ...(cepDigits ? { cep: cepDigits } : {}),
        }).catch(() => {});
      }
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
      {notice ? (
        <p className="warning" role="alert">
          {notice}
        </p>
      ) : null}
      {items.length > 0 && !mixedSellers ? (
        <p className="muted">
          Pedido de <strong>{cartSellerName}</strong>
          {isLojinhaCart
            ? " (lojinha parceira) — um lojista por pedido."
            : " — um lojista por pedido."}
        </p>
      ) : null}
      {mixedSellers ? (
        <p className="warning" role="alert">
          Um lojista por pedido: este carrinho mistura produtos de
          lojistas diferentes. Remova os itens de um deles p/ finalizar
          — nada foi apagado.
        </p>
      ) : null}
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
                <tr key={`${i.product.id}-${i.size ?? ""}`}>
                  <td>
                    {i.product.name}{" "}
                    {i.size ? <>— Tamanho {i.size} </> : null}
                    {i.product.freeShipping ? (
                      <span className="badge badge-free">Frete grátis</span>
                    ) : null}{" "}
                    {i.product.freightToConfirm ? (
                      <span className="badge">Frete a combinar</span>
                    ) : null}{" "}
                    <span className="muted">
                      {sellerNameOf(i.product)} ✓
                    </span>
                  </td>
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
                          setQty(i.product.id, i.quantity - 1, i.size)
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
                          setQty(i.product.id, i.quantity + 1, i.size)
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
                      onClick={() => remove(i.product.id, i.size)}
                    >
                      Remover
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="price">Produtos: {brl(total)}</p>
          {noFreightToCharge ? (
            anyFreightToConfirm ? (
              <p>
                <strong>Frete a combinar</strong> — o valor do frete será
                confirmado no seu WhatsApp após a compra.
              </p>
            ) : (
              <p>
                <strong>Frete grátis</strong> — todos os produtos deste
                pedido têm frete grátis.
              </p>
            )
          ) : quoting ? (
            <p className="muted">Consultando o frete...</p>
          ) : quoteSource === "melhorenvio" && quoteOptions.length > 0 ? (
            <div>
              <p>
                <strong>Frete real dos Correios</strong> — escolha uma opção:
              </p>
              {quoteOptions.map((opt) => (
                <label
                  key={opt.id}
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "center",
                    margin: "6px 0",
                  }}
                >
                  <input
                    type="radio"
                    name="freight-option"
                    style={{ width: "auto" }}
                    checked={selectedOptionId === opt.id}
                    onChange={() => {
                      setSelectedOptionId(opt.id);
                      setFreight(opt.price);
                    }}
                  />
                  <span>
                    {opt.name} — <strong>{brl(opt.price)}</strong>
                    {opt.deliveryTime
                      ? ` · ${opt.deliveryTime} dias úteis`
                      : ""}
                  </span>
                </label>
              ))}
            </div>
          ) : freight !== null && cepRegion ? (
            <>
              <p>
                Frete para {cepCity ? `${cepCity} - ` : ""}
                {cepUf} ({cepRegion}): <strong>{brl(freight)}</strong>
              </p>
              <p className="muted">
                {isLojinhaCart
                  ? "Frete pela tabela da loja (por tamanho do produto e região do CEP)."
                  : "Frete pela tabela da loja (por tamanho do produto) — cadastre peso e dimensões do produto e o CEP de origem no admin para cotar o frete real dos Correios."}
              </p>
            </>
          ) : (
            <p className="muted">
              Digite seu CEP abaixo para calcular o frete.
            </p>
          )}
          {someFreeShipping ? (
            <p className="muted">
              O frete é cobrado pela tabela, porque nem todos os produtos
              deste pedido têm frete grátis.
            </p>
          ) : null}
          {anyFreightToConfirm && !noFreightToCharge ? (
            <p className="muted">
              Frete a combinar: o frete de um dos produtos será confirmado
              no seu WhatsApp após a compra.
            </p>
          ) : null}
          <p className="price">
            Total: {brl(grandTotal)}
            {!noFreightToCharge && freight === null ? " + frete" : ""}
          </p>

          {(() => {
            // Parcelamento no cartão via InfinitePay: a taxa é
            // repassada ao cliente, então cada parcela já inclui a
            // taxa. O Pix continua sem taxa. Valores simulados — o
            // valor exato é confirmado na página da InfinitePay.
            const opts = installmentOptions(grandTotal);
            // Só mostra quando o total já é o final (frete calculado
            // ou frete grátis): as parcelas são sobre o valor que o
            // cliente vai pagar de fato.
            if (opts.length === 0) return null;
            if (!noFreightToCharge && freight === null) return null;
            const max = opts[opts.length - 1];
            return (
              <div className="card" style={{ margin: "12px 0" }}>
                <div className="card-body">
                  <p style={{ marginTop: 0 }}>
                    <strong>Pix:</strong> {brl(grandTotal)} (sem taxa)
                  </p>
                  <p>
                    <strong>Cartão de crédito:</strong> em até {max.n}x de{" "}
                    {brl(max.per)}
                    {max.n > 1 ? " (com taxas)" : ""}
                  </p>
                  <details>
                    <summary>Ver todas as parcelas</summary>
                    <ul>
                      {opts.map((o) => (
                        <li key={o.n}>
                          {o.n}x de {brl(o.per)}
                          {o.n === 1
                            ? " à vista"
                            : ` — total ${brl(o.total)}`}
                        </li>
                      ))}
                    </ul>
                  </details>
                  <p className="muted" style={{ marginBottom: 0 }}>
                    Valores simulados com as taxas do InfinitePay
                    (recebimento em 1 dia útil). O valor exato é
                    confirmado na página da InfinitePay.
                  </p>
                </div>
              </div>
            );
          })()}

          <h2>
            {user
              ? "Finalizar compra"
              : "Finalizar compra — sem criar conta"}
          </h2>
          <p className="muted">
            {user ? (
              <>
                Você está logado: seus dados salvos já vêm preenchidos
                (pode mudar) e este pedido fica guardado na sua conta.{" "}
              </>
            ) : (
              <>
                Conta é opcional: se quiser guardar endereço e pedidos,{" "}
                <Link href="/entrar?modo=criar">crie a sua grátis</Link> —
                ou feche a compra sem conta, do mesmo jeito.{" "}
              </>
            )}
            Não pedimos CPF. Só nome, WhatsApp e endereço para entregar direto
            na sua casa.{" "}
            {allFreeShipping
              ? "Frete grátis neste pedido: todos os produtos são de fornecedor com frete grátis."
              : anyFreightToConfirm && noFreightToCharge
                ? "Frete a combinar neste pedido: o valor do frete será confirmado no seu WhatsApp após a compra."
                : "O frete é calculado pelo seu CEP e somado no total."}{" "}
            O pagamento é via InfinitePay: Pix sem taxa ou cartão em até 12x,
            com confirmação automática. Se o InfinitePay não estiver
            configurado, o pedido cai no Pix manual na próxima tela. Prazo
            de entrega: confirmamos no seu WhatsApp após a compra.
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
              {noFreightToCharge
                ? "CEP"
                : "CEP (para calcular o frete)"}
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
            {!isLojinhaCart && !isFirebaseConfigured() ? (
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
