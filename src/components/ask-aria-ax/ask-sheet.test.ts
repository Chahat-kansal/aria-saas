import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// GAPS-1 (B8) — the Ask header scrolls sideways on a phone, so a menu positioned inside it is clipped.
// Rendered at 375 / 412 / 1280 in Chromium when written (docs/aria/RUN-GAPS-1.md); this keeps it that way.
const read = (p: string) => readFileSync(p, 'utf8')
describe('header menus are sheets, not popovers inside the scrolling header', () => {
  it('Export and Voice open in AskSheet, and AskSheet leaves the header', () => {
    expect(read('src/components/ask-aria-ax/AskAriaTransition.tsx')).toMatch(/\{exportOpen && \(\s*<AskSheet/)
    const voice = read('src/components/voice/VoiceSettings.tsx')
    expect(voice).toMatch(/\{open && \([\s\S]{0,200}<AskSheet/)
    expect(voice).not.toMatch(/position: 'absolute'/)
    expect(read('src/components/ask-aria-ax/AskSheet.tsx')).toMatch(/createPortal\([\s\S]*document\.body\)/)
  })
  it('the owner app has a door in the menu, in Ask and back again', () => {
    expect(read('src/components/dashboard/Sidebar.tsx')).toMatch(/href: '\/owner'/)
    expect(read('src/components/ask-aria-ax/AskAriaTransition.tsx')).toMatch(/href="\/owner"/)
    expect(read('src/components/owner-app/Header.tsx')).toMatch(/href="\/dashboard"/)
  })
})
