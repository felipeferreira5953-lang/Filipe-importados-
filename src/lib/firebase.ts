import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getFirestore, type Firestore } from "firebase/firestore";

let app: FirebaseApp | null = null;
let db: Firestore | null = null;

export function isFirebaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  );
}

export function getDb(): Firestore | null {
  if (db) return db;
  if (!isFirebaseConfigured()) return null;
  if (!getApps().length) {
    app = initializeApp({
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    });
  }
  db = getFirestore();
  return db;
}

export const STORE = {
  whatsapp: process.env.NEXT_PUBLIC_STORE_WHATSAPP || "",
  shopeeUrl:
    process.env.NEXT_PUBLIC_SHOPEE_URL || "https://br.shp.ee/dwt9z4y3",
  pixKey: process.env.NEXT_PUBLIC_PIX_KEY || "",
  pixKeyType: process.env.NEXT_PUBLIC_PIX_KEY_TYPE || "CPF",
  pixReceiverName: (
    process.env.NEXT_PUBLIC_PIX_RECEIVER_NAME || "FILIPE IMPORTADOS"
  ).slice(0, 25),
};
