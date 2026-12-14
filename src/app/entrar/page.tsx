"use client";

// Entrar / criar conta (OPCIONAL). A conta guarda dados, endereço e
// pedidos do cliente; comprar sem conta continua igual, sem CPF.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authErrorMessage, useAuth } from "@/lib/auth";

type Mode = "entrar" | "criar" | "recuperar";

export default function EntrarPage() {
  const router = useRouter();
  const { user, loading, signIn, signUp, signInWithGoogle, resetPassword } =
    useAuth();
  const [mode, setMode] = useState<Mode>("entrar");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  // /entrar?modo=criar abre direto no cadastro (link do checkout).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("modo") === "criar") setMode("criar");
  }, []);

  // Já logado: vai para Minha conta.
  useEffect(() => {
    if (!loading && user) router.replace("/minha-conta");
  }, [loading, user, router]);

  function switchMode(next: Mode) {
    setMode(next);
    setError("");
    setNotice("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (mode === "criar" && !name.trim()) {
      return setError("Digite seu nome para criar a conta.");
    }
    if (!email.trim()) return setError("Digite seu e-mail.");
    if (mode !== "recuperar" && password.length < 6) {
      return setError("A senha precisa ter pelo menos 6 caracteres.");
    }
    setBusy(true);
    try {
      if (mode === "criar") {
        await signUp(name, email, password);
        router.replace("/minha-conta");
      } else if (mode === "recuperar") {
        await resetPassword(email);
        setNotice(
          "Se esse e-mail tiver conta na loja, enviamos um link para criar uma senha nova. Confira sua caixa de entrada (e o spam)."
        );
      } else {
        await signIn(email, password);
        router.replace("/minha-conta");
      }
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await signInWithGoogle();
      router.replace("/minha-conta");
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-enter">
      <div className="auth-card">
        <h1>
          {mode === "criar"
            ? "Criar conta"
            : mode === "recuperar"
              ? "Recuperar senha"
              : "Entrar"}
        </h1>
        <p className="muted">
          {mode === "recuperar"
            ? "Digite o e-mail da sua conta e enviamos um link para criar uma senha nova."
            : "A conta é opcional: ela guarda seu endereço e seus pedidos para a próxima compra ser mais rápida. Sem conta, você compra do mesmo jeito, sem CPF."}
        </p>

        {mode !== "recuperar" ? (
          <>
            <button
              type="button"
              className="google-button"
              onClick={() => void google()}
              disabled={busy}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.3h6.5c-.1 1.1-.8 2.7-2.4 3.8l3.7 2.9c2.3-2.1 3.7-5.1 3.7-8.8Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.7-2.9c-1 .7-2.4 1.2-4.2 1.2-3.2 0-5.9-2.1-6.8-5L1.3 17.3C3.3 21.3 7.3 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.2 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.7.4-2.4L1.3 6.7C.5 8.3 0 10.1 0 12s.5 3.7 1.3 5.3l3.9-2.9Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2C17.9 1.1 15.2 0 12 0 7.3 0 3.3 2.7 1.3 6.7l3.9 2.9c.9-2.9 3.6-4.9 6.8-4.9Z"
                />
              </svg>
              Entrar com Google
            </button>
            <p className="auth-divider" aria-hidden="true">
              <span>ou com e-mail e senha</span>
            </p>
          </>
        ) : null}

        <form className="form-grid" onSubmit={submit}>
          {mode === "criar" ? (
            <label>
              Seu nome
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                required
              />
            </label>
          ) : null}
          <label>
            E-mail
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="voce@email.com"
              required
            />
          </label>
          {mode !== "recuperar" ? (
            <label>
              Senha
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={
                  mode === "criar" ? "new-password" : "current-password"
                }
                placeholder={
                  mode === "criar" ? "Pelo menos 6 caracteres" : "Sua senha"
                }
                required
              />
            </label>
          ) : null}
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
          <button type="submit" disabled={busy}>
            {busy
              ? "Aguarde..."
              : mode === "criar"
                ? "Criar minha conta"
                : mode === "recuperar"
                  ? "Enviar link de recuperação"
                  : "Entrar"}
          </button>
        </form>

        <div className="auth-links">
          {mode === "entrar" ? (
            <>
              <p>
                Ainda não tem conta?{" "}
                <button
                  type="button"
                  className="link-button"
                  onClick={() => switchMode("criar")}
                >
                  Criar conta grátis
                </button>
              </p>
              <p>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => switchMode("recuperar")}
                >
                  Esqueci minha senha
                </button>
              </p>
            </>
          ) : (
            <p>
              Já tem conta?{" "}
              <button
                type="button"
                className="link-button"
                onClick={() => switchMode("entrar")}
              >
                Entrar
              </button>
            </p>
          )}
          <p>
            <Link href="/">Continuar comprando sem conta</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
