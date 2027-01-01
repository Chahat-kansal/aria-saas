// LIVE-REPAIR-3 C1 — the calendar used to POST to /api/social/posts, which has no POST
// handler (405), so "Schedule post" never saved anything. A scheduled post is now made the way
// the rest of the app makes one: create the draft (/api/social/posts/create, which takes
// `caption`), then set its time with PATCH /api/social/posts (`scheduled_for`), which marks it
// scheduled + approved exactly as the other owner-scheduling surfaces do.
//
// The list endpoint returns `caption` / `scheduled_for`; the calendar renders `content` /
// `scheduled_at`. normaliseCalendarPost maps one onto the other so saved posts actually show.

export interface CalendarPost {
  id: string
  platform: string
  content: string
  scheduled_at: string
  status: string
  image_url?: string | null
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

export async function scheduleCalendarPost(
  fetchFn: FetchFn,
  args: { business_id: string; platform: string; content: string; scheduled_at: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const createRes = await fetchFn('/api/social/posts/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ business_id: args.business_id, platform: args.platform, caption: args.content }),
  })
  const created = await createRes.json().catch(() => ({}))
  const id: string | undefined = created?.post?.id
  if (!createRes.ok || !id) return { ok: false, error: created?.error ?? 'Could not create post' }

  const schedRes = await fetchFn('/api/social/posts', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, scheduled_for: args.scheduled_at }),
  })
  if (!schedRes.ok) {
    const d = await schedRes.json().catch(() => ({}))
    return { ok: false, error: d?.error ? `${d.error} It is saved as a draft.` : 'Post saved as a draft but could not be scheduled' }
  }
  return { ok: true, id }
}

export function normaliseCalendarPost(p: Record<string, unknown>): CalendarPost {
  return {
    id: String(p.id ?? ''),
    platform: String(p.platform ?? ''),
    content: String(p.content ?? p.caption ?? ''),
    scheduled_at: String(p.scheduled_at ?? p.scheduled_for ?? ''),
    status: String(p.status ?? ''),
    image_url: (p.image_url as string | null | undefined) ?? null,
  }
}
