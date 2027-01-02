export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { readDedicatedHead } from '@/lib/artifacts/dedicated-routes'
import { buildArtifactLedger, defaultLedgerSources, persistArtifactLedger } from '@/lib/artifacts/data-ledger'
import { liveTiles, toolNamesFromTurn, cleanTileKeys } from '@/lib/artifacts/live/live'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'

// PARITY-8 P4 (C8) — open a live dashboard: every tile is RE-READ now from the canonical helpers
// (the business snapshot and the sales-ledger reader), recorded in aria_evidence_ledger under one turn,
// and returned with its source. "unknown" is returned as unknown — never 0.
//   GET → { title, tiles, as_of, evidence_turn_id, catalogue? (with ?catalogue=1: every figure the owner can add) }
//   PUT { tiles, title? } → the owner's choice of tiles (figure keys only)

// M21 WALL 11b — the query keys this route reads.
const RouteQuery = z.object({ catalogue: z.string().optional() }).passthrough()

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const rl = await rateLimit('artifact:live-open:' + c.bid, 240, 3600, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  try {
    const h = await readDedicatedHead(c.bid, String(params?.id ?? ''), 'live_numbers')
    if (!h) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    const keys = cleanTileKeys(h.snapshot.tiles)
    const all = defaultLedgerSources(c.bid, null)
    // Only the two figure sources: no product list, no conversation rows.
    const built = await buildArtifactLedger(c.bid, { sources: { snapshot: all.snapshot, dashboard: all.dashboard } })
    const stored = await persistArtifactLedger(built, c.bid, null)
    const names = toolNamesFromTurn(built.turn)
    const tiles = liveTiles(built.ledger, keys, names)
    const wantCatalogue = (() => { const qp = validateQuery(req, RouteQuery); return 'error' in qp ? false : qp.params.get('catalogue') === '1' })()
    return NextResponse.json({
      id: h.id, title: h.title, tiles, as_of: built.ledger.generated_at, tz: built.ledger.tz ?? null,
      evidence_turn_id: stored === 'stored' ? built.turnId : null,
      failed_sources: built.ledger.unknown.filter(u => / could not be read$/.test(u)),
      catalogue: wantCatalogue ? Object.values(built.ledger.figures).map(f => ({ key: f.key, label: f.label })) : undefined,
    }, { headers: NO_STORE })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE }) }
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const parsed = await validateBody(req, z.object({ tiles: z.unknown(), title: z.unknown().optional() }).passthrough())
  if ('error' in parsed) return parsed.error
  const body = parsed.data as { tiles?: unknown; title?: unknown }
  const tiles = cleanTileKeys(body.tiles)
  if (!tiles.length) return NextResponse.json({ error: 'Pick at least one number.' }, { status: 400, headers: NO_STORE })
  try {
    const id = String(params?.id ?? '')
    const h = await readDedicatedHead(c.bid, id, 'live_numbers')
    if (!h) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : h.title
    const { error } = await supabaseAdmin.from('aria_task_outputs').update({ data_snapshot: { ...h.snapshot, tiles }, title }).eq('business_id', c.bid).eq('id', id)
    if (error) throw new Error('Could not save: ' + error.message)
    return NextResponse.json({ ok: true, tiles, title }, { headers: NO_STORE })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE }) }
}
