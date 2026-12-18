// SCAM-QW1 / QW5 (19 Dec 2026) — look-alike domain detection. Pure, deterministic, no network.
//
// Used by the "pause before you pay" checker (links in a pasted message) and by the supplier
// bank-change card (sender domain vs the supplier's known domain). A look-alike is a host that
// imitates a known domain without being it: commbank-secure.top, c0mmbank.com.au, xn--… (IDN),
// supplier-co.net when the supplier is supplierco.com.au.
//
// It never says a domain is SAFE. `official` only means "this is the brand's real domain" — the
// message around it can still be a scam (a real link inside a fake request).

export interface KnownBrand {
  name: string
  /** Real registrable domains. A host equal to one, or a subdomain of one, is official. */
  domains: string[]
  /** Distinctive tokens. ≥5 chars match anywhere in the de-obfuscated host; shorter ones match
   *  only as a whole label or a hyphen-separated part, so "anz" never matches "anzac". */
  tokens: string[]
}

// Brands Australian owners are most often impersonated as (report: bank, ATO/myGov, delivery-app,
// toll and parcel lures). Domains are the brands' public sites.
export const AU_BRANDS: KnownBrand[] = [
  { name: 'CommBank', domains: ['commbank.com.au', 'netbank.com.au', 'cba.com.au'], tokens: ['commbank', 'netbank'] },
  { name: 'Westpac', domains: ['westpac.com.au'], tokens: ['westpac'] },
  { name: 'ANZ', domains: ['anz.com.au', 'anz.com'], tokens: ['anz'] },
  { name: 'NAB', domains: ['nab.com.au'], tokens: ['nab'] },
  { name: 'Bendigo Bank', domains: ['bendigobank.com.au'], tokens: ['bendigo'] },
  { name: 'St.George', domains: ['stgeorge.com.au'], tokens: ['stgeorge'] },
  { name: 'ATO', domains: ['ato.gov.au'], tokens: ['ato'] },
  { name: 'myGov', domains: ['my.gov.au'], tokens: ['mygov'] },
  { name: 'Services Australia', domains: ['servicesaustralia.gov.au'], tokens: ['servicesaustralia', 'centrelink', 'medicare'] },
  { name: 'Australia Post', domains: ['auspost.com.au'], tokens: ['auspost'] },
  { name: 'Linkt', domains: ['linkt.com.au'], tokens: ['linkt'] },
  { name: 'PayPal', domains: ['paypal.com', 'paypal.com.au'], tokens: ['paypal'] },
  { name: 'Apple', domains: ['apple.com', 'icloud.com'], tokens: ['appleid', 'icloud'] },
  { name: 'Microsoft', domains: ['microsoft.com', 'office.com', 'live.com', 'outlook.com'], tokens: ['microsoft', 'office365'] },
  { name: 'DoorDash', domains: ['doordash.com'], tokens: ['doordash'] },
  { name: 'Uber Eats', domains: ['ubereats.com', 'uber.com'], tokens: ['ubereats'] },
  { name: 'Xero', domains: ['xero.com'], tokens: ['xero'] },
  { name: 'Square', domains: ['squareup.com', 'square.site'], tokens: ['squareup'] },
  { name: 'Amazon', domains: ['amazon.com.au', 'amazon.com'], tokens: ['amazon'] },
]

/** Public email providers — a supplier "domain" on one of these says nothing about the supplier. */
export const FREE_MAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'live.com.au', 'yahoo.com',
  'yahoo.com.au', 'icloud.com', 'me.com', 'bigpond.com', 'bigpond.net.au', 'optusnet.com.au', 'aol.com',
  'proton.me', 'protonmail.com', 'outlook.com.au', 'hotmail.com.au',
])

export const URL_SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'rb.gy', 'is.gd', 'cutt.ly', 'ow.ly', 'shorturl.at', 'tiny.cc', 's.id'])
// Cheap TLDs heavily used for throwaway phishing sites. A weak signal on its own, never decisive.
export const RISKY_TLDS = new Set(['top', 'xyz', 'click', 'link', 'live', 'info', 'shop', 'online', 'site', 'icu', 'cc', 'buzz', 'rest', 'cfd', 'sbs', 'vip'])

const MULTI_SUFFIXES = ['com.au', 'net.au', 'org.au', 'gov.au', 'edu.au', 'asn.au', 'id.au', 'co.uk', 'co.nz', 'com.br', 'co.in']

export function normaliseHost(host: string): string {
  return String(host ?? '').toLowerCase().trim().replace(/^www\./, '').replace(/\.$/, '')
}

