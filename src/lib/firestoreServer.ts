// Firestore do SERVIDOR — SÓ SERVIDOR, nunca importar de
// componente de cliente ("use client").
//
// Com a credencial da service account no ambiente
// (FIREBASE_SERVICE_ACCOUNT_JSON ou FIREBASE_ADMIN_PROJECT_ID /
// FIREBASE_ADMIN_CLIENT_EMAIL / FIREBASE_ADMIN_PRIVATE_KEY — ver
// src/lib/firebaseAdminEnv.ts), TODA leitura/escrita de Firestore
// das rotas /api e das leituras de servidor passa pelo Firebase
// Admin SDK, que ignora as regras do Firestore. É isso que permite
// fechar as regras (firestore.rules.novas) sem quebrar checkout,
// pedidos, avaliações, push e o admin antigo.
//
// SEM a credencial no ambiente, cai no FALLBACK atual: SDK cliente
// + config pública, igual ao navegador, com log claro (uma vez por
// processo, sem segredo). O fallback só é seguro enquanto as
// regras atuais (abertas) estiverem publicadas.
//
// ORDEM DA VIRADA (não inverter):
//   1. Publicar este código + a credencial no ambiente (Vercel).
//   2. Conferir no log "Firebase Admin SDK ativo" e testar
//      checkout/pedido/admin de verdade.
//   3. Só depois publicar as regras fechadas.
// Fechar as regras antes do passo 1 quebra checkout/pedidos/admin,
// porque o fallback (SDK cliente sem sessão) é recusado pelas
// regras novas.
//
// Env parcial/inválida NÃO cai no fallback: devolve configError
// claro (sem valor de segredo) p/ a rota responder 500 e o erro
// aparecer no log — credencial colada errada tem que gritar.

import { cert, getApps, initializeApp } from "firebase-admin/app";
import {
  FieldValue as AdminFieldValue,
  getFirestore as getAdminFirestore,
  type Firestore as AdminFirestore,
} from "firebase-admin/firestore";
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit as limitQuery,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  type Firestore as ClientFirestore,
} from "firebase/firestore";
import { getDb } from "./firebase";
import { parseFirebaseAdminEnv } from "./firebaseAdminEnv";

/** Marcador p/ apagar um campo num update/set (deleteField dos
 *  dois SDKs, traduzido aqui dentro). */
export const DELETE_FIELD = Symbol("firestore-delete-field");

export type ServerDoc = {
  id: string;
  exists: boolean;
  data: Record<string, unknown> | undefined;
};

export type ServerDbMode = "admin" | "client-fallback";

export interface ServerTx {
  get(collectionName: string, id: string): Promise<ServerDoc>;
  update(
    collectionName: string,
    id: string,
    data: Record<string, unknown>
  ): void;
  set(
    collectionName: string,
    id: string,
    data: Record<string, unknown>,
    opts?: { merge?: boolean }
  ): void;
}

export interface ServerDb {
  mode: ServerDbMode;
  getDoc(collectionName: string, id: string): Promise<ServerDoc>;
  queryEq(
    collectionName: string,
    field: string,
    value: string
  ): Promise<ServerDoc[]>;
  list(
    collectionName: string,
    opts?: {
      orderByField?: string;
      direction?: "asc" | "desc";
      limit?: number;
    }
  ): Promise<ServerDoc[]>;
  add(
    collectionName: string,
    data: Record<string, unknown>
  ): Promise<string>;
  set(
    collectionName: string,
    id: string,
    data: Record<string, unknown>,
    opts?: { merge?: boolean }
  ): Promise<void>;
  update(
    collectionName: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<void>;
  delete(collectionName: string, id: string): Promise<void>;
  unionArray(
    collectionName: string,
    id: string,
    field: string,
    value: string
  ): Promise<void>;
  runTransaction<T>(fn: (tx: ServerTx) => Promise<T>): Promise<T>;
}

function convertData(
  data: Record<string, unknown>,
  deleteValue: unknown
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    out[key] = value === DELETE_FIELD ? deleteValue : value;
  }
  return out;
}

