import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

// FIX-ROUND-3B Phase 3 — phone audit rows 23, 31, 59: the floating 🧠 / A buttons covered
// "Preview widget" on Website chat, and the audit-log records table ran off the right edge.
//
// MUTATION CHECKS (each recorded in docs/aria/RUN-FIX-ROUND-3B.md):
//  - delete the `body:has(.m-bottom-bar) .aria-fab-talk` rule in globals.css → "lifts the Talk button" red
//  - drop `m-bottom-bar` from website-chat's preview wrapper → "Website chat marks its preview control" red
//  - delete `data-label="IP Address"` in audit-log/page.tsx → "audit-log cells are labelled" red

const root = path.join(__dirname, '../../')
const css = readFileSync(path.join(root, 'app/globals.css'), 'utf8')
const phone = css.slice(css.indexOf('@media (max-width: 640px)', css.indexOf('FIX-MOBILE-2 (20 Dec 2026)')))

function bottomPx(selector: string): number | null {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = phone.match(new RegExp(esc + '\\s*\\{[^}]*?bottom:\\s*calc\\((\\d+)px'))
  return m ? Number(m[1]) : null
}

describe('floating buttons clear a page’s bottom control on a phone', () => {
  // website-chat's preview control: Tailwind bottom-6 (24px) + a py-2 text-xs button (~34px tall).
  const PREVIEW_TOP = 24 + 34

  it('lifts the Talk button above a marked bottom bar', () => {
    const talk = bottomPx('body:has(.m-bottom-bar) .aria-fab-talk')
    expect(talk).not.toBeNull()
    expect(talk!).toBeGreaterThanOrEqual(PREVIEW_TOP + 8)
  })

  it('stacks the 🧠 button above the lifted Talk button (44px) without overlap', () => {
    const talk = bottomPx('body:has(.m-bottom-bar) .aria-fab-talk')!
    const brain = bottomPx('body:has(.m-bottom-bar) .aria-fab-brain')
    expect(brain).not.toBeNull()
    expect(brain!).toBeGreaterThanOrEqual(talk + 44 + 4)
  })

  it('Website chat marks its preview control as a bottom bar', () => {
    const page = readFileSync(path.join(root, 'app/dashboard/website-chat/page.tsx'), 'utf8')
    // FIX-ROUND-8 P4: the className became a template (it adds `m-float-dodge` while the preview is closed);
    // still a bottom bar — assertion rewritten to the new shape, not removed.
    expect(page).toMatch(/className=\{`m-bottom-bar \$\{previewOpen \? '' : 'm-float-dodge '\}fixed bottom-6 right-6/)
  })

  it('audit-log cells are labelled for the phone card layout, in header order', () => {
    const page = readFileSync(path.join(root, 'app/dashboard/settings/audit-log/page.tsx'), 'utf8')
    expect(page).toContain('m-table-scroll m-table-cards')
    const headers = page.match(/\{\[('Timestamp'[^\]]*)\]\.map\(h =>/)?.[1]
    expect(headers).toBeTruthy()
    const cols = headers!.split(',').map(h => h.trim().replace(/'/g, ''))
    const labels = [...page.matchAll(/<td data-label="([^"]+)"/g)].map(m => m[1])
    expect(labels).toEqual(cols)
  })
})
