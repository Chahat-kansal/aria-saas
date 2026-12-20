import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeShareFakeDb, type ShareFakeDb } from './fake-db'

/**
 * PARITY-9 — sharing: private by default, one item per link, revoke is immediate, another business
 * can never read or revoke. Driven through the real lib functions against an in-memory admin client
 * that enforces the live aria_shares CHECKs (fake-db.ts).
 */

let fake: ShareFakeDb
vi.mock('@/lib/supabase-admin', () => ({ get supabaseAdmin() { return fake } }))

const { createShare, resolveShare, revokeShare, listShares, publicShare, ShareError } = await import('./shares')
const { buildSharedView, sharedMessages } = await import('./view')
const { hashShareToken, isShareTokenShape } = await import('./tokens')

const BIZ = 'ff5055a0-c351-4ada-817a-1804961035f3'
const OTHER = '11111111-1111-4111-8111-111111111111'
const USER = '22222222-2222-4222-8222-222222222222'
const ART = '33333333-3333-4333-8333-333333333333'
const VER1 = '44444444-4444-4444-8444-444444444441'
const VER2 = '44444444-4444-4444-8444-444444444442'
const CONV = '55555555-5555-4555-8555-555555555555'
const PRIV = '55555555-5555-4555-8555-555555555556'
const GOAL = '66666666-6666-4666-8666-666666666666'
const FOREIGN_ART = '77777777-7777-4777-8777-777777777777'

function seed() {
  fake = makeShareFakeDb({
    aria_task_outputs: [
      { id: ART, business_id: BIZ, title: 'December BAS pack', status: 'ready', output_kind: 'document', current_version_id: VER1, render_html: '<h1>v1 figures</h1>', created_at: '2026-12-01T00:00:00Z' },
      { id: FOREIGN_ART, business_id: OTHER, title: 'Someone else', status: 'ready', output_kind: 'document', current_version_id: null, render_html: '<h1>secret</h1>', created_at: '2026-12-01T00:00:00Z' },
    ],
    aria_artifact_versions: [
      { id: VER1, business_id: BIZ, artifact_id: ART, version_no: 1 },
      { id: VER2, business_id: BIZ, artifact_id: ART, version_no: 2 },
    ],
    aria_conversations: [
      { id: CONV, business_id: BIZ, title: 'How did December go?', is_incognito: false, deleted_at: null, messages: [
        { role: 'user', content: 'How did December go?', ts: '2026-12-20T01:00:00.000Z' },
        { role: 'assistant', content: 'Old draft answer', ts: '2026-12-20T01:00:05.000Z', superseded_at: '2026-12-20T01:01:00.000Z' },
        { role: 'assistant', content: 'Takings were $41,200.00 [DELIVERABLE:abc]', ts: '2026-12-20T01:01:05.000Z', provenance: { tier: 'pos' }, downloads: [{ url: 'https://x/y.pdf' }] },
        { role: 'system', content: 'internal routing note', ts: '2026-12-20T01:01:06.000Z' },
      ] },
      { id: PRIV, business_id: BIZ, title: 'private', is_incognito: true, deleted_at: null, messages: [] },
    ],
    aria_goals: [
      { id: GOAL, business_id: BIZ, title: 'Christmas trading', instructions: 'Push hampers', target_metric: 'revenue', target_value: '50000', target_unit: 'aud', baseline_value: 30000, period_start: '2026-12-01', period_end: '2026-12-31', status: 'active', archived_at: null, created_by: USER },
    ],
    aria_shares: [],
  })
}

beforeEach(seed)

