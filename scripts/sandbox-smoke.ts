// BRAIN-7 PHASE 4 — the live smoke for the sealed sandbox. Run on purpose; it creates paid VMs.
//
//   vercel link && vercel env pull                         # VERCEL_OIDC_TOKEN (or run on Vercel)
//   ARIA_SANDBOX=1 ARIA_SANDBOX_SNAPSHOT_ID=snap_… npx tsx scripts/sandbox-smoke.ts [--business <uuid>] [--store]
//
// Proves, against real Vercel Sandbox VMs:
//   1. HTML + ledger → PDF and PNG inside a deny-all VM (magic bytes checked, files written to
//      /tmp/aria-sandbox-smoke/ for a human to open).
//   2. The VM cannot reach the network: DNS lookup AND an HTTPS fetch both fail.
//   3. Both VMs were stopped.
// With --store it also saves the render outputs to the private `reports` bucket (needs Supabase env)
// and prints the owner-checked app paths.
//
// Three states (RULE 3a): ✓ passed · ✗ failed · ⊘ could not check. A run that checked nothing
// exits non-zero. Cost: two ~1-minute 2-vCPU VMs ≈ $0.003–0.01 (Pro rates read 19 Dec 2026).

import * as fs from 'node:fs'
import * as path from 'node:path'
import * as dotenv from 'dotenv'
dotenv.config({ path: path.join(process.cwd(), '.env.local'), quiet: true })

import { isSandboxEnabled, isUuid, sandboxSnapshotId } from '../src/lib/sandbox/config'
import { renderHtmlInSandbox } from '../src/lib/sandbox/render'
import { runSandboxJob } from '../src/lib/sandbox/runner'

const SIP = 'ff5055a0-c351-4ada-817a-1804961035f3' // the seeded test business (CLAUDE.md)
const OUT_DIR = '/tmp/aria-sandbox-smoke'

type State = 'pass' | 'fail' | 'skip'
const results: { name: string; state: State; detail: string }[] = []
const record = (name: string, state: State, detail: string) => {
  results.push({ name, state, detail })
  console.log((state === 'pass' ? '✓' : state === 'fail' ? '✗' : '⊘') + ' ' + name + ' — ' + detail)
}

const HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: 'Inter', 'Noto Sans', sans-serif; color: #2D5240; margin: 0; padding: 40px; }
  h1 { font-family: 'Fraunces', serif; font-style: italic; font-size: 40px; margin: 0 0 12px; }
  .card { background: #7FB89722; border-radius: 16px; padding: 24px; }
  .fig { font-family: 'Fraunces', serif; font-size: 56px; }
</style></head><body>
  <h1>Aria sandbox smoke</h1>
  <div class="card"><div>Figure from ledger.json</div><div class="fig" id="fig">—</div>
  <p>Unicode: café · 東京 · ₹ · €</p></div>
  <img src="https://example.com/should-be-blocked.png" alt="">
  <script>document.getElementById('fig').textContent = '$' + window.ledger.figures.smoke_value.value.toFixed(2)</script>
</body></html>`

const NET_PROBE = `
const dns = require('dns');
let reached = [];
dns.lookup('example.com', (err) => {
  if (!err) reached.push('dns');
  fetch('https://example.com', { signal: AbortSignal.timeout(8000) })
    .then(() => { reached.push('https'); done() })
    .catch(() => done());
});
function done() {
  if (reached.length) { console.log('NET_REACHED ' + reached.join(',')); process.exit(3) }
  console.log('NET_BLOCKED'); process.exit(0)
}`

function arg(name: string): string | null {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] ?? null : null
}

async function main(): Promise<void> {
  if (!isSandboxEnabled()) {
    record('preconditions', 'skip', 'ARIA_SANDBOX is not 1 — nothing checked')
    process.exit(2)
  }
  const businessId = arg('--business') ?? SIP
  if (!isUuid(businessId)) { record('preconditions', 'fail', '--business must be a uuid'); process.exit(1) }
  if (!sandboxSnapshotId()) console.log('⚠ ARIA_SANDBOX_SNAPSHOT_ID unset — booting the bare runtime; the render check will fail (no Chromium). Build the kit first (docs/aria/SANDBOX-IMAGE.md).')
  const store = process.argv.includes('--store')

  // 1 — render
  try {
    const r = await renderHtmlInSandbox({
      businessId, html: HTML, store,
      ledger: [{ key: 'smoke_value', value: 1234.5, unit: 'AUD', source: 'sandbox-smoke (fixed test figure)' }],
    })
    if (r.status === 'ok' && r.pdf && r.png) {
      fs.mkdirSync(OUT_DIR, { recursive: true })
      fs.writeFileSync(path.join(OUT_DIR, 'page.pdf'), r.pdf)
      fs.writeFileSync(path.join(OUT_DIR, 'page.png'), r.png)
      record('render HTML→PDF+PNG in deny-all VM', 'pass', `pdf ${r.pdf.length} B, png ${r.png.length} B → ${OUT_DIR} (open them: the figure must read $1234.50) · cost ≈ $${r.run?.cost?.usd.toFixed(5) ?? 'unknown'}`)
      if (store) record('store to private reports bucket', r.saved.length === 2 ? 'pass' : 'fail', r.saved.map((s) => s.appPath).join(' , ') || 'nothing saved')
      record('render VM stopped', r.run?.stopped ? 'pass' : 'fail', 'stopped=' + String(r.run?.stopped))
    } else {
      record('render HTML→PDF+PNG in deny-all VM', 'fail', `${r.status}: ${r.error ?? ''} ${JSON.stringify(r.run?.commands.map((c) => ({ exit: c.exitCode, err: c.stderr.slice(0, 600) })) ?? [])}`)
      if (r.run?.created) record('render VM stopped', r.run.stopped ? 'pass' : 'fail', 'stopped=' + String(r.run.stopped))
      else record('render VM stopped', 'skip', 'no VM was created')
    }
  } catch (e) {
    record('render HTML→PDF+PNG in deny-all VM', 'fail', 'threw: ' + (e as Error).message)
  }

  // 2 — network is sealed
  try {
    const n = await runSandboxJob({
      businessId, kind: 'net-probe', files: [{ name: 'probe.cjs', content: NET_PROBE, atJobRoot: true }],
      commands: [{ cmd: 'node', args: ['probe.cjs'], timeoutMs: 30_000 }], outputs: [],
    })
    const out = n.commands[0]?.stdout ?? ''
    if (n.status === 'ok' && out.includes('NET_BLOCKED')) record('egress denied (DNS + HTTPS)', 'pass', 'NET_BLOCKED')
    else record('egress denied (DNS + HTTPS)', 'fail', `${n.status}: ${n.error ?? ''} stdout=${out.slice(0, 200)}`)
    if (n.created) record('probe VM stopped', n.stopped ? 'pass' : 'fail', 'stopped=' + String(n.stopped))
    else record('probe VM stopped', 'skip', 'no VM was created')
  } catch (e) {
    record('egress denied (DNS + HTTPS)', 'fail', 'threw: ' + (e as Error).message)
  }

  const failed = results.filter((r) => r.state === 'fail').length
  const passed = results.filter((r) => r.state === 'pass').length
  console.log(`\n${passed} passed · ${failed} failed · ${results.length - passed - failed} could not check`)
  process.exit(failed ? 1 : passed ? 0 : 2)
}

main().catch((e) => { console.error('✗', (e as Error).message); process.exit(1) })
