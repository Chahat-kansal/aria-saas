import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseMotionPref, REDUCED_MOTION_CSS, FOCUS_RING_CSS, MOTION_ATTR } from './motion-pref'

/**
 * PARITY-15A PHASE 3 — accessibility on the Ask surfaces and the dashboard shell.
 *
 * The test environment is node (no DOM), so these assert the WIRING in the source the browser runs:
 * each attribute or handler below is the whole of one behaviour, and each was absent before this
 * phase. The mutation check for the phase removes one and shows the matching assertion go red.
 */
const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const ASK = code(read('src/components/ask-aria-ax/AskAriaTransition.tsx'))
const SHELL = code(read('src/components/dashboard/DashboardShell.tsx'))
const THREADS = code(read('src/components/ask-aria-ax/rooms/ThreadsPanel.tsx'))
const AVATAR = code(read('src/components/ask-aria-ax/AriaAvatarMount.tsx'))
const BAR = code(read('src/components/aria/AriaCommandBar.tsx'))
const SHEET = code(read('src/components/dashboard/KeyboardShortcuts.tsx'))

describe('live regions — a screen reader hears Aria answer', () => {
  it('the conversation is a polite log, held busy while a reply streams (announced once, not per token)', () => {
    const flow = ASK.slice(ASK.indexOf('className="flow"'), ASK.indexOf('className="flow"') + 400)
    expect(flow).toContain('role="log"')
    expect(flow).toContain('aria-live="polite"')
    expect(flow).toContain('aria-busy={isBusy}')
  })
  it('the palette announces its result count and loading state', () => {
    expect(BAR).toMatch(/role="status" aria-live="polite"/)
    expect(BAR).toContain("'Aria is thinking…'")
  })
  it('thread search status and errors are announced', () => {
    expect(THREADS).toContain('role="alert"')
    expect(THREADS).toMatch(/role="status">Searching…/)
  })
})

describe('focus management — open moves focus in, close gives it back', () => {
  it('Threads panel: focus to search on open, Esc closes, focus returns to the opener', () => {
    expect(THREADS).toContain('searchRef.current?.focus()')
    expect(THREADS).toMatch(/e\.key === 'Escape' && !renaming/)
    expect(THREADS).toContain('if (el.isConnected) el.focus()')
  })
  it('palette: focus returns to where it was', () => {
    expect(BAR).toContain('returnFocusRef.current = document.activeElement')
    expect(BAR).toContain('role="dialog" aria-modal="true"')
  })
  it('shortcut sheet: focus moves in, Tab is kept inside, focus returns', () => {
    expect(SHEET).toContain('closeRef.current?.focus()')
    expect(SHEET).toContain('onKeyDown={trapTab}')
    expect(SHEET).toContain('if (el.isConnected) el.focus()')
  })
  it('mobile nav: closed panel is inert, open moves focus in, close returns it to the menu button', () => {
    expect(SHELL).toContain("panel.setAttribute('inert', '')")
    expect(SHELL).toContain('hamburgerRef.current?.focus()')
    expect(SHELL).toContain('aria-expanded={mobileOpen}')
  })
  it('a skip link jumps past the sidebar to the main region', () => {
    expect(SHELL).toContain('href="#main-content"')
    expect(SHELL).toContain('id="main-content"')
  })
})

describe('visible focus rings and reduced motion', () => {
  it('the shell injects the focus-ring and reduced-motion CSS under .aria-shell', () => {
    expect(SHELL).toContain('className="aria-shell ')
    expect(SHELL).toContain('+ REDUCED_MOTION_CSS + FOCUS_RING_CSS')
    expect(FOCUS_RING_CSS).toContain('.aria-shell :is(a,button,')
    expect(FOCUS_RING_CSS).toContain('):focus-visible{outline:2px solid #7FB897')
    expect(FOCUS_RING_CSS).toContain('.bigask:focus-within')
  })
  it('honours the OS setting AND Aria’s own switch', () => {
    expect(REDUCED_MOTION_CSS).toContain('@media (prefers-reduced-motion: reduce)')
    expect(REDUCED_MOTION_CSS).toContain(`html[${MOTION_ATTR}="reduced"] .aria-shell *`)
    expect(SHELL).toContain('applyMotionPref(readMotionPref())')
  })
  it('the switch is real: only "on" is on, it is in the sheet, and the avatar obeys it', () => {
    expect(parseMotionPref('on')).toBe(true)
    for (const v of [null, undefined, '', 'true', 'ON', 'off']) expect(parseMotionPref(v as string | null)).toBe(false)
    expect(SHEET).toContain('role="switch"')
    expect(SHEET).toContain('writeMotionPref(next)')
    expect(AVATAR).toMatch(/if \(still\) return <div className="fallback"/)
    expect(AVATAR).toContain('window.addEventListener(MOTION_PREF_EVENT, sync)')
  })
})
