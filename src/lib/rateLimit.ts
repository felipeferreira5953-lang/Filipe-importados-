// Freio de tentativas (rate limit) em memória — SÓ SERVIDOR.
//
// Limite honesto: na Vercel cada instância tem a própria memória,
// então isto é um freio por instância, não um limite global. Ele
// desacelera enumeração de código de pedido e spam de checkout
// vindos de um mesmo IP, mas não substitui um limite de verdade
// (ex.: Upstash/Cloudflare) nem as regras fechadas do Firestore.

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 5000;

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "desconhecido";
  return req.headers.get("x-real-ip") || "desconhecido";
}

/** true se pode seguir; false se passou do limite na janela. */
export function allowRequest(
  key: string,
  limit: number,
  windowMs: number
): boolean {
  const now = Date.now();
  // Limpeza preguiçosa p/ o mapa não crescer sem fim.
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, v] of buckets) {
      if (v.resetAt <= now) buckets.delete(k);
    }
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}
