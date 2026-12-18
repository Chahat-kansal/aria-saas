// LIVE-REPAIR-4 C4 — the supplier "Apply for partnership" request.
// It used to POST to /api/contact with no name/email, which that route always rejects (400), and the
// page said "Application sent" regardless. It now sends the signed-in owner's name and email (the
// fields /api/contact requires) and reports whether the request actually succeeded.
// /api/contact itself is unchanged.

export interface PartnershipUser {
  email?: string | null
  user_metadata?: Record<string, unknown> | null
}

export type PartnershipResult = { ok: true } | { ok: false; error: string }

export async function applyForPartnership(
  supplierDisplayName: string,
  user: PartnershipUser | null,
  fetchFn: typeof fetch = fetch,
): Promise<PartnershipResult> {
  const email = (user?.email ?? '').trim()
  if (!email) return { ok: false, error: 'Sign in again to apply for a partnership' }
  const meta = user?.user_metadata ?? {}
  const metaName = [meta.full_name, meta.name].find((v): v is string => typeof v === 'string' && v.trim() !== '')
  const name = (metaName ?? email.split('@')[0]).trim()

  try {
    const res = await fetchFn('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        email,
        to: 'partnerships@ariaos.site',
        subject: `Partnership application: ${supplierDisplayName}`,
        message: `User is applying for partnership with ${supplierDisplayName}.`,
      }),
    })
    if (res.ok) return { ok: true }
    const body = await res.json().catch(() => null) as { error?: unknown } | null
    return { ok: false, error: typeof body?.error === 'string' && body.error ? body.error : 'Application could not be sent' }
  } catch {
    return { ok: false, error: 'Application could not be sent' }
  }
}
