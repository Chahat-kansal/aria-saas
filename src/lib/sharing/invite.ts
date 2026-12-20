// PARITY-9 P2 (O3, G4) — the invite email. The owner taps Invite; this sends ONE transactional email
// through the canonical Resend sender (sendEmail in external-apis.ts — logged in email_send_log, returns
// false when RESEND_API_KEY is missing). No new sender, no SMS. When email is not connected the share
// still exists and the owner is told plainly to copy the link and send it themselves.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendEmail } from '@/lib/external-apis'
import type { SubjectKind } from './shares'

const NOUN: Record<SubjectKind, string> = { artifact: 'a document', conversation: 'a chat with Aria', goal: 'a goal' }

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

export function inviteEmailHtml(p: { businessName: string | null; title: string; kind: SubjectKind; role: 'viewer' | 'commenter'; url: string; expiresAt: string }): { subject: string; html: string } {
  const who = p.businessName ? escapeHtml(p.businessName) : 'A business on Aria'
  const until = new Date(p.expiresAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Melbourne' })
  const can = p.role === 'commenter' ? 'view it and leave comments' : 'view it'
  const subject = (p.businessName ? p.businessName : 'Someone') + ' shared ' + NOUN[p.kind] + ' with you: ' + p.title.slice(0, 80)
  const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:28px 20px;color:#101828">
  <p style="margin:0 0 6px;color:#2D5240;font-style:italic;font-weight:600;font-size:18px">Aria</p>
  <h2 style="margin:0 0 10px;font-size:18px">${who} shared ${NOUN[p.kind]} with you</h2>
  <p style="margin:0 0 6px;font-size:15px"><b>${escapeHtml(p.title.slice(0, 200))}</b></p>
  <p style="margin:0 0 20px;color:#475467;font-size:14px">You can ${can}. It shows this one item only, and the link works until ${until} unless it is turned off sooner.</p>
  <a href="${escapeHtml(p.url)}" style="display:inline-block;background:#2D5240;color:#fff;padding:13px 22px;border-radius:10px;text-decoration:none;font-weight:600;font-size:15px">Open</a>
  <p style="margin:22px 0 0;color:#98A2B3;font-size:12px">This link is personal to you — please don't forward it. If you weren't expecting this, you can ignore it.</p>
</div>`
  return { subject, html }
}

export interface InviteDeps { send?: typeof sendEmail; businessName?: (bid: string) => Promise<string | null> }

async function readBusinessName(bid: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from('businesses').select('name').eq('id', bid).limit(1).maybeSingle()
  if (error) { console.error('[sharing/invite] business name not read (email says "A business on Aria"):', error.message); return null }
  const n = (data as { name?: string | null } | null)?.name
  return n && n.trim() ? n.trim().slice(0, 120) : null
}

export async function sendShareInvite(
  p: { businessId: string; to: string; title: string; kind: SubjectKind; role: 'viewer' | 'commenter'; url: string; expiresAt: string },
  deps: InviteDeps = {},
): Promise<{ sent: boolean; note: string | null }> {
  if (!process.env.RESEND_API_KEY && !deps.send) {
    return { sent: false, note: 'Email isn’t connected yet (Connect Resend to send invites). The invite is saved — copy the link below and send it yourself.' }
  }
  const businessName = await (deps.businessName ?? readBusinessName)(p.businessId)
  const { subject, html } = inviteEmailHtml({ businessName, title: p.title, kind: p.kind, role: p.role, url: p.url, expiresAt: p.expiresAt })
  const ok = await (deps.send ?? sendEmail)({ to: p.to, subject, html, from_name: businessName ?? 'Aria' }, { category: 'transactional', businessId: p.businessId })
  return ok
    ? { sent: true, note: null }
    : { sent: false, note: 'The email did not go through. The invite is saved — copy the link below and send it yourself.' }
}
