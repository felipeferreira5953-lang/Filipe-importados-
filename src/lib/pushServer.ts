// Ajuda do servidor para as notificações push (só usado pelas
// rotas /api/push/* — nunca importar no código do navegador).
//
// - subscriptionDocId: o id do documento no Firestore é o SHA-256
//   do endpoint da inscrição (determinístico, curto e sem caracteres
//   inválidos). A mesma inscrição sempre cai no mesmo documento.
// - getWebPush: configura o VAPID do web-push uma vez, com as
//   chaves das variáveis de ambiente. Sem as chaves, devolve um erro
//   claro em vez de quebrar.

import { createHash } from "crypto";
import * as webpush from "web-push";

const VAPID_SUBJECT = "https://filipe-importados.vercel.app";

export function subscriptionDocId(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex");
}

let vapidConfigured = false;

export function getWebPush():
  | { ok: true; webpush: typeof webpush }
  | { ok: false; error: string } {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY || "";
  if (!publicKey || !privateKey) {
    return {
      ok: false,
      error: "Chaves VAPID não configuradas no servidor.",
    };
  }
  if (!vapidConfigured) {
    webpush.setVapidDetails(VAPID_SUBJECT, publicKey, privateKey);
    vapidConfigured = true;
  }
  return { ok: true, webpush };
}
