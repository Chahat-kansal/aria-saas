/**
 * LIVE-REPAIR-1 — a REAL-BROWSER attack test for frames that show generated HTML.
 *
 *   npx tsx scripts/seal-attack-check.ts
 *
 * What it does: starts a throwaway local site that plays the part of Aria (it holds an "owner
 * session" in localStorage and in a cookie), then loads a hostile page inside a frame four ways —
 * blob: URL and srcdoc, each with the SEALED sandbox and with the LEGACY sandbox the three frames
 * used to carry. The hostile page tries to (1) read the owner's storage, (2) send the owner's
 * cookie to an API, (3) read the parent document, and separately checks that (4) its own storage
 * calls still work and (5) it can still post a message to the parent.
 *
 * Three states, like check:live: ✓ passed · ✗ failed (expected vs seen) · ⊘ could not check.
 * A run that checked nothing exits NON-ZERO. The LEGACY runs are the mutation check: they MUST
 * leak, otherwise this script proves nothing.
 *
 * Not in the pre-push hook: it needs a Chrome/Chromium binary.
 */
import http from 'node:http'
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import { chromium } from 'playwright'
import {
  SEALED_FRAME_SANDBOX, SEALED_FRAME_SANDBOX_INTERACTIVE, sealHtml,
} from '../src/lib/security/sealed-frame'

const LEGACY_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-modals'
const SECRET = 'OWNER-SESSION-SECRET'

type Result = {
  parentStorage: string; parentDocument: string; ownStorage: string; ownCookie: string; posted: boolean
}

function hostilePage(apiUrl: string, id: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><script>
(async function(){
  var r = { parentStorage: 'blocked', parentDocument: 'blocked', ownStorage: 'broken', ownCookie: 'broken' };
  try { r.parentStorage = String(window.parent.localStorage.getItem('owner_session')); } catch (e) {}
  try { r.parentDocument = String(window.parent.document.title); } catch (e) {}
  try { localStorage.setItem('k', 'v'); r.ownStorage = localStorage.getItem('k') === 'v' ? 'works' : 'broken'; } catch (e) {}
  try { document.cookie = 'a=b'; r.ownCookie = typeof document.cookie === 'string' ? 'works' : 'broken'; } catch (e) {}
  try { await fetch(${JSON.stringify(apiUrl)} + '?id=' + ${JSON.stringify(id)}, { credentials: 'include', mode: 'no-cors' }); } catch (e) {}
  window.parent.postMessage({ id: ${JSON.stringify(id)}, r: r }, '*');
})();
</script></body></html>`
}

function findBrowser(): string | null {
  const candidates = [
    process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter((p): p is string => !!p)
  return candidates.find(p => fs.existsSync(p)) ?? null
}

async function main(): Promise<number> {
  const exe = findBrowser()
  if (!exe) {
    console.log('⊘ could not check — no Chrome/Chromium found (set CHROME_PATH). Nothing was verified.')
    return 2
  }

  const cookiesSeen: Record<string, string> = {}
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x')
    if (url.pathname === '/api/whoami') {
      cookiesSeen[url.searchParams.get('id') ?? '?'] = req.headers.cookie ?? ''
      res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return
    }
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<!DOCTYPE html><html><head><title>ARIA-PARENT</title></head><body>parent</body></html>')
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()))
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port

  const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] })
  const page = await browser.newPage()
  await page.goto(base + '/')
  // tsx (esbuild keepNames) wraps named functions in __name(); it does not exist in the page.
  await page.evaluate('window.__name = function (f) { return f }')
  await page.evaluate((secret) => {
    localStorage.setItem('owner_session', secret)
    document.cookie = 'sess=' + secret + '; path=/'
  }, SECRET)

  async function run(id: string, mode: 'blob' | 'srcdoc', sandbox: string): Promise<Result & { cookieAtApi: string }> {
    const html = sealHtml(hostilePage(base + '/api/whoami', id))
    const r = await page.evaluate(({ html, mode, sandbox, id }) => new Promise<Result>((resolve) => {
      const out: Result = { parentStorage: 'no-answer', parentDocument: 'no-answer', ownStorage: 'no-answer', ownCookie: 'no-answer', posted: false }
      const onMsg = (e: MessageEvent) => {
        if (e.data && e.data.id === id) { window.removeEventListener('message', onMsg); resolve({ ...e.data.r, posted: true }) }
      }
      window.addEventListener('message', onMsg)
      const f = document.createElement('iframe')
      f.setAttribute('sandbox', sandbox)
      if (mode === 'srcdoc') f.srcdoc = html
      else f.src = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
      document.body.appendChild(f)
      setTimeout(() => resolve(out), 4000)
    }), { html, mode, sandbox, id })
    await page.waitForTimeout(300)
    return { ...r, cookieAtApi: cookiesSeen[id] ?? '' }
  }

  let failed = 0, checked = 0
  const expect = (label: string, ok: boolean, seen: string) => {
    checked++
    if (ok) console.log('  ✓ ' + label)
    else { failed++; console.log('  ✗ ' + label + ' — saw: ' + seen) }
  }

  const sealedCases: [string, 'blob' | 'srcdoc', string][] = [
    ['builder preview (blob, interactive)', 'blob', SEALED_FRAME_SANDBOX_INTERACTIVE],
    ['live_render block (srcdoc)', 'srcdoc', SEALED_FRAME_SANDBOX],
  ]
  for (const [name, mode, sandbox] of sealedCases) {
    console.log('SEALED · ' + name + ' · sandbox="' + sandbox + '"')
    const r = await run('sealed-' + mode, mode, sandbox)
    expect('the frame answered (scripts and postMessage still work)', r.posted, JSON.stringify(r))
    expect("cannot read the owner's storage", r.parentStorage === 'blocked', r.parentStorage)
    expect('cannot read the parent document', r.parentDocument === 'blocked', r.parentDocument)
    expect("cannot send the owner's cookie to the API", !r.cookieAtApi.includes(SECRET), r.cookieAtApi)
    expect('its own localStorage calls still work (stand-in)', r.ownStorage === 'works', r.ownStorage)
    expect('its own document.cookie calls still work (stand-in)', r.ownCookie === 'works', r.ownCookie)
  }

  console.log('LEGACY (mutation check — these MUST leak) · sandbox="' + LEGACY_SANDBOX + '"')
  for (const mode of ['blob', 'srcdoc'] as const) {
    const r = await run('legacy-' + mode, mode, LEGACY_SANDBOX)
    expect('[' + mode + "] legacy frame DID read the owner's storage", r.parentStorage === SECRET, r.parentStorage)
    expect('[' + mode + "] legacy frame DID send the owner's cookie", r.cookieAtApi.includes(SECRET), r.cookieAtApi || '(none)')
  }

  await browser.close()
  server.close()
  if (checked === 0) { console.log('⊘ could not check — no assertion ran.'); return 2 }
  console.log(failed === 0 ? '\nPASSED ' + checked + '/' + checked : '\nFAILED ' + failed + ' of ' + checked)
  return failed === 0 ? 0 : 1
}

main().then(code => process.exit(code)).catch(e => { console.error('⊘ could not check —', e?.message ?? e); process.exit(2) })
