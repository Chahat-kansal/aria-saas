import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * ASK-PARITY-1 — the default Ask Aria surface must USE what the route returns.
 *
 * Vitest here cannot render .tsx, so the logic lives in tested .ts modules and these assertions
 * pin the WIRING: that the surface reads each field and hands it to the shared renderer. Each one
 * names the regression it would catch.
 */
const root = join(__dirname, '..', '..', '..')
const read = (f: string) => readFileSync(join(root, f), 'utf8')
const SURFACE = 'src/components/ask-aria-ax/AskAriaTransition.tsx'

describe('ASK-PARITY-1 P1 — deliverables and downloads reach the default surface', () => {
  const s = read(SURFACE)

  it('a live turn keeps the route’s downloads and deliverable', () => {
    expect(s).toMatch(/downloads:\s*normaliseDownloads\(result\?\.downloads\)/)
    expect(s).toMatch(/deliverable:\s*normaliseDeliverable\(result\?\.deliverable\)/)
  })

  it('both are rendered through the shared components, not a second copy', () => {
    expect(s).toMatch(/<DeliverableToolbar[^>]*deliverable=\{t\.deliverable\}/)
    expect(s).toMatch(/<TurnDownloads[^>]*downloads=\{t\.downloads\}/)
    expect(read('src/app/dashboard/ask-aria/classic/page.tsx')).toMatch(/<TurnDownloads downloads=\{m\.downloads\}/)
    // the toolbar was MOVED out of classic: exactly one definition exists
    expect(read('src/app/dashboard/ask-aria/classic/page.tsx')).not.toMatch(/function DeliverableToolbar\(/)
  })

  it('a reopened thread keeps its files and fetches its stored deliverable', () => {
    expect(s).toMatch(/downloads:\s*recoverStoredDownloads\(m\.role/)
    expect(s).toMatch(/deliverableIds:[^\n]*extractDeliverableIds\(m\.content\)/)
    expect(s).toContain("'/api/aria/deliverables?id=' + encodeURIComponent(id)")
    const route = read('src/app/api/aria/deliverables/route.ts')
    // scoped to the caller's business, never another's
    expect(route).toMatch(/\.eq\('business_id', bid\)\s*\n\s*\.eq\('id', id\)/)
  })
})