describe('creating a share', () => {
  it('stores only the SHA-256 of a 256-bit token, as a view-only link pinned to the current version', async () => {
    const { share, token } = await createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: ART, mode: 'link', expiresDays: 7 })
    expect(isShareTokenShape(token)).toBe(true)
    const row = fake.tables.aria_shares![0]!
    expect(row.token_sha256).toBe(hashShareToken(token))
    expect(JSON.stringify(fake.tables.aria_shares)).not.toContain(token)
    expect(share.role).toBe('viewer')
    expect(share.pinned_version_id).toBe(VER1)
    expect(publicShare(share)).not.toHaveProperty('token_sha256')
  })

  it("another business's item is a 404 — the owner's business is the only scope", async () => {
    await expect(createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: FOREIGN_ART, mode: 'link' })).rejects.toMatchObject({ status: 404 })
    expect(fake.tables.aria_shares).toHaveLength(0)
  })

  it('a private (incognito) chat can never be shared', async () => {
    await expect(createShare({ businessId: BIZ, userId: USER, kind: 'conversation', subjectId: PRIV, mode: 'link' })).rejects.toBeInstanceOf(ShareError)
    expect(fake.tables.aria_shares).toHaveLength(0)
  })

  it('a link is always view-only, whatever role the request asks for', async () => {
    const { share } = await createShare({ businessId: BIZ, userId: USER, kind: 'goal', subjectId: GOAL, mode: 'link', role: 'editor' })
    expect(share.role).toBe('viewer')
  })

  it('expiry is one of 1/7/30/90 days and always inside the table\'s 90-day cap', async () => {
    const now = new Date('2026-12-21T00:00:00Z')
    const { share } = await createShare({ businessId: BIZ, userId: USER, kind: 'goal', subjectId: GOAL, mode: 'link', expiresDays: 365 }, undefined, now)
    const days = (new Date(share.expires_at).getTime() - now.getTime()) / 86_400_000
    expect(days).toBeGreaterThan(29); expect(days).toBeLessThan(30)
  })
})

describe('opening and revoking a share', () => {
  it('a live link resolves and counts the visit; a REVOKED link resolves to nothing (the page 404s)', async () => {
    const { share, token } = await createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: ART, mode: 'link' })
    expect((await resolveShare(token, undefined, new Date(), { touch: true }))?.id).toBe(share.id)
    expect(fake.tables.aria_shares![0]!.access_count).toBe(1)
    await revokeShare(BIZ, USER, share.id)
    expect(await resolveShare(token)).toBeNull()
  })

  it('an expired link resolves to nothing', async () => {
    const { token } = await createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: ART, mode: 'link', expiresDays: 1 })
    expect(await resolveShare(token, undefined, new Date(Date.now() + 2 * 86_400_000))).toBeNull()
  })

  it('a malformed or unknown token never reaches a lookup result', async () => {
    expect(await resolveShare('../../etc')).toBeNull()
    expect(await resolveShare('A'.repeat(43))).toBeNull()
  })

  it("another business cannot revoke or list this business's share", async () => {
    const { share, token } = await createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: ART, mode: 'link' })
    await expect(revokeShare(OTHER, USER, share.id)).rejects.toMatchObject({ status: 404 })
    expect(await listShares(OTHER, 'artifact', ART)).toEqual([])
    expect(await resolveShare(token)).not.toBeNull()
  })

  it('a database error is an error, never "not found" (RULE 7)', async () => {
    fake.fail.add('aria_shares')
    await expect(resolveShare('A'.repeat(43))).rejects.toThrow(/Could not read the share/)
  })
})

