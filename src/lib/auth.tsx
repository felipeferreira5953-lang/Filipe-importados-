"use client";

// Conta OPCIONAL do cliente (Firebase Auth: e-mail/senha e Google).
//
// Comprar sem conta continua exatamente igual: nada aqui trava a
// vitrine nem o checkout. Logado, o cliente ganha "Minha conta" com
// dados, endereço salvo (pré-preenche o checkout) e os pedidos dele
// (orders com customerUid == uid). O perfil fica em users/{uid} e as
// regras do Firestore só deixam cada um ler/escrever o próprio doc.
// Isto NÃO tem relação com a área do lojista (/admin), que continua
// separada e com a senha dela.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import Link from "next/link";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { getAuthClient, getDb } from "./firebase";
import type { CustomerProfile } from "./types";

type AuthContextValue = {
  user: User | null;
  profile: CustomerProfile | null;
  /** true enquanto o Firebase confirma se já existe sessão salva. */
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOutCustomer: () => Promise<void>;
  saveProfile: (data: Partial<CustomerProfile>) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue>({
  user: null,
  profile: null,
  loading: true,
  signIn: async () => {},
  signUp: async () => {},
  signInWithGoogle: async () => {},
  resetPassword: async () => {},
  signOutCustomer: async () => {},
  saveProfile: async () => {},
});

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

/** Traduz os erros do Firebase Auth para português simples. */
export function authErrorMessage(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";
  switch (code) {
    case "auth/invalid-email":
      return "Esse e-mail não parece válido. Confira e tente de novo.";
    case "auth/missing-password":
      return "Digite sua senha.";
    case "auth/weak-password":
      return "A senha precisa ter pelo menos 6 caracteres.";
    case "auth/email-already-in-use":
      return "Já existe uma conta com esse e-mail. Toque em Entrar, ou recupere a senha se esqueceu.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "E-mail ou senha não conferem. Confira e tente de novo.";
    case "auth/user-disabled":
      return "Esta conta foi desativada. Fale com a loja no WhatsApp.";
    case "auth/too-many-requests":
      return "Muitas tentativas seguidas. Espere um pouquinho e tente de novo.";
    case "auth/network-request-failed":
      return "Sem conexão agora. Confira sua internet e tente de novo.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "A janela do Google foi fechada antes de terminar. Tente de novo.";
    case "auth/popup-blocked":
      return "O navegador bloqueou a janela do Google. Permita janelas pop-up e tente de novo, ou entre com e-mail e senha.";
    case "auth/account-exists-with-different-credential":
      return "Já existe uma conta com esse e-mail usando outro jeito de entrar. Entre com e-mail e senha.";
    case "auth/operation-not-allowed":
    case "auth/configuration-not-found":
      return "O login ainda não foi ativado na loja. Você pode comprar sem conta normalmente.";
    case "auth/unauthorized-domain":
      return "O login com Google ainda não foi liberado neste endereço da loja. Entre com e-mail e senha, ou compre sem conta.";
    default:
      return "Não consegui concluir agora. Tente de novo em instantes — ou compre sem conta, funciona igual.";
  }
}

function requireAuth() {
  const auth = getAuthClient();
  if (!auth) {
    throw new Error(
      "O login ainda não foi ativado na loja. Você pode comprar sem conta normalmente."
    );
  }
  return auth;
}

/** Tetos de tamanho das regras fechadas (firestore.rules.novas,
 *  validProfile): truncar aqui p/ o perfil nunca ser recusado
 *  pelo Firestore depois da virada. */
function clampProfile(profile: CustomerProfile): CustomerProfile {
  return {
    name: (profile.name ?? "").slice(0, 80),
    ...(profile.email ? { email: profile.email.slice(0, 254) } : {}),
    ...(profile.whatsapp
      ? { whatsapp: profile.whatsapp.replace(/\D/g, "").slice(0, 15) }
      : {}),
    ...(profile.cep ? { cep: profile.cep.replace(/\D/g, "").slice(0, 9) } : {}),
    ...(profile.address ? { address: profile.address.slice(0, 300) } : {}),
    ...(typeof profile.createdAt === "number"
      ? { createdAt: profile.createdAt }
      : {}),
    ...(typeof profile.updatedAt === "number"
      ? { updatedAt: profile.updatedAt }
      : {}),
  };
}

/** Garante o documento users/{uid} do cliente e devolve o perfil.
 *  Na primeira entrada (cadastro ou Google), cria com nome/e-mail. */
async function loadOrCreateProfile(user: User): Promise<CustomerProfile> {
  const fallback: CustomerProfile = {
    name: user.displayName?.trim() || "",
    email: user.email ?? undefined,
  };
  const db = getDb();
  if (!db) return fallback;
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    const data = snap.data() as CustomerProfile;
    return {
      ...data,
      name: data.name?.trim() || fallback.name,
      email: data.email || fallback.email,
    };
  }
  const profile = clampProfile({
    ...fallback,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  await setDoc(ref, profile);
  return profile;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const auth = getAuthClient();
    if (!auth) {
      setLoading(false);
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setProfile(null);
        setLoading(false);
        return;
      }
      // Perfil é um complemento: se a leitura falhar, a sessão
      // continua valendo e o checkout só não pré-preenche.
      loadOrCreateProfile(nextUser)
        .then(setProfile)
        .catch(() =>
          setProfile({
            name: nextUser.displayName?.trim() || "",
            email: nextUser.email ?? undefined,
          })
        )
        .finally(() => setLoading(false));
    });
    return unsubscribe;
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(
      requireAuth(),
      email.trim(),
      password
    );
  }, []);

  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      const credential = await createUserWithEmailAndPassword(
        requireAuth(),
        email.trim(),
        password
      );
      const cleanName = name.trim();
      if (cleanName) {
        await updateProfile(credential.user, { displayName: cleanName });
      }
      const db = getDb();
      if (db) {
        const profile = clampProfile({
          name: cleanName,
          email: credential.user.email ?? email.trim(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
        await setDoc(doc(db, "users", credential.user.uid), profile, {
          merge: true,
        });
        setProfile(profile);
      }
    },
    []
  );

  const signInWithGoogle = useCallback(async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    await signInWithPopup(requireAuth(), provider);
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(requireAuth(), email.trim());
  }, []);

  const signOutCustomer = useCallback(async () => {
    const auth = getAuthClient();
    if (auth) await signOut(auth);
    setUser(null);
    setProfile(null);
  }, []);

  const saveProfile = useCallback(
    async (data: Partial<CustomerProfile>) => {
      if (!user) return;
      const db = getDb();
      if (!db) return;
      const next = clampProfile({
        ...(profile ?? { name: "" }),
        ...data,
        email: user.email ?? data.email ?? profile?.email,
        updatedAt: Date.now(),
      });
      await setDoc(doc(db, "users", user.uid), next, { merge: true });
      setProfile(next);
      if (next.name && next.name !== user.displayName) {
        await updateProfile(user, { displayName: next.name }).catch(
          () => {}
        );
      }
    },
    [user, profile]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      loading,
      signIn,
      signUp,
      signInWithGoogle,
      resetPassword,
      signOutCustomer,
      saveProfile,
    }),
    [
      user,
      profile,
      loading,
      signIn,
      signUp,
      signInWithGoogle,
      resetPassword,
      signOutCustomer,
      saveProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function PersonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <circle
        cx="12"
        cy="8"
        r="3.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M4.5 20c1.2-3.2 4-4.8 7.5-4.8s6.3 1.6 7.5 4.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Botão do topo: "Entrar" sem conta; logado, nome/"Minha conta" e
 *  "Sair". Enquanto a sessão carrega, mostra "Entrar" sem piscar. */
export function AccountLink() {
  const { user, profile, loading, signOutCustomer } = useAuth();

  if (loading || !user) {
    return (
      <Link href="/entrar" aria-label="Entrar na sua conta">
        <PersonIcon />
        Entrar
      </Link>
    );
  }

  const firstName = (profile?.name || user.displayName || "")
    .trim()
    .split(/\s+/)[0];

  return (
    <span className="nav-account">
      <Link href="/minha-conta" aria-label="Minha conta">
        <PersonIcon />
        {firstName ? `Olá, ${firstName}` : "Minha conta"}
      </Link>
      <button
        type="button"
        className="nav-signout"
        onClick={() => void signOutCustomer()}
      >
        Sair
      </button>
    </span>
  );
}