// --- Backend Admin SDK -------------------------------------------------

function adminDb(config: {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}): ServerDb {
  const existing = getApps().find((a) => a.name === "filipe-importados-admin");
  const app =
    existing ??
    initializeApp(
      { credential: cert(config), projectId: config.projectId },
      "filipe-importados-admin"
    );
  const db: AdminFirestore = getAdminFirestore(app);
  const del = () => AdminFieldValue.delete();
  const toDoc = (
    id: string,
    exists: boolean,
    data: Record<string, unknown> | undefined
  ): ServerDoc => ({ id, exists, data });

  return {
    mode: "admin",
    async getDoc(collectionName, id) {
      const snap = await db.collection(collectionName).doc(id).get();
      return toDoc(snap.id, snap.exists, snap.data());
    },
    async queryEq(collectionName, field, value) {
      const snap = await db
        .collection(collectionName)
        .where(field, "==", value)
        .get();
      return snap.docs.map((d) => toDoc(d.id, true, d.data()));
    },
    async list(collectionName, opts) {
      let q: FirebaseFirestore.Query = db.collection(collectionName);
      if (opts?.orderByField) {
        q = q.orderBy(opts.orderByField, opts.direction ?? "desc");
      }
      if (opts?.limit) q = q.limit(opts.limit);
      const snap = await q.get();
      return snap.docs.map((d) => toDoc(d.id, true, d.data()));
    },
    async add(collectionName, data) {
      const ref = await db
        .collection(collectionName)
        .add(convertData(data, del()));
      return ref.id;
    },
    async set(collectionName, id, data, opts) {
      await db
        .collection(collectionName)
        .doc(id)
        .set(convertData(data, del()), { merge: Boolean(opts?.merge) });
    },
    async update(collectionName, id, data) {
      await db
        .collection(collectionName)
        .doc(id)
        .update(convertData(data, del()));
    },
    async delete(collectionName, id) {
      await db.collection(collectionName).doc(id).delete();
    },
    async unionArray(collectionName, id, field, value) {
      await db
        .collection(collectionName)
        .doc(id)
        .set({ [field]: AdminFieldValue.arrayUnion(value) }, { merge: true });
    },
    async runTransaction(fn) {
      return db.runTransaction(async (tx) =>
        fn({
          async get(collectionName, id) {
            const snap = await tx.get(db.collection(collectionName).doc(id));
            return toDoc(snap.id, snap.exists, snap.data());
          },
          update(collectionName, id, data) {
            tx.update(
              db.collection(collectionName).doc(id),
              convertData(data, del())
            );
          },
          set(collectionName, id, data, opts) {
            tx.set(db.collection(collectionName).doc(id), convertData(data, del()), {
              merge: Boolean(opts?.merge),
            });
          },
        })
      );
    },
  };
}

// --- Backend fallback: SDK cliente (comportamento atual) ---------------

