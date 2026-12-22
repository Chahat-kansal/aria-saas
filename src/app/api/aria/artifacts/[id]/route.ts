export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { listVersionFormats, listVersions, listWorkshopFiles, readHead } from '@/lib/artifacts/store'

// BRAIN-8 — one artifact: its head (status, note, preview HTML) and its version history, each with the
// formats that were actually saved. Owner-scoped: another business's id is a 404.

/** A head still `generating` this long after it was made did not finish (the function was stopped). */
const STALE_MS = 6 * 60 * 1000

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  try {
    const head = await readHead(c.bid, String(params?.id ?? ''))
    if (!head) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    const versions = await listVersions(c.bid, head.id)
    const withFormats = await Promise.all(versions.slice(0, 12).map(async v => ({
      id: v.id, version_no: v.version_no, status: v.status, status_note: v.status_note, created_at: v.created_at,
      created_by: v.created_by, edit_instruction: v.edit_instruction, evidence_turn_id: v.evidence_turn_id,
      formats: await listVersionFormats(c.bid, head.id, v.version_no).catch(() => [] as string[]),
      files: (head.data_snapshot as { engine?: string } | null)?.engine === 'workshop' ? await listWorkshopFiles(c.bid, head.id, v.version_no).catch(() => [] as string[]) : [],
      current: v.id === head.current_version_id,
    })))
    const stale = head.status === 'generating' && Date.now() - new Date(head.created_at).getTime() > STALE_MS
    return NextResponse.json({
      artifact: {
        id: head.id, title: head.title, kind: head.output_kind, status: head.status, status_note: head.status_note,
        stale, html: head.render_html, created_at: head.created_at, request: head.task_prompt,
        engine: (head.data_snapshot as { engine?: string } | null)?.engine ?? null,
        // PARITY-7/8 — which design the artifact is (reel, board, live_numbers, tool_app…): the card picks its view by it.
        layout: (head.data_snapshot as { layout?: string } | null)?.layout ?? null,
      },
      versions: withFormats.concat(versions.slice(12).map(v => ({ id: v.id, version_no: v.version_no, status: v.status, status_note: v.status_note, created_at: v.created_at, created_by: v.created_by, edit_instruction: v.edit_instruction, evidence_turn_id: v.evidence_turn_id, formats: [], files: [] as string[], current: v.id === head.current_version_id }))),
    }, { headers: NO_STORE })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
