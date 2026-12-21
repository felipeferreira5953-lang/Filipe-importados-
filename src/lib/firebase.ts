import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

let app: FirebaseApp | null = null;
let db: Firestore | null = null;
let auth: Auth | null = null;

export function isFirebaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  );
}

function ensureApp(): FirebaseApp | null {
  if (app) return app;
  if (!isFirebaseConfigured()) return null;
  if (getApps().length) {
    app = getApps()[0] ?? null;
    return app;
  }
  app = initializeApp({
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  });
  return app;
}

export function getDb(): Firestore | null {
  if (db) return db;
  if (!ensureApp()) return null;
  db = getFirestore();
  return db;
}

/** Firebase Auth da conta OPCIONAL do cliente (e-mail/senha e
 *  Google). Comprar sem conta continua funcionando sem isto.
 *  Requer os provedores ativados no console do Firebase
 *  (Authentication > Sign-in method). */
export function getAuthClient(): Auth | null {
  if (auth) return auth;
  const firebaseApp = ensureApp();
  if (!firebaseApp) return null;
  auth = getAuth(firebaseApp);
  auth.languageCode = "pt-BR";
  return auth;
}

// Só dados que PODEM ser públicos (vão para o navegador de
// qualquer visitante). A chave Pix manual saiu daqui: ela fica só
// no servidor (src/lib/pixServer.ts) e só é entregue ao comprador
// depois de conferir código do pedido + WhatsApp.
export const STORE = {
  whatsapp: process.env.NEXT_PUBLIC_STORE_WHATSAPP || "",
  shopeeUrl:
    process.env.NEXT_PUBLIC_SHOPEE_URL || "https://br.shp.ee/dwt9z4y3",
};
