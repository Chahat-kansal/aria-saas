// LOGIN-HOTFIX (19 Dec 2026) — which Redis the rate limiter uses.
//
// The original Upstash database (UPSTASH_REDIS_REST_*) stopped resolving on 18 Dec 2026, so every
// rate-limited route — including the login guard — failed CLOSED with "Too many attempts". The
// founder connected a new Upstash database through Vercel Storage, which provisions the KV_REST_API_*
// names. Prefer those when present (they are the live database); fall back to the original names.
export function resolveRedisEnv(env: Record<string, string | undefined> = process.env): { url: string; token: string } | null {
  if (env.KV_REST_API_URL && env.KV_REST_API_TOKEN) return { url: env.KV_REST_API_URL, token: env.KV_REST_API_TOKEN }
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) return { url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN }
  return null
}
