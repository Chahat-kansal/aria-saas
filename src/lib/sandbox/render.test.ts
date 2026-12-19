import { describe, it, expect, vi } from 'vitest'
import { renderHtmlInSandbox, renderScript, isPdf, isPng, injectLedger } from './render'
import type { SandboxHandle } from './runner'
import type { StorageBucketLike } from './storage'

// BRAIN-7 PHASE 4 — the render adapter with the SDK mocked. The real path is
// scripts/sandbox-smoke.ts, run on Vercel with credentials.

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const ON = { ARIA_SANDBOX: '1' }
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(32)])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)])

function fakeVm(out: Record<string, Buffer | null>, stdout = 'RENDER_OK\n') {
  const writes: { path: string; content: string | Uint8Array; mode?: number }[] = []
  const cmds: Record<string, unknown>[] = []
  const h: SandboxHandle = {
    mkDir: async () => {},
    writeFiles: async (f) => { writes.push(...f) },
    runCommand: async (p) => { cmds.push(p as Record<string, unknown>); return { exitCode: 0, stdout: async () => stdout, stderr: async () => '' } },
    readFileToBuffer: async ({ path }) => out[path.split('/').pop() as string] ?? null,
    stop: async () => ({}),
  }
  const create = vi.fn(async (p: Record<string, unknown>) => { void p; return h })
  return { writes, cmds, create }
}

const deps = (create: (p: Record<string, unknown>) => Promise<SandboxHandle>) => ({ env: ON, createSandbox: create, log: async () => true })

describe('renderHtmlInSandbox', () => {
  it('writes html, options, ledger and the render script, runs it, returns verified PDF + PNG', async () => {
    const vm = fakeVm({ 'page.pdf': PDF, 'page.png': PNG })
    const r = await renderHtmlInSandbox({
      businessId: BID, html: '<h1>Hi</h1>',
      ledger: [{ key: 'rev_7d', value: 100, unit: 'AUD', source: 'getRevenueSnapshot' }],
    }, deps(vm.create))
    expect(r.status).toBe('ok')
    expect(isPdf(r.pdf)).toBe(true); expect(isPng(r.png)).toBe(true)
    const paths = vm.writes.map((w) => w.path)
    expect(paths).toEqual(expect.arrayContaining([
      '/vercel/sandbox/job/in/ledger.json', '/vercel/sandbox/job/in/page.html', '/vercel/sandbox/job/in/render.json', '/vercel/sandbox/job/render.cjs',
    ]))
    expect(vm.cmds[0]).toMatchObject({ cmd: 'node', args: ['render.cjs'], cwd: '/vercel/sandbox/job' })
    expect(vm.create.mock.calls[0][0]).toMatchObject({ networkPolicy: 'deny-all', persistent: false })
  })

  it('a non-PDF output is a failure, not a document', async () => {
    const vm = fakeVm({ 'page.pdf': Buffer.from('<html>oops</html>'), 'page.png': PNG })
    const r = await renderHtmlInSandbox({ businessId: BID, html: '<p>x</p>' }, deps(vm.create))
    expect(r.status).toBe('failed'); expect(r.error).toMatch(/not a PDF/); expect(r.pdf).toBeNull()
  })
  it('a non-PNG screenshot is a failure', async () => {
    const vm = fakeVm({ 'page.pdf': PDF, 'page.png': Buffer.from('nope-nope-nope') })
    const r = await renderHtmlInSandbox({ businessId: BID, html: '<p>x</p>' }, deps(vm.create))
    expect(r.status).toBe('failed'); expect(r.error).toMatch(/not a PNG/)
  })
  it('exit 0 without RENDER_OK is a failure', async () => {
    const vm = fakeVm({ 'page.pdf': PDF, 'page.png': PNG }, '')
    const r = await renderHtmlInSandbox({ businessId: BID, html: '<p>x</p>' }, deps(vm.create))
    expect(r.status).toBe('failed'); expect(r.error).toMatch(/RENDER_OK/)
  })
  it('a bad ledger is rejected before any VM is created', async () => {
    const vm = fakeVm({})
    const r = await renderHtmlInSandbox({ businessId: BID, html: '<p>x</p>', ledger: [{ key: 'x', value: NaN, source: 's' }] }, deps(vm.create))
    expect(r.status).toBe('rejected'); expect(vm.create).not.toHaveBeenCalled()
  })
  it('disabled → disabled, no VM', async () => {
    const vm = fakeVm({})
    const r = await renderHtmlInSandbox({ businessId: BID, html: '<p>x</p>' }, { createSandbox: vm.create, env: {}, log: async () => true })
    expect(r.status).toBe('disabled'); expect(vm.create).not.toHaveBeenCalled()
  })
  it('store:true saves both outputs privately and returns owner-checked app paths', async () => {
    const vm = fakeVm({ 'page.pdf': PDF, 'page.png': PNG })
    const uploads: string[] = []
    const storage = (_b: string): StorageBucketLike => ({
      upload: async (p) => { uploads.push(p); return { error: null } },
      createSignedUrl: async () => ({ data: null, error: null }),
    })
    const r = await renderHtmlInSandbox({ businessId: BID, html: '<p>x</p>', store: true }, { ...deps(vm.create), storage })
    expect(r.status).toBe('ok')
    expect(uploads).toEqual([`sandbox/${BID}/${r.runId}/page.pdf`, `sandbox/${BID}/${r.runId}/page.png`])
    expect(r.saved.map((s) => s.appPath)).toEqual([`/api/aria/sandbox-output/${r.runId}/page.pdf`, `/api/aria/sandbox-output/${r.runId}/page.png`])
  })
})

