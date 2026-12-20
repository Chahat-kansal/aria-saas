import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'

/**
 * CATCH-1 P2 — the rail. No page in Aria renders a raw `<input type="file">` any more: every one
 * goes through <CatchInput> (src/components/catch), which keeps the site's own input, ref,
 * onChange and endpoint, and adds the tray / drop-anywhere / paste / card.
 * The only raw file inputs allowed are inside src/components/catch itself (the native input under
 * the hood, and the tray's phone-camera fallback). A new upload UI that adds a raw input goes red.
 * MUTATION CHECK (P2): put back one raw `<input type="file"` in a page → this test goes red.
 */
const SRC = path.resolve(__dirname, '../..')

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p, out) } else if (/\.tsx$/.test(e.name)) out.push(p)
  }
  return out
}

describe('CATCH-1 sweep — no 1950s file boxes left', () => {
  const files = walk(SRC)
  it('no raw <input type="file"> outside src/components/catch', () => {
    const left = files
      .filter(f => !f.includes(path.join('components', 'catch')))
      .filter(f => /<input\b(?:[^>]|=>)*?type=["']file["']/.test(fs.readFileSync(f, 'utf8')))
      .map(f => path.relative(SRC, f))
    expect(left).toEqual([])
  })
  it('every swapped site still names what it takes (label) — 39 inputs across 32 files', () => {
    let n = 0; let unlabeled: string[] = []
    const sites = new Set<string>()
    for (const f of files) {
      if (f.includes(path.join('components', 'catch')) || f.includes(path.join('app', 'dev', 'catch'))) continue
      const s = fs.readFileSync(f, 'utf8')
      const tags = s.match(/<CatchInput\b[\s\S]*?\/>/g) ?? []
      if (tags.length) sites.add(f)
      n += tags.length
      unlabeled = unlabeled.concat(tags.filter(t => !/\blabel=/.test(t)).map(() => path.relative(SRC, f)))
    }
    expect(unlabeled).toEqual([])
    expect(n).toBeGreaterThanOrEqual(39)
    expect(sites.size).toBeGreaterThanOrEqual(32)
  })
})
