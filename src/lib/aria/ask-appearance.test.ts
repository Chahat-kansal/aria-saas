// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ASK_APPEARANCE_BOOT, readAskAppearance, writeAskAppearance } from './ask-appearance'

const jar = { v: '' }; let store: Record<string, string> = {}; let attr: string | null
const visit = (host: string) => {
  store = {}; attr = null
  vi.stubGlobal('window', { location: { hostname: host, protocol: 'https:' }, localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v } } })
  vi.stubGlobal('localStorage', (globalThis as unknown as { window: { localStorage: Storage } }).window.localStorage)
  vi.stubGlobal('document', { documentElement: { setAttribute: (k: string) => { attr = k } }, get cookie() { return jar.v }, set cookie(c: string) { if (/domain=ariaos\.site/.test(c)) jar.v = 'x=1; ' + c.split(';')[0] } })
}
beforeEach(() => { jar.v = '' })

describe('the choice of dark mode outlives the page', () => {
  it('chosen on www, kept on the bare address, and painted before Ask loads', () => {
    visit('www.ariaos.site'); writeAskAppearance('dark')
    visit('ariaos.site')
    expect(readAskAppearance()).toBe('dark')
    new Function(ASK_APPEARANCE_BOOT)()
    expect(attr).toBe('data-ax-dark')
  })
  it('switching back to light sticks too', () => {
    visit('www.ariaos.site'); writeAskAppearance('dark'); writeAskAppearance('light')
    expect(readAskAppearance()).toBe('light'); new Function(ASK_APPEARANCE_BOOT)(); expect(attr).toBeNull()
  })
  it('leaving Ask never switches it off', () => {
    expect(readFileSync(join(__dirname, '../../components/ask-aria-ax/AskAriaTransition.tsx'), 'utf8')).not.toMatch(/clearAskAppearance|removeAttribute\(.*ax-dark/)
  })
})
describe('approving from the list', () => {
  const src = readFileSync(join(__dirname, '../../app/api/aria/actions/[id]/route.ts'), 'utf8')
  it('writes only columns aria_actions has', () => {
    for (const c of ['reviewed_at', 'completed_at', 'actual_impact', 'outcome_status', 'outcome_notes']) expect(src).not.toMatch(new RegExp('update\\.' + c + '|EDITABLE_FIELDS = [^\\n]*' + c))
  })
})
