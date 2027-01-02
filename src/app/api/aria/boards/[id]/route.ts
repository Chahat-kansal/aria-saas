export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { readDedicatedHead } from '@/lib/artifacts/dedicated-routes'
import { normaliseBoard, boardHtml } from '@/lib/artifacts/board/board'
import { resolvePalette } from '@/lib/artifacts/design/tokens'
import { applyBrandKit, loadBrandKit } from '@/lib/artifacts/design/brand-kit'
import { todayAu } from '@/lib/artifacts/design/format'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'

// PARITY-7 P3 (C7) — one plan board.
//   GET → { board, rev, status, status_note }
//   PUT { board, rev } → the owner's edit. Saved only if `rev` is still current (compare-and-swap on
//       data_snapshot.rev), so two phones editing at once never silently overwrite each other: the
//       second gets 409 with the board as it now is. The owner's own text is NOT scrubbed — their board.

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  try {
    const h = await readDedicatedHead(c.bid, String(params?.id ?? ''), 'board')
    if (!h) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    return NextResponse.json({ id: h.id, title: h.title, status: h.status, status_note: h.status_note, board: h.snapshot.board ?? null, rev: Number(h.snapshot.rev ?? 0) }, { headers: NO_STORE })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE }) }
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const parsed = await validateBody(req, z.object({ board: z.unknown(), rev: z.unknown() }).passthrough())
  if ('error' in parsed) return parsed.error
  const body = parsed.data as { board?: unknown; rev?: unknown }
  const rev = Number(body.rev)
  if (!Number.isInteger(rev) || rev < 0 || !body.board) return NextResponse.json({ error: 'Send the board and the rev you edited.' }, { status: 400, headers: NO_STORE })
  const rl = await rateLimit('artifact:board-save:' + c.bid, 600, 3600, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  try {
    const id = String(params?.id ?? '')
    const h = await readDedicatedHead(c.bid, id, 'board')
    if (!h) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    if (h.status === 'generating') return NextResponse.json({ error: 'Aria is still drafting this board.' }, { status: 409, headers: NO_STORE })
    const current = Number(h.snapshot.rev ?? 0)
    if (current !== rev) return NextResponse.json({ error: 'This board was changed on another device.', board: h.snapshot.board ?? null, rev: current }, { status: 409, headers: NO_STORE })
    const board = normaliseBoard(body.board, h.title || 'Plan', { fromModel: false })
    let palette = resolvePalette({ palette: 'aria' }).palette
    let name: string | null = null
    try { const kit = await loadBrandKit(c.bid); palette = applyBrandKit(palette, kit).palette; name = kit.name } catch (e) { console.error('[boards] brand kit:', (e as Error).message) }
    const next = { ...h.snapshot, board, rev: rev + 1, edited_at: new Date().toISOString() }
    const { data, error } = await supabaseAdmin.from('aria_task_outputs')
      .update({ data_snapshot: next, title: board.title, render_html: boardHtml(board, palette, name, todayAu()) })
      .eq('business_id', c.bid).eq('id', id).eq('data_snapshot->>rev', String(rev))
      .select('id')
    if (error) throw new Error('Could not save the board: ' + error.message)
    if (!data || data.length !== 1) {
      const again = await readDedicatedHead(c.bid, id, 'board')
      return NextResponse.json({ error: 'This board was changed on another device.', board: again?.snapshot.board ?? null, rev: Number(again?.snapshot.rev ?? 0) }, { status: 409, headers: NO_STORE })
    }
    return NextResponse.json({ ok: true, rev: rev + 1, board }, { headers: NO_STORE })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE }) }
}
