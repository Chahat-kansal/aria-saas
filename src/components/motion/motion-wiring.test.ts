import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * MICRO-10 — the wiring rail. The components themselves are proven in motion-render.test.ts; this
 * keeps them WIRED where the founder asked for them, so a later edit cannot quietly drop one, and
 * keeps the two safety rules honest:
 *   • hold-to-confirm is an EXTRA step: the typed DELETE MY DATA gate and the money proposal's own
 *     Approve path are still there;
 *   • nothing on the POS terminal's take-payment path holds or waits.
 * MUTATION CHECK (P2): swap ChannelsPanel's Toggle back to a plain button → "01 toggles" goes red.
 */
const src = (p: string) => readFileSync(join(__dirname, '..', '..', '..', p), 'utf8')

const WIRED: Array<[string, string, RegExp]> = [
  ['01 toggles', 'src/components/owner-app/proactive/ChannelsPanel.tsx', /<ToggleSquash /],
  ['01 toggles', 'src/app/dashboard/settings/capabilities/page.tsx', /<ToggleSquash /],
  ['02 hold — delete account', 'src/app/dashboard/settings/page.tsx', /<HoldToConfirm onConfirm=\{\(\) => void deleteAccount\(\)\}/],
  ['04 tab pill — settings tabs', 'src/app/dashboard/settings/page.tsx', /useTabPill<HTMLDivElement>\(tab, 'underline'\)/],
  ['04 tab pill — owner chips', 'src/components/owner-app/DomainChips.tsx', /ref=\{pill\}/],
  ['04 tab pill — owner bottom nav', 'src/components/owner-app/BottomNav.tsx', /ref=\{pill\}/],
  ['05 skeleton — dashboard live tiles', 'src/components/dashboard/MorningCommandCentre.tsx', /<SkeletonHandoff loading=/],
  ['06 progress — data export', 'src/app/dashboard/settings/capabilities/page.tsx', /<ProgressButton [^>]*onRun=\{startExport\}/],
  ['06 progress — download my data', 'src/app/dashboard/settings/page.tsx', /<ProgressButton onRun=\{downloadData\}/],
  ['10 burst — studio favourite', 'src/app/dashboard/studio/page.tsx', /<LiquidBurst active=\{a\.favourite\}/],
  // P3 — Ask
  ['02 hold — money approval', 'src/components/ask-aria-ax/ActionApprovalCard.tsx', /money\.length > 0 \? \([\s\S]{0,400}<HoldToConfirm className="go" onConfirm=\{onApprove\}/],
  ['03 magnetic — Ask send', 'src/components/ask-aria-ax/AskAriaTransition.tsx', /className=\{[^}]*'send2 ready'[^}]*\} ref=\{magnetic\}/],
  ['04 tab pill — Ask rooms', 'src/components/ask-aria-ax/AskAriaTransition.tsx', /<nav className="nav" ref=\{roomPill\}>/],
  ['04 tab pill — Quick/Think', 'src/components/ask-aria-ax/AskAriaTransition.tsx', /aria-label="How hard Aria thinks" ref=\{depthPill\}/],
  ['05 skeleton — Ask answer', 'src/components/ask-aria-ax/AskAriaTransition.tsx', /<SkeletonHandoff loading=\{waiting\}/],
  ['06 progress — refresh document', 'src/components/aria/ArtifactCard.tsx', /<ProgressButton [^>]*onRun=\{\(\) => post\(\{ action: 'refresh' \}, 'refresh'\)\}/],
  ['07 origin — export menu', 'src/components/ask-aria-ax/AskAriaTransition.tsx', /className="ax-export" role="menu" ref=\{originPop\}/],
  ['07 origin — composer @ / suggestions', 'src/components/ask-aria-ax/ComposerAssist.tsx', /ref=\{originPop\} style=\{S\.list\}/],
  ['07 origin — share sheet', 'src/components/aria/SharePanel.tsx', /ref=\{originPop\}/],
  ['08 search — thread search', 'src/components/ask-aria-ax/rooms/ThreadsPanel.tsx', /searchGrow\(searchRef\.current\)/],
  ['08 search — dashboard search', 'src/components/aria/AriaCommandBar.tsx', /searchGrow\(inputRef\.current\)/],
  ['09 tilt — document card', 'src/components/aria/ArtifactCard.tsx', /ref=\{velocityTilt\}/],
  ['09 tilt — recipes', 'src/components/aria/RecipesSheet.tsx', /ref=\{velocityTilt\}/],
  ['09 tilt — skills', 'src/components/aria/SkillPicker.tsx', /ref=\{velocityTilt\}/],
  ['10 burst — 👍', 'src/components/ask-aria-ax/AnswerFeedback.tsx', /👍<LiquidBurst active=\{rating === 'up'\} \/>/],
]

describe('MICRO-10 wiring', () => {
  it.each(WIRED)('%s — %s', (_n, file, re) => {
    expect(src(file)).toMatch(re)
  })

  it('delete account: hold is ADDED to the typed confirmation, never instead of it', () => {
    const s = src('src/app/dashboard/settings/page.tsx')
    expect(s).toContain("if (deleteConfirm !== 'DELETE MY DATA') return")
    expect(s).toMatch(/<HoldToConfirm[\s\S]{0,400}disabled=\{deleting \|\| deleteConfirm !== 'DELETE MY DATA'\}/)
  })

  it('money approval: hold is IN FRONT OF the same onApprove; non-money and propose-only paths unchanged', () => {
    const s = src('src/components/ask-aria-ax/ActionApprovalCard.tsx')
    expect(s).toContain('<button className="go" onClick={onApprove} disabled={busy}>')
    expect(s).toContain('<button className="go" onClick={onSavePlan} disabled={busy}>Save as plan</button>')
  })

  it('the POS terminal does not use hold-to-confirm or any motion wait on the sale path', () => {
    for (const f of ['src/app/pos/(fullscreen)/terminal/page.tsx']) {
      let s = ''
      try { s = src(f) } catch { continue }
      expect(s).not.toMatch(/HoldToConfirm|@\/components\/motion/)
    }
  })
})
