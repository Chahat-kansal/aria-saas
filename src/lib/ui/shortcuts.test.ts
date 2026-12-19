import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SHORTCUTS, SHORTCUT_ROUTES, SHORTCUT_TARGETS, matchShortcut, type ShortcutAction } from './shortcuts'

const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const SHEET = code(read('src/components/dashboard/KeyboardShortcuts.tsx'))
const SHELL = code(read('src/components/dashboard/DashboardShell.tsx'))
const ASK = read('src/components/ask-aria-ax/AskAriaTransition.tsx')

/** Replay a listed key sequence through the matcher, the way KeyboardShortcuts does. */
function press(keys: string[], typing = false): ShortcutAction | null {
  const mod = keys[0] === '⌘/Ctrl'
  if (mod) return matchShortcut({ key: keys[1] === 'K' ? 'k' : keys[1], metaKey: true, typing }, { pendingG: false }).action
  let pendingG = false
  let action: ShortcutAction | null = null
  for (const k of keys) {
    const m = matchShortcut({ key: k, typing }, { pendingG })
    pendingG = m.pendingG
    action = m.action
  }
  return action
}

describe('PARITY-15A phase 2 · every shortcut the sheet lists actually works', () => {
  it('every entry is handled by exactly one of: this matcher, or a named owner file', () => {
    for (const s of SHORTCUTS) {
      expect(Boolean(s.action) !== Boolean(s.owner), s.label).toBe(true)
    }
  })

  it('each matcher-handled entry: its listed keys produce its action', () => {
    for (const s of SHORTCUTS.filter(x => x.action)) {
      expect(press(s.keys), s.label).toBe(s.action)
    }
  })

  it('the sheet component has a branch for every action it can be handed', () => {
    const actions = new Set(SHORTCUTS.map(s => s.action).filter(Boolean) as ShortcutAction[])
    for (const a of actions) expect(SHEET, a).toContain(`case '${a}'`)
  })

  it('each owner-handled entry: the owner file still contains its key check', () => {
    for (const s of SHORTCUTS.filter(x => x.owner)) {
      expect(read(s.owner!.file), `${s.label} → ${s.owner!.file}`).toContain(s.owner!.proof)
    }
  })

  it('single keys never fire while typing — `?` in a question types a question mark', () => {
    expect(press(['?'], true)).toBeNull()
    expect(press(['/'], true)).toBeNull()
    expect(press(['g', 'd'], true)).toBeNull()
  })

  it('⌘/ starts a new chat even from inside the message box', () => {
    expect(matchShortcut({ key: '/', ctrlKey: true, typing: true }, { pendingG: false }).action).toBe('new-chat')
  })

  it('a g followed by an unknown key does nothing and resets', () => {
    const m1 = matchShortcut({ key: 'g', typing: false }, { pendingG: false })
    expect(m1.pendingG).toBe(true)
    const m2 = matchShortcut({ key: 'z', typing: false }, { pendingG: true })
    expect(m2).toEqual({ action: null, pendingG: false })
  })

  it('the g-jumps go to pages that exist', () => {
    for (const href of Object.values(SHORTCUT_ROUTES)) {
      const rel = href === '/dashboard' ? 'src/app/dashboard/page.tsx' : `src/app${href}/page.tsx`
      expect(() => read(rel), href).not.toThrow()
    }
  })

  it('the Ask surface carries the hooks the shortcuts target', () => {
    expect(SHORTCUT_TARGETS.composer).toBe('[data-shortcut="composer"]')
    expect((ASK.match(/data-shortcut="composer"/g) ?? []).length).toBe(2)   // welcome input + working composer
    expect(ASK).toContain('data-shortcut="new-chat"')
  })

  it('it is mounted — a sheet nothing renders is a sheet nobody sees', () => {
    expect(SHELL).toContain('<KeyboardShortcuts />')
    expect(SHEET).toContain("window.addEventListener('keydown', onKey)")
  })
})