/** example.com.au from shop.example.com.au; example.com from a.b.example.com. */
export function registrableDomain(host: string): string {
  const h = normaliseHost(host)
  const parts = h.split('.').filter(Boolean)
  if (parts.length <= 2) return h
  const last2 = parts.slice(-2).join('.')
  if (MULTI_SUFFIXES.includes(last2)) return parts.slice(-3).join('.')
  return last2
}

/** The name part of the registrable domain: "example" for example.com.au. */
export function registrableLabel(host: string): string {
  return registrableDomain(host).split('.')[0] ?? ''
}

export function domainOfEmail(email: string | null | undefined): string | null {
  const m = /@([^\s@>]+)\s*>?\s*$/.exec(String(email ?? '').trim())
  return m ? normaliseHost(m[1]) : null
}

export function isIpHost(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')
}

/** Undo the usual character swaps: 0→o, 1/!→l, 3→e, 5→s, rn→m, vv→w; drop hyphens and dots. */
export function skeleton(s: string): string {
  return s.toLowerCase()
    .replace(/rn/g, 'm').replace(/vv/g, 'w')
    .replace(/0/g, 'o').replace(/[1!|]/g, 'l').replace(/3/g, 'e').replace(/5/g, 's').replace(/4/g, 'a')
    .replace(/[-_.]/g, '')
}

export function editDistance(a: string, b: string): number {
  if (a === b) return 0
  const m = a.length, n = b.length
  if (!m) return n
  if (!n) return m
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[n]
}

function isOfficial(host: string, domains: string[]): boolean {
  const h = normaliseHost(host)
  return domains.some(d => h === d || h.endsWith('.' + d))
}

export type LookalikeReason = 'punycode' | 'brand_token' | 'near_spelling' | 'government_imitation'

export interface LookalikeHit {
  host: string
  imitates: string
  reason: LookalikeReason
}

export interface HostAssessment {
  host: string
  official: string | null
  lookalikes: LookalikeHit[]
  ipAddress: boolean
  shortener: boolean
  riskyTld: boolean
}

function tokenHit(host: string, token: string): boolean {
  const labels = host.split('.')
  if (token.length >= 5) return skeleton(host).includes(token)
  // Short tokens: whole label or a hyphen-part, after undoing swaps (so "4nz-login" still hits).
  return labels.some(l => skeleton(l) === token || l.split('-').some(p => skeleton(p) === token))
}

/**
 * Assess one host against the AU brand list plus any `known` domains (e.g. the business's own
 * supplier domains). A host that IS a known domain is official and never a look-alike of it.
 */
export function assessHost(rawHost: string, known: Array<{ name: string; domain: string }> = []): HostAssessment {
  const host = normaliseHost(rawHost)
  const out: HostAssessment = {
    host, official: null, lookalikes: [], ipAddress: isIpHost(host),
    shortener: URL_SHORTENERS.has(host), riskyTld: RISKY_TLDS.has(host.split('.').pop() ?? ''),
  }
  if (!host || out.ipAddress) return out

  const brands: KnownBrand[] = [
    ...AU_BRANDS,
    ...known.filter(k => k.domain && !FREE_MAIL_DOMAINS.has(normaliseHost(k.domain))).map(k => {
      const d = registrableDomain(k.domain)
      const label = registrableLabel(d)
      return { name: k.name, domains: [d], tokens: label.length >= 5 ? [skeleton(label)] : [] }
    }),
  ]

  for (const b of brands) {
    if (isOfficial(host, b.domains)) { out.official = b.name; return out }
  }

  if (host.split('.').some(l => l.startsWith('xn--'))) {
    out.lookalikes.push({ host, imitates: 'a familiar name (uses look-alike characters)', reason: 'punycode' })
  }
  if (/(^|[.-])(gov|mygov|ato)([.-]|$)/.test(host) && !host.endsWith('.gov.au')) {
    out.lookalikes.push({ host, imitates: 'an Australian government site (real ones end in .gov.au)', reason: 'government_imitation' })
  }
  const label = skeleton(registrableLabel(host))
  for (const b of brands) {
    if (out.lookalikes.some(l => l.imitates === b.name)) continue
    if (b.tokens.some(t => tokenHit(host, t))) {
      out.lookalikes.push({ host, imitates: b.name, reason: 'brand_token' })
      continue
    }
    for (const d of b.domains) {
      const real = skeleton(registrableLabel(d))
      if (real.length < 5 || label.length < 4) continue
      const dist = editDistance(label, real)
      if (dist > 0 && dist <= (real.length >= 8 ? 2 : 1)) {
        out.lookalikes.push({ host, imitates: b.name, reason: 'near_spelling' })
        break
      }
    }
  }
  return out
}