describe('render script', () => {
  it('blocks every non-local request and exposes the ledger read-only', () => {
    const s = renderScript()
    expect(s).toContain('setRequestInterception(true)')
    expect(s).toContain('r.abort()')
    expect(s).toContain('const injectLedger = function injectLedger(')
    expect(s).toContain('injectLedger(html, ledger)')
    expect(s).toContain('document.fonts.ready')
    expect(s).toContain('RENDER_OK')
  })
  // window.ledger was first wired via evaluateOnNewDocument, which Chrome does NOT run for
  // setContent — a real Chrome run rendered the page without the figure. Now injected into <head>.
  it('injectLedger puts a frozen window.ledger first in <head>, after doctype, or at the start', () => {
    const L = { figures: { rev_7d: { value: 1 } } }
    const a = injectLedger('<!doctype html><html><head><title>t</title></head><body></body></html>', L)
    expect(a.indexOf('Object.defineProperty(window, "ledger"')).toBeLessThan(a.indexOf('<title>'))
    expect(a.indexOf('<head>')).toBeLessThan(a.indexOf('<script>'))
    const b = injectLedger('<!DOCTYPE html><body>x</body>', L)
    expect(b.startsWith('<!DOCTYPE html><script>')).toBe(true)
    expect(injectLedger('<p>x</p>', L).startsWith('<script>')).toBe(true)
    expect(injectLedger('<p>x</p>', null)).toBe('<p>x</p>')
  })
  it('injectLedger escapes < so a figure cannot close the script tag', () => {
    const out = injectLedger('<head></head>', { figures: { note: { value: '</script><img src=x onerror=alert(1)>' } } })
    expect(out.match(/<\/script>/g)).toHaveLength(1)
    expect(out).toContain('\\u003c/script>')
  })
  it('injectLedger runs and yields a readable, frozen ledger', () => {
    const html = injectLedger('<head></head>', { figures: { rev_7d: { value: 42 } } })
    const js = (html.match(/<script>([\s\S]*?)<\/script>/) as RegExpMatchArray)[1]
    const win: Record<string, unknown> = {}
    new Function('window', js)(win)
    const l = win.ledger as { figures: { rev_7d: { value: number } } }
    expect(l.figures.rev_7d.value).toBe(42)
    expect(Object.isFrozen(l)).toBe(true)
  })
  it('magic-byte checks', () => {
    expect(isPdf(PDF)).toBe(true); expect(isPdf(PNG)).toBe(false); expect(isPng(PNG)).toBe(true); expect(isPng(null)).toBe(false)
  })
})
