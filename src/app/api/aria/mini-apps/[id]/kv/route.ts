export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { readAppHead, kvFromSnapshot, checkValue, putEntry, entriesCsv } from '@/lib/artifacts/mini-app/kv'
import type { ToolAppSpec } from '@/lib/artifacts/mini-app/spec'
import { safeFileStem } from '@/lib/artifacts/store'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'

// PARITY-8 P5 (C14) — a mini-app's saved data, scoped to the signed-in owner's business AND this app id.
//   GET                → { entries, rev }
//   GET ?format=csv    → the log as CSV (download)
//   POST { op: 'put', key, value } → append a log entry (key log:…) or replace `state`
// There is no delete: a temperature or waste log is a record. The sandboxed app reaches this ONLY
// through the hosting Aria page (postMessage → ToolAppFrame → here); it has no network of its own.

// M21 WALL 11b — the query keys this route reads.
const RouteQuery = z.object({ format: z.string().optional() }).passthrough()

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  try {
    const head = await readAppHead(c.bid, String(params?.id ?? ''))
    if (!head) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    const kv = kvFromSnapshot(head.snapshot)
    const qp = validateQuery(req, RouteQuery)
    if ('error' in qp) return qp.error
    if (qp.params.get('format') === 'csv') {
      const app = head.snapshot.app as ToolAppSpec | undefined
      if (!app) return NextResponse.json({ error: 'This app has no saved design' }, { status: 409, headers: NO_STORE })
      return new NextResponse(entriesCsv(app, kv.entries), { headers: { ...NO_STORE, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + safeFileStem(head.title) + '-entries.csv"' } })
    }
    return NextResponse.json({ entries: kv.entries, rev: kv.rev }, { headers: NO_STORE })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE }) }
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const parsed = await validateBody(req, z.object({ op: z.unknown(), key: z.unknown(), value: z.unknown() }).passthrough())
  if ('error' in parsed) return parsed.error
  const body = parsed.data as { op?: unknown; key?: unknown; value?: unknown }
  if (body.op !== 'put' || typeof body.key !== 'string') return NextResponse.json({ error: 'Only "put" is supported.' }, { status: 400, headers: NO_STORE })
  const v = checkValue(body.value)
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400, headers: NO_STORE })
  const rl = await rateLimit('artifact:kv:' + c.bid, 1200, 3600, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  try {
    const r = await putEntry(c.bid, String(params?.id ?? ''), body.key, v.value)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: NO_STORE })
    return NextResponse.json({ entry: r.entry }, { headers: NO_STORE })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE }) }
}
