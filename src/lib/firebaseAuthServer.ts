// Verificação do ID token da conta OPCIONAL do cliente — SÓ
// SERVIDOR. Continua manual (certificados públicos do Google) em
// vez de Admin SDK Auth: funciona igual com e sem service account
// no ambiente, e o vínculo customerUid grava pelo banco do
// servidor (src/lib/firestoreServer.ts).
//
// O navegador manda o ID token do Firebase Auth (user.getIdToken())
// e aqui conferimos assinatura (certificados públicos do Google),
// emissor, audiência e validade. É isto que permite vincular o
// pedido à conta (customerUid) sem confiar num uid digitado pelo
// navegador — uid/e-mail só valem se vierem de um token válido.
//
// Sem token = compra sem conta (guest), igual a sempre. Token
// presente mas inválido = erro (nunca vira vínculo silencioso).

import { createVerify } from "crypto";

const CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let certCache: { certs: Record<string, string>; expiresAt: number } | null =
  null;

async function loadCerts(): Promise<Record<string, string>> {
  if (certCache && certCache.expiresAt > Date.now()) return certCache.certs;
  const res = await fetch(CERTS_URL);
  if (!res.ok) throw new Error("Não foi possível verificar a conta agora.");
  const certs = (await res.json()) as Record<string, string>;
  const maxAge = /max-age=(\d+)/.exec(res.headers.get("cache-control") || "");
  const ttlMs = maxAge ? Number(maxAge[1]) * 1000 : 60 * 60 * 1000;
  certCache = { certs, expiresAt: Date.now() + ttlMs };
  return certs;
}

function decodeJson(part: string): Record<string, unknown> {
  const json = Buffer.from(
    part.replace(/-/g, "+").replace(/_/g, "/"),
    "base64"
  ).toString("utf8");
  return JSON.parse(json) as Record<string, unknown>;
}

export type VerifiedCustomer = { uid: string; email?: string };

export async function verifyCustomerIdToken(
  idToken: unknown
): Promise<VerifiedCustomer | null> {
  if (idToken === undefined || idToken === null || idToken === "") {
    return null; // guest: sem conta, sem vínculo
  }
  if (typeof idToken !== "string" || idToken.length > 4096) {
    throw new Error("Sessão da conta inválida. Entre de novo ou compre sem conta.");
  }
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!projectId) {
    throw new Error("Conta não configurada no servidor.");
  }
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new Error("Sessão da conta inválida. Entre de novo ou compre sem conta.");
  }
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = decodeJson(parts[0]);
    payload = decodeJson(parts[1]);
  } catch {
    throw new Error("Sessão da conta inválida. Entre de novo ou compre sem conta.");
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new Error("Sessão da conta inválida. Entre de novo ou compre sem conta.");
  }
  const certs = await loadCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error("Sessão da conta inválida. Entre de novo ou compre sem conta.");
  }
  const signature = Buffer.from(
    parts[2].replace(/-/g, "+").replace(/_/g, "/"),
    "base64"
  );
  const valid = createVerify("RSA-SHA256")
    .update(`${parts[0]}.${parts[1]}`)
    .verify(cert, signature);
  if (!valid) {
    throw new Error("Sessão da conta inválida. Entre de novo ou compre sem conta.");
  }

  const now = Math.floor(Date.now() / 1000);
  const sub = typeof payload.sub === "string" ? payload.sub : "";
  if (
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    payload.aud !== projectId ||
    typeof payload.exp !== "number" ||
    payload.exp <= now ||
    typeof payload.iat !== "number" ||
    payload.iat > now + 300 ||
    !sub ||
    sub.length > 128
  ) {
    throw new Error("Sessão da conta expirada. Entre de novo ou compre sem conta.");
  }
  return {
    uid: sub,
    ...(typeof payload.email === "string" && payload.email
      ? { email: payload.email }
      : {}),
  };
}
