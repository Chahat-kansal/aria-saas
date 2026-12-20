import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'fs'
import path from 'path'
import { decideFabState, rectsIntersect, samplePoints } from './fab-dodge'

// FIX-ROUND-4B Phase 1 — phone audit rows 24, 31, 59, N17. The floating 🧠 / A buttons still covered
// Website chat's colour field, the Scheduled reports empty state and Customer hub links' help text, and
// Ask Aria's rooms pill sat over the conversation header. The general rule: on a phone the buttons tuck
// aside whenever they would cover something (FabDodge), so a new page cannot reintroduce the overlap.
//
// MUTATION CHECKS (recorded in docs/aria/RUN-FIX-ROUND-4B.md):
//  - make decideFabState ignore `covering` → "tucks when it would cover content" red
//  - remove <FabDodge /> from AriaBrainPanel → "both floating buttons mount the dodge" red
//  - delete the `body[data-fab-state="tucked"] .aria-fab-talk` rule → "globals.css tucks" red
//  - drop `white-space:nowrap` from the Ask rooms pill phone rule → "Ask rooms pill" red

const root = path.join(__dirname, '../../')
const read = (p: string) => readFileSync(path.join(root, p), 'utf8')

describe('decideFabState', () => {
  const base = { phone: true, inputFocused: false, scrolling: false, covering: false }
  it('shows when nothing is underneath', () => expect(decideFabState(base)).toBe('shown'))
  it('tucks when it would cover content', () => expect(decideFabState({ ...base, covering: true })).toBe('tucked'))
  it('tucks while the page scrolls', () => expect(decideFabState({ ...base, scrolling: true })).toBe('tucked'))
  it('hides while a field has focus (keyboard up)', () =>
    expect(decideFabState({ ...base, inputFocused: true, covering: true })).toBe('hidden'))
  it('never changes desktop', () =>
    expect(decideFabState({ phone: false, inputFocused: true, scrolling: true, covering: true })).toBe('shown'))
})

describe('geometry', () => {
  const fab = { left: 444, right: 488, top: 780, bottom: 824 } // the 44px Talk button at 500×900
  it('detects the Website chat colour field under the button', () => {
    const hexField = { left: 297, right: 445, top: 779, bottom: 817 } // audit3 website-chat-fab.jpg
    expect(rectsIntersect(fab, hexField)).toBe(true)
  })
  it('does not flag content that only sits beside it', () => {
    expect(rectsIntersect(fab, { left: 24, right: 440, top: 780, bottom: 824 })).toBe(false)
  })
  it('samples the centre and four corners', () => {
    const pts = samplePoints(fab)
    expect(pts).toHaveLength(5)
    expect(pts[0]).toEqual([466, 802])
  })
})

describe('the dodge is wired everywhere the buttons render', () => {
  it('both floating buttons mount the dodge', () => {
    expect(read('components/AriaFloatingButton.tsx')).toMatch(/<FabDodge \/>/)
    expect(read('components/aria/AriaBrainPanel.tsx')).toMatch(/<FabDodge \/>/)
  })
  it('globals.css tucks and hides both buttons on a phone only', () => {
    const css = read('app/globals.css')
    const phone = css.slice(css.indexOf('@media (max-width: 640px)', css.indexOf('FIX-MOBILE-2 (20 Dec 2026)')))
    for (const sel of [
      'body[data-fab-state="tucked"] .aria-fab-talk',
      'body[data-fab-state="tucked"] .aria-fab-brain',
      'body[data-fab-state="hidden"] .aria-fab-talk',
    ]) expect(phone).toContain(sel)
  })
})

// Rail: every owner page that pins its own control to the bottom-right corner (where the floating
// buttons live) must mark it `m-bottom-bar`, so the buttons lift above it. Centred toasts are exempt:
// they sit between the gutters, and the dodge tucks the buttons if a toast's text reaches them.
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx$/.test(f)) out.push(p)
  }
  return out
}

describe('rail — bottom-right fixed controls on owner pages', () => {
  it('every bottom-right pinned control is marked m-bottom-bar', () => {
    const offenders: string[] = []
    for (const file of walk(path.join(root, 'app/dashboard'))) {
      const src = readFileSync(file, 'utf8')
      for (const line of src.split('\n')) {
        const tw = /className="[^"]*\bfixed\b[^"]*\bbottom-\d+[^"]*\bright-\d+/.test(line)
        const inline = /position:\s*'fixed'[^}]*\bbottom:\s*\d+[^}]*\bright:\s*\d+/.test(line)
        if (!(tw || inline)) continue
        if (/m-bottom-bar|aria-avatar-float/.test(line)) continue
        // slow-day's "copied" toast: bottom-right, transient, and tucked by the dodge when shown.
        if (/zIndex:\s*9999/.test(line) && /slow-day/.test(file)) continue
        offenders.push(path.relative(root, file) + ': ' + line.trim().slice(0, 100))
      }
    }
    expect(offenders).toEqual([])
  })
})

describe('Ask Aria rooms pill on a phone (audit N17)', () => {
  it('keeps one line and stays above the conversation', () => {
    const css = read('styles/ask-aria-transition.css')
    const block = css.slice(css.indexOf('FIX-ROUND-4B Phase 1'))
    expect(block).toMatch(/\.ax-surface \.nav a\{[^}]*white-space:nowrap/)
    expect(block).toMatch(/\.ax-surface \.nav\{[^}]*flex-wrap:nowrap/)
    // pill top + (4px pad + 8px link pad ×2 + ~20px line) + 4px pad must clear the stage's 88px top padding
    const top = Number(block.match(/\.ax-surface \.nav\{[^}]*top:(\d+)px/)?.[1])
    expect(top + 4 + 8 * 2 + 20 + 4).toBeLessThan(88)
  })
})
