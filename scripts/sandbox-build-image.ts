// BRAIN-7 PHASE 2 — build the pre-baked sandbox snapshot. OPERATOR SCRIPT; run on purpose.
//
//   vercel link && vercel env pull          # gives .env.local a VERCEL_OIDC_TOKEN (12 h)
//   ARIA_SANDBOX=1 npx tsx scripts/sandbox-build-image.ts --yes
//
// Then set ARIA_SANDBOX_SNAPSHOT_ID=<printed id> in the Vercel project env (Production + Preview).
// Cost: one ~10–20 min, 4-vCPU bootstrap ≈ $0.10–0.35 at Pro rates (read 19 Dec 2026), plus snapshot
// storage $0.08/GB-month for a never-expiring snapshot (expected a few GB → well under $1/month).
// Full procedure: docs/aria/SANDBOX-IMAGE.md.

import * as path from 'node:path'
import * as dotenv from 'dotenv'
dotenv.config({ path: path.join(process.cwd(), '.env.local'), quiet: true })

import { buildSandboxImage, RECIPE_VERSION } from '../src/lib/sandbox/image-recipe'
import { isSandboxEnabled } from '../src/lib/sandbox/config'

async function main(): Promise<void> {
  if (!isSandboxEnabled()) {
    console.error('⊘ ARIA_SANDBOX is not 1 — nothing built. Set ARIA_SANDBOX=1 to run this on purpose.')
    process.exit(2)
  }
  if (!process.argv.includes('--yes')) {
    console.error('⊘ This creates a paid Vercel Sandbox and a never-expiring snapshot. Re-run with --yes.')
    process.exit(2)
  }
  console.log('Building sandbox kit ' + RECIPE_VERSION + ' (this takes several minutes)…')
  const r = await buildSandboxImage()
  for (const line of r.log) if (line) console.log(line)
  if (!r.ok || !r.snapshotId) {
    console.error('✗ Build failed: ' + (r.error ?? 'unknown') + ' — no snapshot was taken.')
    process.exit(1)
  }
  console.log('✓ Snapshot ready: ' + r.snapshotId)
  console.log('  Set ARIA_SANDBOX_SNAPSHOT_ID=' + r.snapshotId + ' in the Vercel project environment.')
}

main().catch((e) => { console.error('✗', (e as Error).message); process.exit(1) })
