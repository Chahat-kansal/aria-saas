import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  SEALED_FRAME_SANDBOX, SEALED_FRAME_SANDBOX_INTERACTIVE, SEALED_FRAME_SHIM, sealHtml,
} from './sealed-frame'

// LIVE-REPAIR-1 — no frame that runs generated HTML may share Aria's origin.
//
// The behaviour itself is proven in a real browser by `npm run check:seal`
// (scripts/seal-attack-check.ts): with scripts AND same-origin a hostile page read the owner's
// storage and sent the owner's cookie; sealed, it could do neither.
// This file is the cheap rail that runs on every push so the three frames cannot drift back.
//
// MUTATION CHECK: put `sandbox="allow-scripts allow-same-origin allow-forms allow-modals"` back
// on the iframe in src/components/project/ProjectBuilder.tsx and the sweep below goes red.

const SRC = path.resolve(__dirname, '../../..', 'src')

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(tsx|ts)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p)
  }
  return out
}

describe('sealed frame — the constants', () => {
  it('never grant same-origin', () => {
    expect(SEALED_FRAME_SANDBOX).not.toContain('allow-same-origin')
    expect(SEALED_FRAME_SANDBOX_INTERACTIVE).not.toContain('allow-same-origin')
  })
  it('still let scripts run, so generated pages keep working', () => {
    expect(SEALED_FRAME_SANDBOX.split(' ')).toContain('allow-scripts')
    expect(SEALED_FRAME_SANDBOX_INTERACTIVE.split(' ')).toEqual(
      expect.arrayContaining(['allow-scripts', 'allow-forms', 'allow-modals']))
  })
  it('never let the frame navigate the top window or open popups', () => {
    for (const s of [SEALED_FRAME_SANDBOX, SEALED_FRAME_SANDBOX_INTERACTIVE]) {
      expect(s).not.toContain('allow-top-navigation')
      expect(s).not.toContain('allow-popups')
    }
  })
})

describe('sealHtml — the storage stand-in', () => {
  it('goes straight after <head>, ahead of the page\'s own scripts', () => {
    const out = sealHtml('<!DOCTYPE html><html><head><script>localStorage.getItem("a")</script></head><body></body></html>')
    expect(out.indexOf(SEALED_FRAME_SHIM)).toBe(out.indexOf('<head>') + '<head>'.length)
    expect(out.indexOf(SEALED_FRAME_SHIM)).toBeLessThan(out.indexOf('localStorage.getItem("a")'))
  })
  it('goes first when the page has no <head>', () => {
    expect(sealHtml('<p>hi</p>').startsWith(SEALED_FRAME_SHIM)).toBe(true)
  })
  it('is added once, however many times it is applied', () => {
    const once = sealHtml('<html><head></head><body></body></html>')
    expect(sealHtml(once)).toBe(once)
  })
  it('leaves the page itself untouched', () => {
    const page = '<html><head><title>x</title></head><body><h1>Menu</h1></body></html>'
    expect(sealHtml(page).replace(SEALED_FRAME_SHIM, '')).toBe(page)
  })
})

describe('sweep — no frame in src grants scripts and same-origin together', () => {
  const files = walk(SRC)

  it('finds the source tree', () => {
    expect(files.length).toBeGreaterThan(500)
  })

  it('has no sandbox value carrying both allow-scripts and allow-same-origin', () => {
    const offenders: string[] = []
    for (const f of files) {
      if (f.endsWith(path.join('security', 'sealed-frame.ts'))) continue
      const lines = fs.readFileSync(f, 'utf8').split('\n')
      lines.forEach((l, i) => {
        if (/sandbox/i.test(l) && l.includes('allow-scripts') && l.includes('allow-same-origin')) {
          offenders.push(path.relative(SRC, f) + ':' + (i + 1))
        }
      })
    }
    expect(offenders).toEqual([])
  })

  it('the three frames that were open now use the shared constants', () => {
    const must: [string, string][] = [
      ['components/project/ProjectBuilder.tsx', 'SEALED_FRAME_SANDBOX_INTERACTIVE'],
      ['components/aria/BlockRenderer.tsx', 'sandbox={SEALED_FRAME_SANDBOX}'],
      ['components/dashboard/BlockRenderer.tsx', 'sandbox={SEALED_FRAME_SANDBOX}'],
    ]
    for (const [rel, needle] of must) {
      const text = fs.readFileSync(path.join(SRC, rel), 'utf8')
      expect(text, rel).toContain(needle)
      expect(text, rel).toContain('sealHtml(')
    }
  })
})