describe('what a shared link shows — the one item, nothing else', () => {
  it('a shared chat shows the visible thread as it was when shared: no superseded drafts, no system rows, no provenance/downloads, no sentinels, nothing later', async () => {
    const msgs = sharedMessages(fake.tables.aria_conversations![0]!.messages, '2026-12-20T01:05:00.000Z')
    expect(msgs).toEqual([
      { role: 'user', text: 'How did December go?' },
      { role: 'assistant', text: 'Takings were $41,200.00' },
    ])
    expect(sharedMessages(fake.tables.aria_conversations![0]!.messages, '2026-12-20T01:00:30.000Z')).toEqual([{ role: 'user', text: 'How did December go?' }])
  })

  it('the conversation view is a closed DTO — no ids, business, provenance or download URLs', async () => {
    const { share } = await createShare({ businessId: BIZ, userId: USER, kind: 'conversation', subjectId: CONV, mode: 'link' })
    const v = await buildSharedView({ ...share, created_at: '2026-12-21T00:00:00Z' })
    expect(Object.keys(v!).sort()).toEqual(['as_of', 'kind', 'messages', 'title'])
    const json = JSON.stringify(v)
    for (const leak of [BIZ, CONV, 'provenance', 'https://x/y.pdf', 'internal routing note', 'Old draft answer', 'DELIVERABLE']) expect(json).not.toContain(leak)
  })

  it('a chat made private after sharing stops showing', async () => {
    const { share } = await createShare({ businessId: BIZ, userId: USER, kind: 'conversation', subjectId: CONV, mode: 'link' })
    fake.tables.aria_conversations![0]!.is_incognito = true
    expect(await buildSharedView(share)).toBeNull()
  })

  it('an artifact link keeps showing the version that was shared, even after the owner edits it', async () => {
    const { share } = await createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: ART, mode: 'link' })
    fake.tables.aria_task_outputs![0]!.current_version_id = VER2
    fake.tables.aria_task_outputs![0]!.render_html = '<h1>v2 NEW figures</h1>'
    const download = vi.fn(async () => Buffer.from('<h1>v1 figures</h1>'))
    const v = await buildSharedView(share, undefined, { download })
    expect(download).toHaveBeenCalledWith(BIZ, ART, 1, 'artifact.html', expect.anything())
    expect(v).toMatchObject({ kind: 'artifact', html: '<h1>v1 figures</h1>', version_no: 1 })
    expect(JSON.stringify(v)).not.toContain('v2 NEW')
  })

  it('a goal view carries the goal fields only (no baseline, creator or business)', async () => {
    const { share } = await createShare({ businessId: BIZ, userId: USER, kind: 'goal', subjectId: GOAL, mode: 'link' })
    const v = await buildSharedView(share)
    expect(Object.keys(v!).sort()).toEqual(['instructions', 'kind', 'period_end', 'period_start', 'status', 'target_metric', 'target_unit', 'target_value', 'title'])
    expect(v).toMatchObject({ target_value: 50000 })
  })
})

describe('the shared page itself', () => {
  const notFound = (): never => { throw new Error('NEXT_NOT_FOUND') }
  it('a revoked link is a real 404 (notFound), not an empty page', async () => {
    const { loadSharedPage } = await import('./view')
    const { share, token } = await createShare({ businessId: BIZ, userId: USER, kind: 'goal', subjectId: GOAL, mode: 'link' })
    await expect(loadSharedPage(token, notFound)).resolves.toMatchObject({ view: { kind: 'goal', title: 'Christmas trading' } })
    await revokeShare(BIZ, USER, share.id)
    await expect(loadSharedPage(token, notFound)).rejects.toThrow(/NEXT_NOT_FOUND/)
  })

  it('a goal archived after sharing is a 404 too', async () => {
    const { loadSharedPage } = await import('./view')
    const { token } = await createShare({ businessId: BIZ, userId: USER, kind: 'goal', subjectId: GOAL, mode: 'link' })
    fake.tables.aria_goals![0]!.archived_at = '2026-12-21T00:00:00Z'
    await expect(loadSharedPage(token, notFound)).rejects.toThrow(/NEXT_NOT_FOUND/)
  })

  it('is never indexed and sends no referrer', async () => {
    const { SHARED_PAGE_METADATA } = await import('./view')
    expect(SHARED_PAGE_METADATA.robots).toMatchObject({ index: false, follow: false })
    expect(SHARED_PAGE_METADATA.referrer).toBe('no-referrer')
  })

  it('the page file uses that metadata and that loader (no second, drifting copy)', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('src/app/share/v/[token]/page.tsx', 'utf8')
    expect(src).toMatch(/export const metadata: Metadata = SHARED_PAGE_METADATA/)
    expect(src).toMatch(/await loadSharedPage\(params\.token, notFound\)/)
    expect(src).toMatch(/export const dynamic = 'force-dynamic'/)
  })
})

