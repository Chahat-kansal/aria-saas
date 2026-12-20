/**
 * ASK-MOBILE-3 (B) — app paths in an answer become tappable links with a friendly label.
 *
 * The model is given the product map (product-map.ts) so it can say WHERE something lives, and it
 * writes the route in brackets: "add your products (/pos/products)". On a phone that printed the
 * raw path as prose. This rewrites ONLY a parenthesised internal route into a markdown link:
 *
 *   "add your products (/pos/products)"  →  "add your products ([open Products](/pos/products))"
 *
 * What it never touches: an existing markdown link `[x](/path)`, fenced or inline code, anything
 * whose first segment is not an app root (so "$40 (/wk)" or "(/s)" stay prose), and any bracket
 * holding more than a bare path — money, allergen and dietary text can never match.
 */
import { PRODUCT_MAP } from './product-map'

/** App roots the product map routes to. A path outside these is not ours to link. */
const APP_ROOTS = new Set(PRODUCT_MAP.map(p => p.route.split('/')[1]).filter(Boolean))

const LABELS = new Map(PRODUCT_MAP.map(p => [p.route, p.feature]))

const PATH = String.raw`\/[a-z][a-z0-9-]*(?:\/[a-z0-9-]+)*\/?`
/** "(/pos/products)" not preceded by "]" (that is already a markdown link's target). */
const PAREN_PATH = new RegExp(String.raw`(?<!\])\(\s*(` + PATH + String.raw`)\s*\)`, 'g')

/**
 * FIX-ROUND-5 P1 — a plain `?key=value` query (lowercase word chars only, e.g. `?guide=set_hours`) is
 * allowed after an app path, so a setup step can land on the exact control. Anything richer —
 * encoded characters, slashes, colons, a fragment — is still not an app path.
 */
const SIMPLE_QUERY = String.raw`(?:\?[a-z0-9_]+=[a-z0-9_-]+(?:&[a-z0-9_]+=[a-z0-9_-]+)*)?`

/** True for a same-origin path under one of the app's own roots (never "//host" or "/api"). */
export function isAppPath(href: string | undefined | null): boolean {
  if (!href || !href.startsWith('/') || href.startsWith('//')) return false
  if (!new RegExp('^' + PATH + SIMPLE_QUERY + '$').test(href)) return false
  return APP_ROOTS.has(href.split('/')[1])
}

/** Product-map name when the route is known; otherwise the last segment, humanised. */
export function appPathLabel(path: string): string {
  const clean = path.replace(/\/$/, '')
  const known = LABELS.get(clean)
  if (known) return known
  const last = clean.split('/').filter(Boolean).pop() ?? ''
  const words = last.replace(/-/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : clean
}

function linkifySegment(s: string): string {
  return s.replace(PAREN_PATH, (whole, path: string) =>
    isAppPath(path) ? `([open ${appPathLabel(path)}](${path.replace(/\/$/, '')}))` : whole)
}

/** Rewrite parenthesised app paths outside code. Idempotent: a rewritten path is a link target. */
export function linkifyAppPaths(markdown: string): string {
  if (!markdown || !markdown.includes('(/')) return markdown
  // split out fenced blocks, then inline code spans; only even (prose) pieces are rewritten
  return markdown.split(/(```[\s\S]*?(?:```|$))/).map((block, i) => i % 2
    ? block
    : block.split(/(`[^`\n]*`)/).map((part, j) => j % 2 ? part : linkifySegment(part)).join(''),
  ).join('')
}
