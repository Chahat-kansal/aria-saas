export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { isArtifactFormat, readHead, signArtifactFile, signWorkshopFile } from '@/lib/artifacts/store'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ format: z.string().optional(), v: z.string().optional(), dl: z.string().optional(), file: z.string().optional() }).passthrough()

// BRAIN-8 — the ONLY way to open an artifact file. The signed-in owner's business is resolved
// server-side; the version is re-read under it; only then is the browser redirected to a 60-second
// signed URL on the PRIVATE `aria-artifacts` bucket. Anything not found answers 404 (no probing).
//   GET /api/aria/artifacts/<id>/download?format=pdf|png|html|docx|pptx|xlsx|csv&v=<version_no>[&dl=1 → save the file rather than open it]

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const format = searchParams.get('format') ?? 'pdf'
  const file = searchParams.get('file') // FILES-1 — a workshop file, by name
  if (!file && !isArtifactFormat(format)) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
  try {
    const head = await readHead(c.bid, String(params?.id ?? ''))
    if (!head) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    let v = Number(searchParams.get('v'))
    if (!Number.isInteger(v) || v < 1) {
      const cur = (head.data_snapshot as { version_no?: number } | null)?.version_no
      if (!cur) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
      v = cur
    }
    const signed = file ? await signWorkshopFile(c.bid, head.id, v, file) : !isArtifactFormat(format) ? null : await signArtifactFile(c.bid, head.id, v, format, head.title, undefined, searchParams.get('dl') === '1')
    if (!signed) return NextResponse.json({ error: 'That file is not available for this version' }, { status: 404, headers: NO_STORE })
    const res = NextResponse.redirect(signed, 302)
    res.headers.set('Cache-Control', 'private, no-store')
    return res
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
