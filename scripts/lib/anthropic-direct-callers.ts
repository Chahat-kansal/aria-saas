/**
 * BRAIN-SUBSTRATE-A P1 (BRAIN-0) — WHO TALKS TO ANTHROPIC WITHOUT GOING THROUGH THE GATEWAY.
 *
 * A file-level census, read from the TREE (not from a diff, and not from a hand-kept list):
 * every non-test source file outside the two gateway homes that reaches Anthropic directly —
 *
 *   · constructs the SDK client            (the `Anthropic` class with `new`)
 *   · calls the Messages API on a client   messages → create / stream / batches
 *   · calls the REST API by hand           a string containing `api.anthropic.com`
 *
 * ⚠️ WHY THIS EXISTS BESIDE THE W1 ALLOW-LIST (`scripts/canon-rail-guard.ts`). That rail counts the
 * ENTRIES OF A LIST and scans only NEW DIFF LINES for four SDK patterns. Measured 20 Dec 2026, it
 * cannot see a raw `fetch('https://api.anthropic.com/...')`: two files do exactly that
 * (`src/app/api/aria/sync-reviews/route.ts`, `src/lib/aria-batch.ts`) and neither is on the list.
 * This census reads the whole tree, so a caller the list has never heard of is still counted.
 *
 * Comments are stripped first (string-aware, so the `//` inside 'https://api.anthropic.com' is not
 * mistaken for a comment), so a file that merely DESCRIBES the pattern is not counted as using it.
 * The gateway's own homes are exempt by path: they are where these calls are supposed to live.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

export const GATEWAY_HOMES = ['src/lib/ai/', 'src/lib/aria/providers/'] as const

export const DIRECT_CALL_PATTERNS: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: 'sdk-constructor', re: /\bnew\s+Anthropic\s*\(/ },
  { name: 'messages.create', re: /\.messages\.create\s*\(/ },
  { name: 'messages.stream', re: /\.messages\.stream\s*\(/ },
  { name: 'messages.batches', re: /\.messages\.batches\./ },
  { name: 'raw-rest', re: /api\.anthropic\.com/ },
]

/** Remove // and /* *\/ comments without touching string or template-literal contents. */
export function stripComments(src: string): string {
  let out = ''
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src[i]
    const d = src[i + 1]
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') i++
      continue
    }
    if (c === '/' && d === '*') {
      i += 2
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++
      i += 2
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      const q = c
      out += c
      i++
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') { out += src[i] + (src[i + 1] ?? ''); i += 2; continue }
        if (q !== '`' && src[i] === '\n') break // unterminated ordinary string — stop at the line end
        out += src[i]
        i++
      }
      if (i < n) { out += src[i]; i++ }
      continue
    }
    out += c
    i++
  }
  return out
}

/** Which direct-call patterns this source text uses, after comment stripping. */
export function directCallPatternsIn(src: string): string[] {
  const code = stripComments(src)
  return DIRECT_CALL_PATTERNS.filter(p => p.re.test(code)).map(p => p.name)
}

export function isCountedPath(rel: string): boolean {
  if (!/\.(ts|tsx)$/.test(rel)) return false
  if (/\.(test|spec)\.tsx?$/.test(rel)) return false
  if (rel.endsWith('.d.ts')) return false
  return !GATEWAY_HOMES.some(h => rel.startsWith(h))
}

function walk(dir: string, acc: string[]): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, acc)
    else acc.push(p)
  }
  return acc
}

export interface DirectCaller { file: string; patterns: string[] }

/** Every file under `<root>/src` that calls Anthropic directly, sorted by path. */
export function scanDirectAnthropicCallers(root: string): DirectCaller[] {
  const out: DirectCaller[] = []
  for (const abs of walk(join(root, 'src'), [])) {
    const rel = relative(root, abs).split(sep).join('/')
    if (!isCountedPath(rel)) continue
    const patterns = directCallPatternsIn(readFileSync(abs, 'utf8'))
    if (patterns.length > 0) out.push({ file: rel, patterns })
  }
  return out.sort((a, b) => a.file.localeCompare(b.file))
}
