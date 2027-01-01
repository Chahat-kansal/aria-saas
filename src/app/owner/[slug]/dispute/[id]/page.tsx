import { notFound, redirect } from 'next/navigation'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { resolveMembership } from '@/lib/access/membership'
import { loadPack, type Pack } from '@/lib/payments/dispute-pack'
import { SaveCopy } from '@/components/public/SaveCopy'
import { BORDER, INK, SUBTEXT } from '@/app/owner/theme'

export const dynamic = 'force-dynamic'

/** M99 — the evidence for one disputed card payment, to check, print or save as a PDF, and add in Stripe yourself. Owner only. */
export default async function DisputePage({ params }: { params: Promise<{ slug: string; id: string }> | { slug: string; id: string } }) {
  const { slug, id } = 'then' in params ? await params : params
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) redirect('/login')
  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) notFound()
  const wrap = { padding: '20px 20px 40px', color: INK } as const, soft = { color: SUBTEXT, fontSize: 14, lineHeight: 1.5 } as const
  if (!(await resolveMembership(user.id, bid))?.is_owner) return <div style={wrap}><p style={soft}>Only the owner can open the evidence for a dispute.</p></div>
  let pack: Pack | null = null, failed = false
  try { pack = await loadPack(bid, id) } catch (e) { failed = true; console.error('[dispute-pack]', (e as Error).message) }
  if (failed) return <div style={wrap}><p role="alert" style={soft}>Part of this could not be read just now, so it is not shown. Open it again in a minute.</p></div>
  if (!pack) notFound()
  const h2 = { fontSize: 16, fontWeight: 700, margin: '26px 0 6px' } as const, line = { borderTop: '1px solid ' + BORDER, padding: '8px 0', fontSize: 14, lineHeight: 1.45 } as const
  return (
    <div style={wrap}>
      {/* On paper: this page only, without the app around it. */}
      <style>{'@media print { html, body { background: #fff !important } body * { visibility: hidden } #pack, #pack * { visibility: visible } #pack { position: absolute; left: 0; top: 0; width: 100% } #pack .no-print { display: none !important } #pack section { break-inside: avoid } }'}</style>
      <article id="pack">
        <div className="no-print" style={{ border: '1px solid ' + BORDER, borderRadius: 12, background: '#fff', padding: 14, marginBottom: 20, fontSize: 14, lineHeight: 1.5 }}>
          <b>Check every line, then add it in Stripe, under Disputes.</b> Aria has not sent this to anyone. {pack.says}
          <SaveCopy />
        </div>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{pack.title}</h1>
        <p style={{ ...soft, margin: '6px 0 0' }}>{pack.shop}{pack.abn ? `, ABN ${pack.abn}` : ''}. Put together {pack.made}.</p>
        {pack.parts.map(p => (
          <section key={p.title}>
            <h2 style={h2}>{p.title}</h2>
            {p.rows.map(r => (
              <div key={r.label} style={{ ...line, display: 'flex', justifyContent: 'space-between', gap: 16 }}>
                <span style={{ color: SUBTEXT, flexShrink: 0 }}>{r.label}</span>
                <span style={{ textAlign: 'right', overflowWrap: 'anywhere', minWidth: 0, color: r.value === null ? SUBTEXT : INK }}>{r.value ?? 'Not recorded'}</span>
              </div>
            ))}
            {p.lines?.map((l, i) => <div key={i} style={{ ...line, display: 'flex', justifyContent: 'space-between', gap: 16 }}><span style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{l.qty} x {l.name}</span><span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{l.amount ?? 'Price not recorded'}</span></div>)}
            {p.messages && (p.messages.length ? p.messages.map((m, i) => <div key={i} style={line}><div style={{ color: SUBTEXT }}>{m.how}, {m.at}</div><div style={{ overflowWrap: 'anywhere' }}>{m.text}</div></div>) : <div style={{ ...line, color: SUBTEXT }}>None on record</div>)}
          </section>
        ))}
        {pack.missing.length > 0 && (
          <section className="no-print">
            <h2 style={h2}>Aria has no record of</h2>
            <p style={{ ...soft, margin: '0 0 6px' }}>If you have any of this, add it in Stripe yourself. A photo, a signed slip or a message on your own phone all count.</p>
            <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14, lineHeight: 1.6 }}>{pack.missing.map(m => <li key={m}>{m}</li>)}</ul>
          </section>
        )}
      </article>
    </div>
  )
}
