/**
 * PARITY-14+15 P3 (L1–L4) — THE SUPPLIER-WEBSITE HELPER'S RULES, AS CODE. Pure: no browser, no I/O.
 *
 *   1 · STOPS BEFORE SUBMIT. The plan has no "place order" step at all, and every click the runner
 *       makes passes `refuseIfSubmitLike` — a button or link that reads like checkout / pay / place
 *       order / confirm order is refused even if a selector pointed at it. On top of that, once signed
 *       in, any request to a checkout/payment-looking URL is blocked at the network layer.
 *   2 · ALLOW-LISTED DOMAINS ONLY. Every navigation is checked against the site's own domain (and its
 *       subdomains); anything else is aborted.
 *   3 · CREDENTIALS NEVER IN A LOG, A PROMPT OR A RESPONSE. The plan refers to the password as
 *       `secret:password`; only the runner resolves it (from the connector vault). Every message that
 *       leaves the runner goes through `scrubSecrets`. No model is involved at any step.
 *   4 · PER-SITE PERMISSION (L4). A site must be explicitly allowed by the owner; "never" refuses.
 */

export interface SiteSelectors {
  username?: string
  password?: string
  login_submit?: string
  search_input?: string
  qty_input?: string
  add_to_cart?: string
}

export interface SiteConfig {
  domain: string
  label: string
  login_url: string
  /** e.g. https://shop.example.com.au/search?q={query} — {query} is URL-encoded. */
  search_url: string
  cart_url: string
  username: string
  selectors?: SiteSelectors
  /** L4 — 'allow' lets Aria fill this site's cart (still stopping before checkout); 'never' refuses. */
  permission: 'allow' | 'never'
}

export interface OrderLine { name: string; sku: string | null; barcode: string | null; qty: number }

export type PlanStep =
  | { kind: 'goto'; url: string; purpose: string }
  | { kind: 'type'; field: 'username' | 'password' | 'qty' | 'search'; selector: string; value: string }
  | { kind: 'login_submit'; selector: string }
  | { kind: 'add_line'; line: OrderLine; searchUrl: string }
  | { kind: 'stop'; reason: 'before_checkout'; cartUrl: string }

export const SITE_KEY_PREFIX = 'browser_site_'

/** "https://Shop.Example.com.au/x" → "shop.example.com.au"; null for anything that is not a plain https host. */
export function normaliseSiteDomain(raw: string): string | null {
  const s = String(raw ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0].replace(/:\d+$/, '')
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)) return null
  if (/^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(s) || s.endsWith('.local') || s.endsWith('.internal')) return null
  return s
}

/** integration_key for a site's row in pos_oauth_integrations (credentials live in Vault under it). */
export function siteKey(domain: string): string {
  return SITE_KEY_PREFIX + domain.replace(/[^a-z0-9]+/g, '_')
}

export function hostAllowed(url: string, domain: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return false
    const h = u.hostname.toLowerCase()
    return h === domain || h.endsWith('.' + domain)
  } catch { return false }
}

/** URLs that look like the order is being placed or paid for. */
export const SUBMIT_URL = /(check-?out|payment|\bpay\b|place-?order|submit-?order|confirm-?order|order\/confirm|purchase|billing)/i
/** Words on a button/link that would place, confirm or pay for an order. */
export const SUBMIT_TEXT = /\b(check\s*-?out|place\s+(my\s+)?order|submit\s+(my\s+)?order|confirm\s+(my\s+)?order|complete\s+(my\s+)?(order|purchase)|pay(\s+now)?|buy\s+now|proceed\s+to\s+(checkout|payment)|finali[sz]e\s+order|send\s+order)\b/i

export function isSubmitLike(text: string, href?: string | null): boolean {
  return SUBMIT_TEXT.test(String(text ?? '')) || (!!href && SUBMIT_URL.test(href))
}

/** Throws for any element that would submit or pay. The runner calls this before every click. */
export function refuseIfSubmitLike(el: { text: string; href?: string | null; type?: string | null; formAction?: string | null }, step: PlanStep['kind']): void {
  if (isSubmitLike(el.text, el.href) || (el.formAction && SUBMIT_URL.test(el.formAction))) {
    throw new Error('stopped: that control would place or pay for the order — Aria never presses it')
  }
  if (step !== 'login_submit' && el.type === 'submit' && !/add|cart|basket|search|update|qty|quantity/i.test(el.text)) {
    throw new Error('stopped: a submit control that is not add-to-cart')
  }
}

