/**
 * FEEDBACK-LEARN-1 P3 — `npm run eval:from-feedback -- --business=<uuid> [--days=90]`
 *
 * Turns a business's 👎 answers into DRAFT eval cases for a person to review:
 *   scripts/out/eval-drafts/feedback-<id8>-<yyyymmdd>.md    (the review file)
 *   scripts/out/eval-drafts/feedback-<id8>-<yyyymmdd>.json  (the same drafts, machine-readable)
 * scripts/out/ is gitignored, so the drafts never leave this machine and the database they came from.
 *
 * READ-ONLY: it reads aria_message_feedback + aria_conversations (private chats excluded) and writes
 * nothing to the database. It never adds a case to the eval floor — a reviewed case is copied across
 * by hand with its `good` answer written (lib/aria/feedback/eval-export.ts).
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (read from .env.local when present).
 * Exit 0 = drafts written (possibly zero, said so) · 1 = a read failed · 2 = could not run (no env / no id).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const arg = (k: string) => process.argv.find(a => a.startsWith('--' + k + '='))?.split('=')[1]

async function main() {
  if (existsSync('.env.local')) process.loadEnvFile('.env.local')
  const bid = arg('business') ?? process.env.ARIA_EVAL_BUSINESS_ID
  const days = Math.max(1, Math.min(365, Number(arg('days') ?? 90) || 90))
  if (!bid || !/^[0-9a-f-]{36}$/i.test(bid)) { console.error('⊘ could not run: pass --business=<business uuid>'); process.exit(2) }
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('⊘ could not run: NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set (.env.local)'); process.exit(2)
  }
  const { loadDownvotes } = await import('../src/lib/aria/feedback/downvotes')
  const { downvoteToDraft, renderReview } = await import('../src/lib/aria/feedback/eval-export')
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const r = await loadDownvotes(bid, { sinceIso: since, limit: 500 })
  if (!r.ok) { console.error('✗ the 👎 rows could not be read: ' + r.error); process.exit(1) }
  const drafts = r.rows.map(downvoteToDraft).filter((d): d is NonNullable<typeof d> => d !== null)
  const now = new Date()
  const stamp = now.toISOString().slice(0, 10).replace(/-/g, '')
  const dir = join('scripts', 'out', 'eval-drafts')
  mkdirSync(dir, { recursive: true })
  const base = join(dir, 'feedback-' + bid.slice(0, 8) + '-' + stamp)
  writeFileSync(base + '.md', renderReview('business ' + bid.slice(0, 8), drafts, r.rows.length - drafts.length, now.toISOString()))
  writeFileSync(base + '.json', JSON.stringify(drafts, null, 2) + '\n')
  console.log('✓ ' + drafts.length + ' draft eval case(s) from ' + r.rows.length + ' 👎 in the last ' + days + ' days → ' + base + '.md')
}

main().catch(e => { console.error('✗ ' + (e as Error).message); process.exit(1) })
