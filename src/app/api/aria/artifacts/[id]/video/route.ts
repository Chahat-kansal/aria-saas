export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { downloadArtifactFile, listVersionFormats, readHead, uploadVersionFiles } from '@/lib/artifacts/store'
import { renderReelVideo } from '@/lib/artifacts/motion/reel-video'
import { viewportFor } from '@/lib/artifacts/design/sizes'
import { FORMAT_MIME, type ArtifactSpec } from '@/lib/artifacts/types'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'

// PARITY-7 P2 (C9, D9) — make the MP4 + GIF of a reel version, from its saved page. No model call.
//   POST /api/aria/artifacts/<id>/video   { v?: number }  → { formats: [...], frames }
// The files go into that version's PRIVATE folder and download through the normal signed-link route.
// Nothing is posted: the owner downloads the video and posts it themselves (posting stays theirs).

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const parsed = await validateOptionalBody(req, z.object({ v: z.unknown().optional() }).passthrough())
  if ('error' in parsed) return parsed.error
  const body = parsed.data as { v?: unknown }
  try {
    const head = await readHead(c.bid, String(params?.id ?? ''))
    if (!head) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    let v = Number(body.v)
    if (!Number.isInteger(v) || v < 1) v = Number((head.data_snapshot as { version_no?: number } | null)?.version_no ?? 0)
    if (!v) return NextResponse.json({ error: 'This has no saved version yet' }, { status: 409, headers: NO_STORE })
    const have = await listVersionFormats(c.bid, head.id, v)
    if (have.includes('mp4') && have.includes('gif')) return NextResponse.json({ formats: have, already: true }, { headers: NO_STORE })
    const [specBuf, htmlBuf] = await Promise.all([downloadArtifactFile(c.bid, head.id, v, 'spec.json'), downloadArtifactFile(c.bid, head.id, v, 'artifact.html')])
    if (!specBuf || !htmlBuf) return NextResponse.json({ error: 'That version has no saved page to animate' }, { status: 404, headers: NO_STORE })
    let spec: ArtifactSpec
    try { spec = JSON.parse(specBuf.toString('utf8')) as ArtifactSpec } catch { return NextResponse.json({ error: 'That version\'s design could not be read' }, { status: 409, headers: NO_STORE }) }
    if (spec.layout !== 'reel') return NextResponse.json({ error: 'Only reels are made into videos' }, { status: 422, headers: NO_STORE })
    const rl = await rateLimit('artifact:video:' + c.bid, 10, 3600, { failClosed: false })
    if (!rl.allowed) return tooManyRequests(rl.retryAfter)
    const out = await renderReelVideo(htmlBuf.toString('utf8'), viewportFor(spec)!)
    if (!out.ok) return NextResponse.json({ error: 'The video could not be made: ' + out.error }, { status: 502, headers: NO_STORE })
    const files = [
      ...(have.includes('mp4') ? [] : [{ name: 'artifact.mp4', bytes: out.mp4, mime: FORMAT_MIME.mp4 }]),
      ...(have.includes('gif') ? [] : [{ name: 'artifact.gif', bytes: out.gif, mime: FORMAT_MIME.gif }]),
    ]
    await uploadVersionFiles(c.bid, head.id, v, files)
    return NextResponse.json({ formats: [...new Set([...have, 'mp4', 'gif'])], frames: out.frames }, { headers: NO_STORE })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
