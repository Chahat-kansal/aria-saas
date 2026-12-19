export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { parsePrivatePath, signPrivateFile } from '@/lib/storage/private-files'

// FIX-SAFETY-1 PHASE 3 — the ONLY way to open a private owner file (compliance documents, visa
// documents, weekly-report PDFs). Same shape as /api/aria/deliverable-pdf/[id]:
//   · the signed-in user is read server-side, never from the request;
//   · the path's scope must be theirs — <area>/b/<business_id>/… needs a business they OWN
//     (businesses.user_id, the same check the compliance upload route already makes);
//     <area>/u/<user_id>/… needs to BE that user;
//   · only then a 302 to a 60-second signed storage URL, with no-store.
// Anything else answers 404, not 403, so paths cannot be probed.

const NO_STORE = { 'Cache-Control': 'private, no-store' }
const notFound = () => NextResponse.json({ error: 'File not found' }, { status: 404, headers: NO_STORE })

export async function GET(_req: Request, { params }: { params: { path: string[] } }) {
  const parsed = parsePrivatePath(params?.path ?? [])
  if (!parsed) return notFound()

  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })

  if (parsed.scope.kind === 'user') {
    if (parsed.scope.id !== user.id) return notFound()
  } else {
    const { data: biz, error } = await supabase
      .from('businesses').select('id').eq('id', parsed.scope.id).eq('user_id', user.id).limit(1).maybeSingle()
    if (error) return NextResponse.json({ error: 'Could not check access' }, { status: 500, headers: NO_STORE })
    if (!biz) return notFound()
  }

  try {
    const url = await signPrivateFile(parsed.storagePath)
    if (!url) return notFound()
    const res = NextResponse.redirect(url, 302)
    res.headers.set('Cache-Control', 'private, no-store')
    return res
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
