// Leitura da credencial da service account (Firebase Admin SDK) a
// partir das variáveis de ambiente do SERVIDOR — arquivo puro, sem
// importar firebase-admin, p/ poder ser testado isolado
// (test/firebaseAdminEnv.test.mjs).
//
// Formas aceitas (nunca NEXT_PUBLIC_: credencial não vai p/ o
// navegador):
//   1. FIREBASE_SERVICE_ACCOUNT_JSON — o JSON inteiro da chave da
//      service account, como string (campos project_id,
//      client_email, private_key; também aceita projectId/
//      clientEmail/privateKey).
//   2. Campos separados: FIREBASE_ADMIN_PROJECT_ID,
//      FIREBASE_ADMIN_CLIENT_EMAIL, FIREBASE_ADMIN_PRIVATE_KEY
//      (a chave privada pode vir com "\n" literais, como a Vercel
//      guarda; eles são convertidos p/ quebras de linha reais).
//
// Se as duas formas estiverem presentes, o JSON tem prioridade.
// Env PARCIAL ou inválida é ERRO (nunca cai em silêncio p/ o SDK
// cliente): se o Felipe colar a credencial errada na virada, a
// loja tem que gritar no log/resposta, não fingir que está segura.
// Env totalmente ausente = { kind: "absent" } e quem chama usa o
// fallback atual (SDK cliente) com log claro — ver
// src/lib/firestoreServer.ts.
//
// Nenhuma mensagem de erro aqui inclui valor de credencial, só o
// NOME da variável/campo que falta ou está inválido.

export type ServiceAccountConfig = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

export type FirebaseAdminEnv =
  | { kind: "absent" }
  | { kind: "ok"; config: ServiceAccountConfig; source: "json" | "fields" };

function clean(value: string | undefined): string {
  return (value ?? "").trim();
}

/** Normaliza a chave privada vinda de env: tira aspas envolventes
 *  (colar com aspas na Vercel é comum) e converte "\n" literais. */
export function normalizePrivateKey(raw: string): string {
  let key = raw.trim();
  if (
    key.length >= 2 &&
    ((key.startsWith('"') && key.endsWith('"')) ||
      (key.startsWith("'") && key.endsWith("'")))
  ) {
    key = key.slice(1, -1).trim();
  }
  return key.replace(/\\n/g, "\n").trim();
}

function validate(
  config: ServiceAccountConfig,
  origin: string
): ServiceAccountConfig {
  if (!config.projectId || /\s/.test(config.projectId)) {
    throw new Error(
      `Credencial do Firebase Admin inválida (${origin}): projectId vazio ou com espaços. Confira a variável de ambiente no servidor.`
    );
  }
  if (!config.clientEmail.includes("@")) {
    throw new Error(
      `Credencial do Firebase Admin inválida (${origin}): clientEmail não parece um e-mail. Confira a variável de ambiente no servidor.`
    );
  }
  if (!config.privateKey.includes("BEGIN PRIVATE KEY")) {
    throw new Error(
      `Credencial do Firebase Admin inválida (${origin}): privateKey não contém "BEGIN PRIVATE KEY". Confira se colou a chave inteira, sem cortar o começo/fim.`
    );
  }
  return config;
}

function fromJson(raw: string): ServiceAccountConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      "FIREBASE_SERVICE_ACCOUNT_JSON não é um JSON válido. Cole o conteúdo inteiro do arquivo .json da service account, sem editar."
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(
      "FIREBASE_SERVICE_ACCOUNT_JSON não é um objeto JSON da service account."
    );
  }
  const obj = parsed as Record<string, unknown>;
  const pick = (...keys: string[]): string => {
    for (const key of keys) {
      const v = obj[key];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
    return "";
  };
  const config: ServiceAccountConfig = {
    projectId: pick("project_id", "projectId"),
    clientEmail: pick("client_email", "clientEmail"),
    privateKey: normalizePrivateKey(pick("private_key", "privateKey")),
  };
  const missing = [
    ...(!config.projectId ? ["project_id"] : []),
    ...(!config.clientEmail ? ["client_email"] : []),
    ...(!config.privateKey ? ["private_key"] : []),
  ];
  if (missing.length > 0) {
    throw new Error(
      `FIREBASE_SERVICE_ACCOUNT_JSON sem campo(s) obrigatório(s): ${missing.join(", ")}. Cole o JSON inteiro da service account.`
    );
  }
  return validate(config, "FIREBASE_SERVICE_ACCOUNT_JSON");
}

export function parseFirebaseAdminEnv(
  env: Record<string, string | undefined>
): FirebaseAdminEnv {
  const json = clean(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (json) {
    return { kind: "ok", config: fromJson(json), source: "json" };
  }

  const projectId = clean(env.FIREBASE_ADMIN_PROJECT_ID);
  const clientEmail = clean(env.FIREBASE_ADMIN_CLIENT_EMAIL);
  const privateKeyRaw = clean(env.FIREBASE_ADMIN_PRIVATE_KEY);
  const present = [
    ...(projectId ? ["FIREBASE_ADMIN_PROJECT_ID"] : []),
    ...(clientEmail ? ["FIREBASE_ADMIN_CLIENT_EMAIL"] : []),
    ...(privateKeyRaw ? ["FIREBASE_ADMIN_PRIVATE_KEY"] : []),
  ];
  if (present.length === 0) return { kind: "absent" };
  if (present.length < 3) {
    const all = [
      "FIREBASE_ADMIN_PROJECT_ID",
      "FIREBASE_ADMIN_CLIENT_EMAIL",
      "FIREBASE_ADMIN_PRIVATE_KEY",
    ];
    const missing = all.filter((name) => !present.includes(name));
    throw new Error(
      `Credencial do Firebase Admin incompleta: falta(m) ${missing.join(", ")}. Defina as três variáveis FIREBASE_ADMIN_* ou use FIREBASE_SERVICE_ACCOUNT_JSON.`
    );
  }
  return {
    kind: "ok",
    config: validate(
      {
        projectId,
        clientEmail,
        privateKey: normalizePrivateKey(privateKeyRaw),
      },
      "FIREBASE_ADMIN_*"
    ),
    source: "fields",
  };
}