describe('P2 — invites by email with a role', () => {
  it('an invite needs a real email, stores it lowercased, and keeps the chosen role', async () => {
    await expect(createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: ART, mode: 'invite', role: 'commenter' })).rejects.toMatchObject({ status: 400 })
    const { share } = await createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: ART, mode: 'invite', role: 'commenter', email: ' Accountant@Example.com ' })
    expect(share).toMatchObject({ mode: 'invite', role: 'commenter', invitee_email: 'accountant@example.com' })
  })

  it('editor invites are refused (outsiders do not get to edit — parked), and nothing is written', async () => {
    await expect(createShare({ businessId: BIZ, userId: USER, kind: 'goal', subjectId: GOAL, mode: 'invite', role: 'editor', email: 'm@example.com' })).rejects.toMatchObject({ status: 400 })
    expect(fake.tables.aria_shares).toHaveLength(0)
  })

  it('the email goes through the canonical transactional sender, carries the personal link, and escapes the title', async () => {
    const { sendShareInvite } = await import('./invite')
    const send = vi.fn(async () => true)
    const r = await sendShareInvite({ businessId: BIZ, to: 'acct@example.com', title: 'BAS <script>x</script>', kind: 'artifact', role: 'commenter', url: 'https://www.ariaos.site/share/v/TOKEN', expiresAt: '2027-01-20T00:00:00Z' },
      { send, businessName: async () => 'Sip Café' })
    expect(r).toEqual({ sent: true, note: null })
    const [params, opts] = send.mock.calls[0] as unknown as [{ to: string; subject: string; html: string }, { category: string; businessId: string }]
    expect(params.to).toBe('acct@example.com')
    expect(opts).toEqual({ category: 'transactional', businessId: BIZ })
    expect(params.html).toContain('https://www.ariaos.site/share/v/TOKEN')
    expect(params.html).toContain('view it and leave comments')
    expect(params.html).not.toContain('<script>')
    expect(params.subject).toContain('Sip Café shared a document with you')
  })

  it('with email not connected, nothing is sent and the owner is told to send the link themselves', async () => {
    const { sendShareInvite } = await import('./invite')
    const prev = process.env.RESEND_API_KEY
    delete process.env.RESEND_API_KEY
    try {
      const r = await sendShareInvite({ businessId: BIZ, to: 'a@example.com', title: 't', kind: 'goal', role: 'viewer', url: 'u', expiresAt: '2027-01-20T00:00:00Z' })
      expect(r.sent).toBe(false)
      expect(r.note).toMatch(/Connect Resend/)
    } finally { if (prev !== undefined) process.env.RESEND_API_KEY = prev }
  })

  it('a failed send is reported as not sent — never as sent', async () => {
    const { sendShareInvite } = await import('./invite')
    const r = await sendShareInvite({ businessId: BIZ, to: 'a@example.com', title: 't', kind: 'goal', role: 'viewer', url: 'u', expiresAt: '2027-01-20T00:00:00Z' },
      { send: async () => false, businessName: async () => null })
    expect(r.sent).toBe(false)
  })
})

describe('P3 — Aria-made starter recipes', () => {
  it('every recipe is a question or a "make me" — none asks Aria to send, spend or change anything', async () => {
    const { STARTER_RECIPES } = await import('./recipes')
    expect(STARTER_RECIPES.length).toBeGreaterThanOrEqual(8)
    for (const r of STARTER_RECIPES) {
      expect(r.prompt).not.toMatch(/\b(send|text|sms|email them|post|order (it|them|now)|place an order|change (the )?prices?|set (the )?prices?|refund|pay|transfer|delete|publish)\b/i)
      expect(new Set(STARTER_RECIPES.map(x => x.id)).size).toBe(STARTER_RECIPES.length)
    }
  })

  it('no recipe carries any business\'s data (ids, names, emails, figures)', async () => {
    const { STARTER_RECIPES } = await import('./recipes')
    const json = JSON.stringify(STARTER_RECIPES)
    expect(json).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-|@|\$\d|Sip/)
  })

  it('filters by vertical, and an unknown industry gets every recipe (never a guess)', async () => {
    const { recipesFor, STARTER_RECIPES, verticalOf } = await import('./recipes')
    expect(recipesFor(null)).toHaveLength(STARTER_RECIPES.length)
    expect(verticalOf('Liquor store')).toBe('retail')
    expect(recipesFor('Bottle shop').map(r => r.id)).not.toContain('waste-watch')
    expect(recipesFor('Café').map(r => r.id)).toContain('waste-watch')
  })
})

