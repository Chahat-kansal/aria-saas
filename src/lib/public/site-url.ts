/**
 * EXTERNAL-1 — the address printed on QR codes, copied links and embed code. ariaos.site (no www) answers
 * every request with a redirect to www: a link survives that, a cross-site browser call does not, so the
 * www form is the only one handed out.
 */
export const PUBLIC_ORIGIN = 'https://www.ariaos.site'

export function publicOrigin(raw: string | null | undefined = process.env.NEXT_PUBLIC_APP_URL): string {
  const base = (raw ?? '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\//.test(base)) return PUBLIC_ORIGIN
  return /^https?:\/\/ariaos\.site$/i.test(base) ? PUBLIC_ORIGIN : base
}
