import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'fs'
import path from 'path'

// FIX-ROUND-7 P2 — phone audit 5, V3 (and row 50, Audit checks). Staff, Integrations, Invoices, Audit
// checks, SEO, Missed demand, Churn, Reorder, Variance, Wholesale, Finance, Sharing, Receipt scan, Website
// chat and Profile rendered in the browser's default serif. Two causes, one class of bug:
//   1. tailwind `font-sans` (on <body>) was `var(--font-sora), sans-serif` and --font-sora is defined
//      nowhere. A var() with no fallback that does not resolve makes the WHOLE declaration invalid, so
//      the generic after it never applied and <body> inherited the UA serif.
//   2. inline `fontFamily: 'var(--font-ui)'` on owner pages: --font-ui is only defined under /pos.
// Plus stacks whose only generic family sat INSIDE the var() fallback — next/font defines --font-body
// with no generic, so once the variable exists that fallback list is never read.
//
// RAIL: every font stack in src (CSS, inline styles, the tailwind theme) must end in a generic family
// OUTSIDE any var(), and every var() in a stack must carry a fallback. Design faces are unchanged.
// Exempt: reels edit-spec data (`fontFamily: 'Inter'` is a stored font NAME for the video renderer, not
// a CSS stack). MUTATION CHECK (RUN-FIX-ROUND-7.md): put `var(--font-sora)` back in tailwind → red.

const GENERIC = /(^|,)\s*(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|inherit|initial|unset|revert)\s*(?:!important)?\s*$/i
const ALL_GENERIC = /^(inherit|initial|unset|revert)$/i

/** Remove every var(...) (nested parens aware); report whether any var() lacked a fallback. */
function stripVars(v: string): { rest: string; bareVar: boolean } {
  let out = ''; let bareVar = false
  for (let i = 0; i < v.length; i++) {
    if (v.startsWith('var(', i)) {
      let depth = 0; let j = i + 3; let comma = false
      for (; j < v.length; j++) {
        if (v[j] === '(') depth++
        else if (v[j] === ')') { depth--; if (depth === 0) break }
        else if (v[j] === ',' && depth === 1) comma = true
      }
      if (!comma) bareVar = true
      out += 'VAR'; i = j
    } else out += v[i]
  }
  return { rest: out, bareVar }
}

function stackProblem(value: string): string | null {
  const v = value.trim().replace(/;$/, '')
  if (!v || v.includes('${')) return null
  if (ALL_GENERIC.test(v)) return null
  const { rest, bareVar } = stripVars(v)
  if (bareVar) return 'var() without a fallback'
  if (!GENERIC.test(rest.trim())) return 'no generic family outside var()'
  return null
}

const root = path.join(__dirname, '../../..')
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(tsx?|css)$/.test(f) && !/\.test\./.test(f)) out.push(p)
  }
  return out
}
const FACES = 'Inter|Outfit|Manrope|Cormorant|Fraunces|Instrument Serif|Georgia|JetBrains Mono|DM Sans|Sora|Playfair Display'
const EXEMPT = [/components\/reels\/TimelineEditor\.tsx$/, /lib\/reels\/sanitize-edit-spec\.ts$/]

describe('stackProblem', () => {
  it('flags the shipped body bug', () => expect(stackProblem('var(--font-sora), sans-serif')).toBe('var() without a fallback'))
  it('flags a generic hidden inside the var fallback', () =>
    expect(stackProblem("var(--font-body, 'Outfit', system-ui, sans-serif)")).toBe('no generic family outside var()'))
  it('passes the fixed body stack', () => expect(stackProblem("var(--font-body, 'Outfit'), system-ui, sans-serif")).toBeNull())
  it('passes plain stacks', () => expect(stackProblem("'JetBrains Mono', monospace")).toBeNull())
  it('flags a bare face', () => expect(stackProblem("'Inter'")).toBe('no generic family outside var()'))
})

describe('rail — every font stack has a generic family (V3)', () => {
  it('src has no stack that can fall to the browser serif', () => {
    const off: string[] = []
    for (const file of walk(path.join(root, 'src'))) {
      if (EXEMPT.some(r => r.test(file))) continue
      const lines = readFileSync(file, 'utf8').split('\n')
      lines.forEach((l, i) => {
        const re = /fontFamily\s*[:=]\s*(?:\{\s*)?(['"`])((?:(?!\1).)*)\1|font-family\s*:\s*([^;}`]+?)\s*(?:[;}`]|$)/g
        let m: RegExpExecArray | null
        while ((m = re.exec(l))) {
          let v = (m[2] ?? m[3] ?? '')
          if (m[3] !== undefined && /^['"].*['"]\s*\+?\s*$/.test(v)) continue // string concatenation fragments
          v = v.replace(/\\?"\s*>.*$/, '').replace(/\\"/g, '"') // an HTML style="" inside a JS string ends at the quote
          const p = stackProblem(v)
          if (p) off.push(`${path.relative(root, file)}:${i + 1}: ${p}: ${v}`)
        }
        // Font constants (`const DISPLAY = "var(--font-display, …)"`, `FB = "…"`) feed fontFamily by name.
        const cre = new RegExp(`\\b[A-Za-z_]\\w*\\s*=\\s*(['"])((?:var\\(--font|'?(?:${FACES})\\b)(?:(?!\\1).)*)\\1`, 'g')
        while ((m = cre.exec(l))) {
          if (/fontFamily\s*=\s*$/.test(l.slice(0, m.index + m[0].indexOf(m[1])))) continue // JSX attr: handled above
          const p = stackProblem(m[2])
          if (p) off.push(`${path.relative(root, file)}:${i + 1}: ${p}: ${m[2]}`)
        }
      })
    }
    expect(off).toEqual([])
  })
  it('the tailwind theme stacks resolve', () => {
    const tw = readFileSync(path.join(root, 'tailwind.config.js'), 'utf8')
    const m = tw.match(/fontFamily:\s*\{([^}]*)\}/)
    expect(m).toBeTruthy()
    for (const arr of m![1].matchAll(/\[([^\]]*)\]/g)) {
      const parts = arr[1].split(/'\s*,\s*'/).map(s => s.replace(/^'|'$/g, '').trim())
      expect(stackProblem(parts.join(', ')), parts.join(', ')).toBeNull()
    }
  })
})
