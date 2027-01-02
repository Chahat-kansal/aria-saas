export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { renderAtSize, SIZEABLE_LAYOUTS } from '@/lib/artifacts/design/render-size'
import { isArtifactSize, ARTIFACT_SIZES } from '@/lib/artifacts/types'
import { readHead, safeFileStem } from '@/lib/artifacts/store'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'

// PARITY-7 P1 (C6/D6) — "every platform size from one design".
//   GET /api/aria/artifacts/<id>/sizes                         → the sizes this artifact can be printed at
//   GET /api/aria/artifacts/<id>/sizes?size=ig_story&format=png&v=<n> → that version, re-rendered at that size
// The saved design (spec.json) and the SAME saved figures (ledger.json) of the version are re-rendered with
// the brand kit — no model call, no new numbers. Owner-scoped like every artifact route; nothing is stored.

// M21 WALL 11b — the query keys this route reads.
const RouteQuery = z.object({ size: z.string().optional(), format: z.string().optional(), v: z.string().optional() }).passthrough()

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const url = { searchParams: qp.params }
  const size = url.searchParams.get('size')
  try {
    const head = await readHead(c.bid, String(params?.id ?? ''))
    if (!head) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    if (!size) return NextResponse.json({ sizes: Object.entries(ARTIFACT_SIZES).map(([key, s]) => ({ key, label: s.label })), layouts: SIZEABLE_LAYOUTS }, { headers: NO_STORE })
    if (!isArtifactSize(size)) return NextResponse.json({ error: 'Unknown size' }, { status: 400, headers: NO_STORE })
    const format = url.searchParams.get('format') === 'pdf' ? 'pdf' : 'png'
    const rl = await rateLimit('artifact:size:' + c.bid, 60, 3600, { failClosed: false })
    if (!rl.allowed) return tooManyRequests(rl.retryAfter)
    let v = Number(url.searchParams.get('v'))
    if (!Number.isInteger(v) || v < 1) v = Number((head.data_snapshot as { version_no?: number } | null)?.version_no ?? 0)
    if (!v) return NextResponse.json({ error: 'This has no saved version yet' }, { status: 409, headers: NO_STORE })
    const out = await renderAtSize({ businessId: c.bid, artifactId: head.id, versionNo: v, size })
    if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status, headers: NO_STORE })
    const bytes = format === 'pdf' ? out.pdf : out.png
    if (!bytes) return NextResponse.json({ error: 'That format could not be produced at this size' }, { status: 500, headers: NO_STORE })
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        ...NO_STORE,
        'Content-Type': format === 'pdf' ? 'application/pdf' : 'image/png',
        'Content-Disposition': 'attachment; filename="' + safeFileStem(head.title) + '-' + size.replace(/_/g, '-') + '.' + format + '"',
      },
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
