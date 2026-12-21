// Sessão do admin ANTIGO da loja (/admin) — SÓ SERVIDOR.
//
// Antes o cookie era literalmente "fi_admin=1": qualquer visitante
// criava esse cookie no navegador e entrava na área do lojista sem
// senha (e chamava /api/admin/confirm-payment e delete-review).
// Agora o cookie é assinado (HMAC-SHA256) com chave derivada da
// ADMIN_PASSWORD já configurada — nenhum env novo, e trocar a senha
// invalida todas as sessões. Formato: admin.<expMs>.<assinatura>.
import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";

export const ADMIN_COOKIE = "fi_admin";
export const ADMIN_SESSION_MAX_AGE = 60 * 60 * 12; // 12h

function signingKey(): string | null {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return null;
  // Derivação com separação de domínio: a senha em si nunca assina
  // nada diretamente e a assinatura não revela a senha.
  return createHmac("sha256", password)
    .update("filipe-importados:admin-session:v1")
    .digest("hex");
}

function sign(payload: string, key: string): string {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function createAdminSessionValue(): string | null {
  const key = signingKey();
  if (!key) return null;
  const payload = `admin.${Date.now() + ADMIN_SESSION_MAX_AGE * 1000}`;
  return `${payload}.${sign(payload, key)}`;
}

export function isAdminSessionValue(value: string | undefined): boolean {
  const key = signingKey();
  if (!key || !value) return false;
  const parts = value.split(".");
  if (parts.length !== 3 || parts[0] !== "admin") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const expected = sign(`admin.${parts[1]}`, key);
  const a = Buffer.from(parts[2]);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** true só com cookie de sessão válido e assinado. */
export function isAdminAuthed(): boolean {
  return isAdminSessionValue(cookies().get(ADMIN_COOKIE)?.value);
}

/** Comparação de senha em tempo constante (via hash). */
export function adminPasswordMatches(candidate: unknown): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || typeof candidate !== "string" || !candidate) return false;
  const a = createHmac("sha256", "fi-admin-password-check")
    .update(candidate)
    .digest();
  const b = createHmac("sha256", "fi-admin-password-check")
    .update(expected)
    .digest();
  return timingSafeEqual(a, b);
}

// Freio simples contra força bruta no login: 8 erros/IP/10min
// (memória da instância; é um freio, não uma muralha).
const attempts = new Map<string, { count: number; since: number }>();

export function adminLoginBlocked(ip: string): boolean {
  const entry = attempts.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.since > 10 * 60 * 1000) {
    attempts.delete(ip);
    return false;
  }
  return entry.count >= 8;
}

export function registerAdminLoginFailure(ip: string): void {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (entry && now - entry.since <= 10 * 60 * 1000) entry.count += 1;
  else attempts.set(ip, { count: 1, since: now });
}

export function clearAdminLoginFailures(ip: string): void {
  attempts.delete(ip);
}
