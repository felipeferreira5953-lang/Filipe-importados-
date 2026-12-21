// Base das rotas do admin ANTIGO da loja (/api/admin/*) — SÓ
// SERVIDOR. O admin antigo não lê/escreve mais o Firestore direto
// do navegador: tudo passa por estas rotas, com cookie de sessão
// assinado (src/lib/adminSession.ts) e banco do servidor
// (src/lib/firestoreServer.ts — Admin SDK com service account,
// fallback SDK cliente enquanto ela não está no ambiente).
// É isto que permite fechar as regras do Firestore sem aposentar
// o /admin de uma vez.

import { NextResponse } from "next/server";
import { isAdminAuthed } from "./adminSession";
import { getServerDb, type ServerDb } from "./firestoreServer";

export function requireAdminDb():
  | { db: ServerDb; errorResponse: null }
  | { db: null; errorResponse: NextResponse } {
  if (!isAdminAuthed()) {
    return {
      db: null,
      errorResponse: NextResponse.json(
        { ok: false, error: "Acesso negado. Entre na área do lojista." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }
  const { db, configError } = getServerDb();
  if (!db) {
    return {
      db: null,
      errorResponse: NextResponse.json(
        {
          ok: false,
          error: configError ?? "Firebase não configurado no servidor.",
        },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }
  return { db, errorResponse: null };
}

export function adminError(message: string, status = 400): NextResponse {
  return NextResponse.json(
    { ok: false, error: message },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

export function adminOk(body: Record<string, unknown>): NextResponse {
  return NextResponse.json(
    { ok: true, ...body },
    { headers: { "Cache-Control": "no-store" } }
  );
}