function clientDb(db: ClientFirestore): ServerDb {
  const toDoc = (
    id: string,
    exists: boolean,
    data: Record<string, unknown> | undefined
  ): ServerDoc => ({ id, exists, data });

  return {
    mode: "client-fallback",
    async getDoc(collectionName, id) {
      const snap = await getDoc(doc(db, collectionName, id));
      return toDoc(
        snap.id,
        snap.exists(),
        snap.data() as Record<string, unknown> | undefined
      );
    },
    async queryEq(collectionName, field, value) {
      const snap = await getDocs(
        query(collection(db, collectionName), where(field, "==", value))
      );
      return snap.docs.map((d) =>
        toDoc(d.id, true, d.data() as Record<string, unknown>)
      );
    },
    async list(collectionName, opts) {
      const constraints = [];
      if (opts?.orderByField) {
        constraints.push(orderBy(opts.orderByField, opts.direction ?? "desc"));
      }
      if (opts?.limit) constraints.push(limitQuery(opts.limit));
      const snap = await getDocs(
        query(collection(db, collectionName), ...constraints)
      );
      return snap.docs.map((d) =>
        toDoc(d.id, true, d.data() as Record<string, unknown>)
      );
    },
    async add(collectionName, data) {
      const ref = await addDoc(
        collection(db, collectionName),
        convertData(data, deleteField())
      );
      return ref.id;
    },
    async set(collectionName, id, data, opts) {
      await setDoc(
        doc(db, collectionName, id),
        convertData(data, deleteField()),
        { merge: Boolean(opts?.merge) }
      );
    },
    async update(collectionName, id, data) {
      await updateDoc(
        doc(db, collectionName, id),
        convertData(data, deleteField())
      );
    },
    async delete(collectionName, id) {
      await deleteDoc(doc(db, collectionName, id));
    },
    async unionArray(collectionName, id, field, value) {
      await setDoc(
        doc(db, collectionName, id),
        { [field]: arrayUnion(value) },
        { merge: true }
      );
    },
    async runTransaction(fn) {
      return runTransaction(db, async (tx) =>
        fn({
          async get(collectionName, id) {
            const snap = await tx.get(doc(db, collectionName, id));
            return toDoc(
              snap.id,
              snap.exists(),
              snap.data() as Record<string, unknown> | undefined
            );
          },
          update(collectionName, id, data) {
            tx.update(
              doc(db, collectionName, id),
              convertData(data, deleteField())
            );
          },
          set(collectionName, id, data, opts) {
            tx.set(doc(db, collectionName, id), convertData(data, deleteField()), {
              merge: Boolean(opts?.merge),
            });
          },
        })
      );
    },
  };
}

// --- Resolução (singleton por processo) --------------------------------

type Resolved =
  | { db: ServerDb; configError: null }
  | { db: null; configError: string | null };

const globalCache = globalThis as typeof globalThis & {
  __fiServerDb?: Resolved;
};

function resolve(): Resolved {
  if (typeof window !== "undefined") {
    throw new Error(
      "firestoreServer.ts é só do servidor e foi importado no navegador."
    );
  }
  let parsed;
  try {
    parsed = parseFirebaseAdminEnv(process.env);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Credencial do Firebase Admin inválida no servidor.";
    console.error(`[firestore] ${message}`);
    return { db: null, configError: message };
  }

  if (parsed.kind === "ok") {
    try {
      const db = adminDb(parsed.config);
      console.info(
        "[firestore] Firebase Admin SDK ativo no servidor (service account via env). As regras fechadas já podem ser publicadas depois de conferir checkout/pedido/admin."
      );
      return { db, configError: null };
    } catch (err) {
      const message = `Falha ao iniciar o Firebase Admin SDK: ${
        err instanceof Error ? err.message : "erro desconhecido"
      }`;
      console.error(`[firestore] ${message}`);
      return { db: null, configError: message };
    }
  }

  const fallback = getDb();
  if (!fallback) {
    // Nem service account nem config pública: rotas respondem o
    // "Firebase não configurado" de sempre.
    return { db: null, configError: null };
  }
  console.warn(
    "[firestore] FALLBACK: FIREBASE_SERVICE_ACCOUNT_JSON / FIREBASE_ADMIN_* ausentes — servidor usando o SDK cliente (config pública). NÃO feche as regras do Firestore ainda: publique código + service account, confira, e só depois feche as regras."
  );
  return { db: clientDb(fallback), configError: null };
}

/**
 * Banco do servidor p/ rotas /api e leituras de servidor.
 * - db presente: Admin SDK (env ok) ou fallback SDK cliente (env
 *   ausente, com log).
 * - db null + configError: credencial presente mas inválida —
 *   responder 500 com configError (não contém segredo).
 * - db null sem configError: Firebase não configurado (nem env da
 *   service account nem NEXT_PUBLIC_FIREBASE_*).
 */
export function getServerDb(): Resolved {
  if (!globalCache.__fiServerDb) {
    globalCache.__fiServerDb = resolve();
  }
  return globalCache.__fiServerDb;
}