describe('P4 — comments on shared items, and the invite role enforced', () => {
  it('a VIEWER invite cannot comment (403) and is not shown comments; a public link likewise', async () => {
    const { addShareComment, listShareComments } = await import('./comments')
    const viewer = (await createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: ART, mode: 'invite', role: 'viewer', email: 'v@example.com' })).share
    const link = (await createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: ART, mode: 'link' })).share
    for (const s of [viewer, link]) {
      await expect(addShareComment(s, 'hello')).rejects.toMatchObject({ status: 403 })
      expect(await listShareComments(s)).toBeNull()
    }
    expect(fake.tables.aria_share_comments ?? []).toHaveLength(0)
  })

  it('a COMMENTER can comment; sees the owner\'s comments and their own, never another invitee\'s', async () => {
    const { addShareComment, listShareComments, addOwnerComment, listOwnerComments } = await import('./comments')
    const a = (await createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: ART, mode: 'invite', role: 'commenter', email: 'a@example.com' })).share
    const b = (await createShare({ businessId: BIZ, userId: USER, kind: 'artifact', subjectId: ART, mode: 'invite', role: 'commenter', email: 'b@example.com' })).share
    await addOwnerComment(BIZ, USER, 'artifact', ART, 'Please check the GST line')
    await addShareComment(a, 'Line 1A looks right')
    await addShareComment(b, 'B private note')
    const seenByA = (await listShareComments(a))!
    expect(seenByA.map(c => c.body)).toEqual(['Please check the GST line', 'Line 1A looks right'])
    expect(seenByA[1]).toMatchObject({ author: 'a@example.com', mine: true })
    expect(JSON.stringify(seenByA)).not.toContain('B private note')
    expect((await listOwnerComments(BIZ, 'artifact', ART)).map(c => c.body)).toHaveLength(3)
    expect(fake.tables.aria_share_comments!.find(c => c.body === 'Line 1A looks right')).toMatchObject({ version_id: VER1, share_id: a.id })
  })

  it('a revoked commenter invite can no longer comment', async () => {
    const { addShareComment } = await import('./comments')
    const a = (await createShare({ businessId: BIZ, userId: USER, kind: 'goal', subjectId: GOAL, mode: 'invite', role: 'commenter', email: 'a@example.com' })).share
    const revoked = await revokeShare(BIZ, USER, a.id)
    await expect(addShareComment(revoked, 'late')).rejects.toMatchObject({ status: 403 })
  })

  it("another business cannot read or write comments on this business's item", async () => {
    const { listOwnerComments, addOwnerComment } = await import('./comments')
    await expect(listOwnerComments(OTHER, 'artifact', ART)).rejects.toMatchObject({ status: 404 })
    await expect(addOwnerComment(OTHER, USER, 'artifact', ART, 'x')).rejects.toMatchObject({ status: 404 })
  })

  it('empty and oversize comments are refused before any write', async () => {
    const { addOwnerComment } = await import('./comments')
    await expect(addOwnerComment(BIZ, USER, 'goal', GOAL, '   ')).rejects.toMatchObject({ status: 400 })
    await expect(addOwnerComment(BIZ, USER, 'goal', GOAL, 'x'.repeat(4001))).rejects.toMatchObject({ status: 400 })
    expect(fake.tables.aria_share_comments ?? []).toHaveLength(0)
  })
})
