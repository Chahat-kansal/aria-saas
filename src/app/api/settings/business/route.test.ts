import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

// LIVE-REPAIR-3 C5 — the settings page sends owner_phone + alert_sms_enabled (the "SMS alerts"
// toggle and "Mobile for SMS alerts"), which alerts.ts and cron/xero-sync read from businesses.
// The route ignored both, so neither ever saved.
//
// MUTATION CHECK: delete the two `payload.owner_phone` / `payload.alert_sms_enabled` lines in
// route.ts and the first test goes red.

const updates: Array<Record<string, unknown>> = []

// Who may save is owner-only.test.ts; here the owner is signed in.
vi.mock('@/lib/staff/owner-only', () => ({ requireOwner: async () => ({ ok: true, user_id: 'user-1', business_id: 'biz-1' }) }))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => {
      const q = { select: () => q, eq: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data: { business_id: 'b1' }, error: null }) }
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: () => ({ update: (r: Record<string, unknown>) => ({ eq: async () => { updates.push(r); return { error: null } } }) }) },
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

beforeEach(() => { updates.length = 0 })

async function patch(body: unknown) {
  const { PATCH } = await import('./route')
  return (PATCH as unknown as (r: Request) => Promise<Response>)(new Request('http://t/api/settings/business', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}

describe('settings/business saves the SMS alert settings', () => {
  it('writes owner_phone and alert_sms_enabled', async () => {
    const res = await patch({ name: 'Sip', owner_phone: ' +61400000000 ', alert_sms_enabled: true })
    expect(res.status).toBe(200)
    expect(updates[0]).toMatchObject({ name: 'Sip', owner_phone: '+61400000000', alert_sms_enabled: true })
  })
  it('a blank phone clears to null; omitted keys are not written', async () => {
    await patch({ owner_phone: null, alert_sms_enabled: false })
    expect(updates[0]).toEqual({ owner_phone: null, alert_sms_enabled: false })
    await patch({ name: 'Only name' })
    expect(updates[1]).toEqual({ name: 'Only name' })
  })
  it('GET returns them and the page loads them back (so a save never blanks them)', () => {
    const route = readFileSync(join(__dirname, 'route.ts'), 'utf8')
    expect(route).toContain('weekly_revenue_target, owner_phone, alert_sms_enabled')
    const page = readFileSync(join(__dirname, '../../../dashboard/settings/page.tsx'), 'utf8')
    // M23 — the form is filled by useFill from the shared answer; the two settings are still in what it fills.
    expect(page).toContain("ownerPhone: biz.owner_phone ?? ''"); expect(page).toContain('setOwnerPhone(f.ownerPhone)')
    expect(page).toContain('notifSMS: !!biz.alert_sms_enabled'); expect(page).toContain('setNotifSMS(f.notifSMS)')
  })
})
