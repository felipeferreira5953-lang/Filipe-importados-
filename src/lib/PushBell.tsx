"use client";

import { useEffect, useState } from "react";

// Sininho de notificações push da loja (Web Push, grátis).
//
// - Só aparece se o navegador suporta push e se a chave pública
//   VAPID (NEXT_PUBLIC_VAPID_PUBLIC_KEY) estiver configurada. Sem a
//   chave (ex.: build local sem env), o sino fica escondido.
// - Permissão padrão: toca no sino, pede permissão e inscreve.
// - Já inscrito: sino cheio; tocar cancela a inscrição.
// - Permissão negada: sino apagado com uma dica de como liberar.
// - A inscrição (endpoint + chaves) é salva no Firestore pela rota
//   /api/push/subscribe e apagada por /api/push/unsubscribe.
// - No iPhone a notificação só chega se a loja estiver instalada na
//   tela inicial (iOS 16.4+).

type BellState =
  | "unsupported"
  | "loading"
  | "default"
  | "subscribed"
  | "denied";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out as Uint8Array<ArrayBuffer>;
}

async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

export function PushBell() {
  const [state, setState] = useState<BellState>("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  // A mensagem do sino some sozinha depois de 5 segundos — antes
  // ela ficava presa na tela depois de ativar/desativar.
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 5000);
    return () => clearTimeout(t);
  }, [note]);

  useEffect(() => {
    if (
      !VAPID_PUBLIC_KEY ||
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      setState("unsupported");
      return;
    }
    let cancelled = false;
    (async () => {
      if (Notification.permission === "denied") {
        if (!cancelled) setState("denied");
        return;
      }
      const reg = await getRegistration();
      if (!reg || cancelled) {
        if (!cancelled) setState("unsupported");
        return;
      }
      const sub = await reg.pushManager.getSubscription().catch(() => null);
      if (!cancelled) setState(sub ? "subscribed" : "default");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function subscribe() {
    setBusy(true);
    setNote("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "default");
        setNote(
          permission === "denied"
            ? "Notificações bloqueadas no navegador."
            : "Permissão não concedida."
        );
        return;
      }
      const reg = await getRegistration();
      if (!reg) {
        setNote("Não consegui ativar as notificações neste navegador.");
        return;
      }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
      if (!res.ok) {
        await sub.unsubscribe().catch(() => undefined);
        setNote("Não consegui salvar a inscrição. Tente de novo.");
        return;
      }
      setState("subscribed");
      setNote("Notificações ativadas! Você será avisado das promoções.");
    } catch {
      setNote("Não consegui ativar as notificações. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function unsubscribe() {
    setBusy(true);
    setNote("");
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription().catch(() => null);
      if (sub) {
        await fetch("/api/push/unsubscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => undefined);
        await sub.unsubscribe().catch(() => undefined);
      }
      setState("default");
      setNote("Notificações desativadas.");
    } finally {
      setBusy(false);
    }
  }

  if (state === "unsupported" || state === "loading") {
    return null;
  }

  const subscribed = state === "subscribed";
  const label = subscribed
    ? "Notificações ativadas — tocar para desativar"
    : state === "denied"
      ? "Notificações bloqueadas no navegador — libere nas configurações do site para ativar"
      : "Ativar notificações de promoções";

  return (
    <span className="nav-bell-wrap">
      <button
        type="button"
        className={
          "nav-bell" + (subscribed ? " nav-bell-on" : "") + (busy ? " nav-bell-busy" : "")
        }
        onClick={subscribed ? unsubscribe : subscribe}
        disabled={busy || state === "denied"}
        aria-label={label}
        title={label}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          aria-hidden="true"
        >
          <path
            d="M6 9.5a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6"
            fill={subscribed ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M10 19.5a2.2 2.2 0 0 0 4 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
        <span className="nav-bell-text">
          {subscribed ? "Avisos ativos" : "Avisos"}
        </span>
      </button>
      {note ? <span className="nav-bell-note">{note}</span> : null}
    </span>
  );
}
