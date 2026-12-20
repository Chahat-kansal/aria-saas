// FIX-SECURITY-LEFTOVERS-1 P7 — two rails for the bug classes FIX-AUTHZ-SWEEP-1 found by hand.
//
// The predicates live in src/ so a TEST CAN CALL THEM on fixtures as well as on the real route tree
// (same reason as route-input-rule.ts). Both are deliberately pattern rails, not proofs: they catch the
// exact shapes that shipped, under the names this repo uses. A guard that claims more than it checks is
// worse than a narrow one — what they do NOT catch is written next to each.
//
// ── RAIL 1 — an OAuth `state` must never be built from a business id alone ─────────────────────────
// A bare (or merely salted-with-the-clock) business id as `state` binds nothing: an attacker finishes
// the OAuth dance with THEIR account and sends a signed-in owner the callback URL (OAuth login-CSRF).
// A state that names a business must come from signOAuthState() / issueOAuthState(), or carry
// randomBytes()/randomUUID() entropy that the callback matches against a stored copy.
// Scope: files that build an OAuth URL (redirect_uri / OAuthUrl( / authorize / oauth). Sinks:
// `searchParams.set|append('state', …)`, `?state=`/`&state=` concatenation or template, `state: …`
// and shorthand `state,` object keys, and `auth_state_token: …`. An identifier is resolved through its
// `const|let x = …` definition in the same file (two hops). NOT caught: a state built in a helper in
// another file and passed in — the helper is then the thing to rail.
//
// ── RAIL 2 — the three caller-supplied-business_id bug shapes need an ownership check ────────────────
//   (a) `<supplied id> ?? getBid(…)`                     — the supplied id wins, the fallback is safe
//   (b) `.eq(x ? 'id' : 'user_id', …)`                   — a supplied id switches the lookup to `id`
//   (c) `business_id ?? <record>.business_id`            — a supplied id overrides the record's own
// Every handler (function / exported method) containing one must also contain a recognised ownership
// check (OWNERSHIP_GUARD — the sweep's own list). NOT caught: a guard applied to the WRONG variable in
// the same handler; the sweep's honest limit, now the rail's.

export const OWNERSHIP_GUARD =
  /userCanUseBusiness|verifyBusinessAccess|verifyBusinessOwnership|ownsBusiness|requireOwner|verifyOwnership|eq\(\s*['"]user_id['"]\s*,\s*(user|authUser|u)\??\.id|getLoyaltyMembership|getLoyaltyIdentity|getCommunityMember|isAdminEmail|requireAdmin|verifyCron|CRON_SECRET|hasValidKioskSession|getCxSession|redeemOAuthState|resolveMembership|verifySupplier|verifyStaff|staffSession|requireSection/

export const AUTHZ_SHAPES: Record<'supplied_or_getbid' | 'id_or_user_id_ternary' | 'supplied_or_record_bid', RegExp> = {
  supplied_or_getbid:
    /(searchParams\.get\(\s*['"](business_id|businessId)['"]\s*\)|\b(body|json|payload)\??\.(business_id|businessId)|\brequested\w*|\bbusiness_id\b|\bbusinessId\b)\s*\?\?\s*(await\s+)?getBid\(/,
  id_or_user_id_ternary: /\.eq\(\s*[\w.]+\s*\?\s*['"]id['"]\s*:\s*['"]user_id['"]/,
  supplied_or_record_bid: /\b(business_id|businessId)\s*\?\?\s*[a-zA-Z_]\w*\.(business_id|businessId)\b/,
}

const HANDLER_START =
  /^(export\s+)?(async\s+)?function\s+\w+|^export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\s*=/

/** Removes block comments and whole-line `//` comments (a commented-out shape is not a shape). */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ''))
    .split('\n')
    .map(line => (/^\s*\/\//.test(line) ? '' : line))
    .join('\n')
}

export interface ShapeViolation { shape: keyof typeof AUTHZ_SHAPES; line: number }

/** Every handler that carries one of the three shapes and no recognised ownership check. */
export function findAuthzShapeViolations(source: string): ShapeViolation[] {
  const lines = stripComments(source).split('\n')
  const starts: number[] = []
  lines.forEach((l, i) => { if (HANDLER_START.test(l)) starts.push(i) })
  if (starts[0] !== 0) starts.unshift(0) // module scope before the first handler
  starts.push(lines.length)
  const out: ShapeViolation[] = []
  for (let k = 0; k < starts.length - 1; k++) {
    const seg = lines.slice(starts[k], starts[k + 1]).join('\n')
    if (OWNERSHIP_GUARD.test(seg)) continue
    for (const [shape, re] of Object.entries(AUTHZ_SHAPES) as Array<[keyof typeof AUTHZ_SHAPES, RegExp]>) {
      if (re.test(seg)) out.push({ shape, line: starts[k] + 1 })
    }
  }
  return out
}

const OAUTH_FILE = /redirect_uri|redirectUri|OAuthUrl\(|\/authorize|oauth/i
const NAMES_A_BUSINESS = /\b(business_?id|businessId|bid|biz(?:\.id)?|ownedBiz\.id|requestedBid)\b/
const UNGUESSABLE = /signOAuthState\(|issueOAuthState\(|randomBytes\(|randomUUID\(/
const SINKS: RegExp[] = [
  /searchParams\.(?:set|append)\(\s*['"]state['"]\s*,\s*(.+)$/,
  /[?&]state=['"`]\s*\+\s*(.+)$/,
  /[?&]state=\$\{(.+?)\}/,
  /^\s*state\s*:\s*([^,]+?)\s*(?:,|$)/,
  /^\s*(state)\s*,?\s*$/,
  /\bauth_state_token\s*:\s*([^,]+?)\s*(?:,|$)/,
]

export interface StateSink { line: number; expr: string; resolved: string }

/** Every place an OAuth-building file sends or stores a `state`, with its definition resolved. */
export function findOAuthStateSinks(source: string): StateSink[] {
  const clean = stripComments(source)
  if (!OAUTH_FILE.test(clean)) return []
  const lines = clean.split('\n')
  const defs = new Map<string, string>()
  for (const l of lines) {
    const m = /\b(?:const|let)\s+(\w+)\s*=\s*(.+)$/.exec(l)
    if (m && !defs.has(m[1])) defs.set(m[1], m[2])
  }
  const resolve = (expr: string): string => {
    let e = expr.trim()
    for (let hop = 0; hop < 2; hop++) {
      const id = /^(?:encodeURIComponent\()?\s*(\w+)\s*\)?\s*\)?[;,]?$/.exec(e)?.[1]
      if (!id || !defs.has(id)) break
      e = defs.get(id) as string
    }
    return e
  }
  const out: StateSink[] = []
  lines.forEach((l, i) => {
    for (const re of SINKS) {
      const m = re.exec(l)
      if (m) { out.push({ line: i + 1, expr: m[1], resolved: resolve(m[1]) }); break }
    }
  })
  return out
}

/** Sinks whose state names a business but has no signature and no random component. */
export function findBareBusinessOAuthState(source: string): StateSink[] {
  return findOAuthStateSinks(source).filter(s => NAMES_A_BUSINESS.test(s.resolved) && !UNGUESSABLE.test(s.resolved))
}
