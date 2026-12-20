/**
 * CATCH-1 — the catch, rendered in a DOM: drop anywhere, paste anywhere, the tray instead of the
 * system picker (keyboard: Escape, focus), reduced motion = no flight, and the site's OWN onChange
 * receiving the file (RULE 0 — each site keeps its endpoint and validation).
 * Components are compiled with esbuild (this repo's vitest does not parse .tsx — same approach as
 * answer-feedback-retry.test.ts); jsdom is installed after the build. next/navigation is replaced
 * by a stub whose router.push is recorded.
 * MUTATION CHECK (P1): make CatchInput.handleClick NOT preventDefault → "the grey dialog did not
 * open" goes red; drop the `e.defaultPrevented` guard in CatchStage.onDrop → "left alone" goes red.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { build } from 'esbuild'
import path from 'path'

type Lib = { CatchInput: unknown; catchStore: { reset(): void; get(): { cards: Array<{ from: unknown }> } } }
let lib: Lib | null = null
const push = vi.fn()
let reduce = false

async function load(): Promise<Lib> {
  const out = await build({
    entryPoints: [path.resolve(__dirname, 'index.ts')], bundle: true, write: false, format: 'cjs',
    platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
    alias: { '@': path.resolve(__dirname, '../..') }, logLevel: 'silent',
    plugins: [{ name: 'nav-stub', setup(b) {
      b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'nav', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = { useRouter: () => ({ push: (p) => globalThis.__catchPush(p) }) }', loader: 'js' }))
    } }],
  })
  const { createRequire } = await import('module')
  const req = createRequire(path.resolve(__dirname, '../../../package.json'))
  const mod = { exports: {} as Record<string, unknown> }
  new Function('require', 'module', 'exports', out.outputFiles[0]!.text)(req, mod, mod.exports)
  return mod.exports as unknown as Lib
}
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as unknown as { __catchPush: (p: string) => void }).__catchPush = (p: string) => push(p)

async function dom() {
  if (!lib) lib = await load()
  if (!(globalThis as { document?: unknown }).document) {
    const { JSDOM } = await import('jsdom')
    const d = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true, url: 'https://ariaos.test/dashboard/products' })
    const g = globalThis as Record<string, unknown>
    for (const k of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLTextAreaElement', 'Element', 'Event', 'KeyboardEvent', 'MouseEvent', 'Node', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'File', 'Blob', 'FileReader'])
      g[k] = k === 'window' ? d.window : (d.window as unknown as Record<string, unknown>)[k]
    ;(d.window as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({ matches: reduce && q.includes('reduce'), addEventListener() {}, removeEventListener() {} })
  }
  return lib!
}

let root: { render(e: unknown): void; unmount(): void } | null = null
let act: (fn: () => Promise<void> | void) => Promise<void>
async function mount(el: unknown) {
  const { createRoot } = await import('react-dom/client')
  act = (await import('react-dom/test-utils')).act as unknown as typeof act
  if (!root) { const div = document.createElement('div'); document.body.appendChild(div); root = createRoot(div) as unknown as typeof root }
  await act(async () => { root!.render(el) })
}
async function h() { return (await import('react')).createElement as unknown as (t: unknown, p?: unknown, ...c: unknown[]) => unknown }
const tick = () => new Promise(r => setTimeout(r, 5))

function fireDrop(files: File[], opts: { prevented?: boolean } = {}) {
  const over = new Event('dragover', { bubbles: true, cancelable: true })
  Object.assign(over, { dataTransfer: { types: ['Files'], files: [], dropEffect: 'none' }, clientX: 40, clientY: 50 })
  window.dispatchEvent(over)
  const drop = new Event('drop', { bubbles: true, cancelable: true })
  Object.assign(drop, { dataTransfer: { types: ['Files'], files }, clientX: 40, clientY: 50 })
  if (opts.prevented) drop.preventDefault()
  window.dispatchEvent(drop)
}

beforeEach(async () => { reduce = false; push.mockReset(); const l = await dom(); l.catchStore.reset() })
afterEach(async () => {
  if (root) { const r = root; await act(async () => { r.unmount() }); root = null }
  document.body.innerHTML = ''
  ;(document.activeElement as HTMLElement | null)?.blur?.()
})

const png = () => new File(['x'], 'shelf.png', { type: 'image/png' })

describe('CATCH-1 drop anywhere', () => {
  it('a file dropped on the page reaches the site’s own onChange, and a card appears', async () => {
    const L = await dom(); const c = await h()
    const onChange = vi.fn()
    await mount(c(L.CatchInput, { accept: 'image/*', style: { display: 'none' }, onChange, label: 'Product photo' }))
    await act(async () => { fireDrop([png()]) })
    expect(onChange).toHaveBeenCalledTimes(1)
    const ev = onChange.mock.calls[0][0] as { target: HTMLInputElement }
    expect(ev.target.files?.[0]?.name).toBe('shelf.png')
    expect(document.body.textContent).toContain('shelf.png')
    expect(document.body.textContent).toContain('A shelf photo')
  })

  it('a drop the page already handled (preventDefault) is left alone', async () => {
    const L = await dom(); const c = await h()
    const onChange = vi.fn()
    await mount(c(L.CatchInput, { accept: 'image/*', hidden: true, onChange }))
    await act(async () => { fireDrop([png()], { prevented: true }) })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('a file the input would refuse is NOT handed over — the card says why, in words', async () => {
    const L = await dom(); const c = await h()
    const onChange = vi.fn()
    await mount(c(L.CatchInput, { accept: '.csv', hidden: true, onChange, label: 'Customer CSV' }))
    await act(async () => { fireDrop([png()]) })
    expect(onChange).not.toHaveBeenCalled()
    expect(document.body.textContent).toMatch(/Nothing on this page takes a photo/)
  })

  it('two different homes → Aria asks where (no dialog), then delivers to the one chosen', async () => {
    const L = await dom(); const c = await h()
    const a = vi.fn(); const b = vi.fn()
    await mount(c('div', null,
      c(L.CatchInput, { accept: 'image/*', hidden: true, onChange: a, label: 'Logo' }),
      c(L.CatchInput, { accept: 'image/*', hidden: true, onChange: b, label: 'Cover photo' })))
    await act(async () => { fireDrop([png()]) })
    const btn = Array.from(document.querySelectorAll('button')).find(x => x.textContent === 'Cover photo')!
    expect(btn).toBeTruthy()
    await act(async () => { btn.click() })
    expect(b).toHaveBeenCalledTimes(1)
    expect(a).not.toHaveBeenCalled()
  })
})

describe('CATCH-1 paste anywhere', () => {
  it('a pasted image goes to the input', async () => {
    const L = await dom(); const c = await h()
    const onChange = vi.fn()
    await mount(c(L.CatchInput, { accept: 'image/*', hidden: true, onChange }))
    const e = new Event('paste', { bubbles: true, cancelable: true })
    Object.assign(e, { clipboardData: { files: [png()], getData: () => '' } })
    await act(async () => { window.dispatchEvent(e) })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(e.defaultPrevented).toBe(true)
  })
  it('a pasted table becomes a CSV for a CSV input; typing-field pastes stay typing', async () => {
    const L = await dom(); const c = await h()
    const onChange = vi.fn()
    await mount(c('div', null,
      c('textarea', { id: 'ta' }),
      c(L.CatchInput, { accept: '.csv,text/csv', hidden: true, onChange })))
    const mk = () => { const e = new Event('paste', { bubbles: true, cancelable: true }); Object.assign(e, { clipboardData: { files: [], getData: () => 'Name,Email\nA,a@x.com' } }); return e }
    ;(document.getElementById('ta') as HTMLTextAreaElement).focus()
    await act(async () => { window.dispatchEvent(mk()) })
    expect(onChange).not.toHaveBeenCalled()
    ;(document.activeElement as HTMLElement).blur()
    await act(async () => { window.dispatchEvent(mk()) })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect((onChange.mock.calls[0][0] as { target: HTMLInputElement }).target.files?.[0]?.name).toBe('pasted.csv')
  })
})

describe('CATCH-1 the tray instead of the system picker — keyboard + screen reader', () => {
  it('the site’s own ref.click() opens the tray; Escape closes it and focus returns', async () => {
    const L = await dom(); const c = await h()
    const ref = { current: null as HTMLInputElement | null }
    await mount(c('div', null,
      c('button', { id: 'opener', onClick: () => ref.current?.click() }, 'Upload'),
      c(L.CatchInput, { ref, accept: 'image/*', hidden: true, label: 'Product photo' })))
    const opener = document.getElementById('opener') as HTMLButtonElement
    opener.focus()
    let seen: Event | null = null
    ref.current!.addEventListener('click', e => { seen = e })
    await act(async () => { opener.click() })
    // Read after dispatch: React's handler (at the root) runs after a target-phase listener.
    expect(seen!.defaultPrevented).toBe(true)                          // the grey dialog did not open
    const dlg = document.querySelector('[role="dialog"]')!
    expect(dlg.getAttribute('aria-label')).toBe('Add Product photo')
    expect(document.activeElement?.className).toContain('ac-tile')   // focus moved into the tray
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    await act(async () => { await tick() })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
  it('the tray’s Files tile opens the REAL picker (not prevented)', async () => {
    const L = await dom(); const c = await h()
    const ref = { current: null as HTMLInputElement | null }
    await mount(c(L.CatchInput, { ref, accept: '.csv', hidden: true, label: 'Import CSV' }))
    await act(async () => { ref.current!.click() })
    let seen: Event | null = null
    ref.current!.addEventListener('click', e => { seen = e })
    const files = Array.from(document.querySelectorAll('button.ac-tile')).find(b => b.textContent?.includes('Files')) as HTMLButtonElement
    expect(files).toBeTruthy()
    await act(async () => { files.click() })
    expect(seen).not.toBeNull()
    expect(seen!.defaultPrevented).toBe(false)
  })
  it('a site that showed the raw input gets a labelled, focusable catch pad (no Browse… box)', async () => {
    const L = await dom(); const c = await h()
    await mount(c(L.CatchInput, { accept: '.csv', label: 'Products CSV' }))
    const pad = document.querySelector('button.ac-pad') as HTMLButtonElement
    expect(pad).toBeTruthy()
    expect(pad.getAttribute('aria-label')).toBe('Products CSV')
    const native = document.querySelector('input[type=file]') as HTMLInputElement
    expect(native.tabIndex).toBe(-1)
    expect(native.getAttribute('aria-label')).toBe('Products CSV')
    await act(async () => { pad.click() })
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })
})

describe('CATCH-1 motion', () => {
  it('a drop flies in (state flying) with full motion', async () => {
    const L = await dom(); const c = await h()
    await mount(c(L.CatchInput, { accept: 'image/*', hidden: true }))
    await act(async () => { fireDrop([png()]) })
    expect(document.querySelector('.ac-card')?.getAttribute('data-state')).toBe('flying')
  })
  it('reduced motion: no flight — the card is simply there', async () => {
    const L = await dom(); const c = await h()
    reduce = true
    await mount(c(L.CatchInput, { accept: 'image/*', hidden: true }))
    await act(async () => { fireDrop([png()]) })
    const card = document.querySelector('.ac-card')!
    expect(card.getAttribute('data-state')).not.toBe('flying')
    expect(L.catchStore.get().cards[0].from).toBeNull()
  })
  it('busy → error from the site shows plain words and Retry re-delivers', async () => {
    const L = await dom(); const c = await h()
    const onChange = vi.fn()
    await mount(c(L.CatchInput, { accept: 'image/*', hidden: true, onChange, busy: true }))
    await act(async () => { fireDrop([png()]) })
    await mount(c(L.CatchInput, { accept: 'image/*', hidden: true, onChange, busy: false, error: 'Failed to fetch' }))
    expect(document.body.textContent).toMatch(/connection dropped/)
    const retry = Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Retry')!
    await act(async () => { retry.click() })
    expect(onChange).toHaveBeenCalledTimes(2)
  })
})