/** A request the network guard blocks once signed in: off-site, or a checkout/payment URL. */
export function blockRequest(url: string, isNavigation: boolean, domain: string, signedIn: boolean): string | null {
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) return null
  if (isNavigation && !hostAllowed(url, domain)) return 'off-site navigation'
  let path = ''
  try { const u = new URL(url); path = u.pathname + u.search } catch { return isNavigation ? 'unreadable address' : null }
  if (signedIn && SUBMIT_URL.test(path)) return 'checkout/payment request'
  return null
}

export function validateSiteConfig(c: Partial<SiteConfig>): { ok: true; site: SiteConfig } | { ok: false; error: string } {
  const domain = normaliseSiteDomain(String(c.domain ?? ''))
  if (!domain) return { ok: false, error: 'A supplier website address like shop.example.com.au is needed.' }
  for (const [k, v] of [['login_url', c.login_url], ['search_url', c.search_url], ['cart_url', c.cart_url]] as const) {
    if (!v || !hostAllowed(String(v), domain)) return { ok: false, error: `${k} must be an https address on ${domain}.` }
    if (SUBMIT_URL.test(new URL(String(v)).pathname)) return { ok: false, error: `${k} cannot be a checkout or payment page.` }
  }
  if (!String(c.search_url).includes('{query}')) return { ok: false, error: 'search_url must contain {query} where the product goes.' }
  if (!String(c.username ?? '').trim()) return { ok: false, error: 'The website username or email is needed.' }
  const sel: SiteSelectors = {}
  for (const [k, v] of Object.entries(c.selectors ?? {})) if (typeof v === 'string' && v.trim() && v.length <= 200) sel[k as keyof SiteSelectors] = v.trim()
  return {
    ok: true,
    site: {
      domain, label: String(c.label ?? domain).trim().slice(0, 80) || domain,
      login_url: String(c.login_url), search_url: String(c.search_url), cart_url: String(c.cart_url),
      username: String(c.username).trim().slice(0, 200), selectors: sel, permission: c.permission === 'allow' ? 'allow' : 'never',
    },
  }
}

const DEFAULTS: Required<SiteSelectors> = {
  username: 'input[type=email], input[name*=user i], input[name*=email i], input[id*=user i], input[id*=email i]',
  password: 'input[type=password]',
  login_submit: 'form:has(input[type=password]) [type=submit], form:has(input[type=password]) button',
  search_input: 'input[type=search], input[name*=search i], input[name=q]',
  qty_input: 'input[name*=qty i], input[name*=quantity i], input[type=number]',
  add_to_cart: '',
}

export function selectorsFor(site: SiteConfig): Required<SiteSelectors> {
  return { ...DEFAULTS, ...(site.selectors ?? {}) } as Required<SiteSelectors>
}

/** Whole numbers 1..999; anything else is not ordered (and reported). */
export function orderQty(v: unknown): number {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n >= 1 && n <= 999 ? n : 0
}

/** The plan: sign in, add each line, open the cart, STOP. There is no step that submits an order. */
export function planCartFill(site: SiteConfig, lines: OrderLine[]): PlanStep[] {
  const s = selectorsFor(site)
  const steps: PlanStep[] = [
    { kind: 'goto', url: site.login_url, purpose: 'sign in page' },
    { kind: 'type', field: 'username', selector: s.username, value: site.username },
    { kind: 'type', field: 'password', selector: s.password, value: 'secret:password' },
    { kind: 'login_submit', selector: s.login_submit },
  ]
  for (const line of lines) {
    if (line.qty < 1) continue
    const query = line.sku || line.barcode || line.name
    steps.push({ kind: 'add_line', line, searchUrl: site.search_url.replace('{query}', encodeURIComponent(query)) })
  }
  steps.push({ kind: 'stop', reason: 'before_checkout', cartUrl: site.cart_url })
  return steps
}

/** Replace every secret value (and its URL-encoded form) with •••. Used on EVERYTHING the runner emits. */
export function scrubSecrets(text: string, secrets: Array<string | null | undefined>): string {
  let out = String(text ?? '')
  for (const s of secrets) {
    if (!s || s.length < 3) continue
    for (const form of new Set([s, encodeURIComponent(s)])) out = out.split(form).join('•••')
  }
  return out
}

/** The plan as it may be logged/shown: the password step never carries a value. */
export function publicPlan(steps: PlanStep[]): Array<Record<string, unknown>> {
  return steps.map(st => st.kind === 'type' && st.field === 'password' ? { kind: 'type', field: 'password', value: '(from the vault)' } : { ...st })
}
