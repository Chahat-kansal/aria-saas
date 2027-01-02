import PoweredBy from '@/components/brand/PoweredBy'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ReadOnlyProvider } from '@/contexts/ReadOnlyContext'
import { getRevenueForWindow } from '@/lib/aria/revenue-snapshot'
import { DEFAULT_TZ, todayAEST, addDaysYmd, toAESTStart, toAESTEnd } from '@/lib/date-au'

// Turning a link off, or its last day, must count on the very next open.
export const dynamic = 'force-dynamic'

async function getSharedData(token: string) {
  const { data: link } = await supabaseAdmin
    .from('dashboard_share_links')
    .select('id, business_id, label, pages_allowed, expires_at, is_active, access_count')
    .eq('token', token).maybeSingle()

  if (!link || !link.is_active) return null
  if (link.expires_at && new Date(link.expires_at as string) < new Date()) return null

  await supabaseAdmin.from('dashboard_share_links').update({
    access_count: ((link.access_count as number) ?? 0) + 1,
    last_accessed_at: new Date().toISOString(),
  }).eq('id', link.id)

  // INTEL-COMPUTE-2 — completed sales only, in the venue's own day. EXTERNAL-1: through the one revenue reader,
  // which pages. This read stopped at the database's 1,000-row limit, so a busy venue's 30 days came out low
  // on the page it sends to its accountant.
  const bid = link.business_id as string
  const { data: biz, error: readErr } = await supabaseAdmin.from('businesses').select('id, name, trading_name, city, industry, timezone').eq('id', bid).maybeSingle()
  if (readErr) console.error('[shared] read failed:', readErr.message)
  const tz = (biz?.timezone as string | null) ?? null
  const yday = addDaysYmd(todayAEST(tz), -1)
  const [yesterday, month] = await Promise.all([
    getRevenueForWindow(bid, toAESTStart(yday, tz), toAESTEnd(yday, tz)),
    getRevenueForWindow(bid, new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(), new Date().toISOString()),
  ])

  return {
    biz,
    label: link.label as string,
    pages: (link.pages_allowed as string[]) ?? [],
    yesterday_revenue: yesterday.revenue,
    yesterday_count: yesterday.transaction_count,
    monthly_revenue: month.revenue,
  }
}

export default async function SharedPage({ params }: { params: { token: string } }) {
  const data = await getSharedData(params.token)

  if (!data) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0E1611', fontFamily: 'system-ui,sans-serif' }}>
        <div style={{ textAlign: 'center', color: '#F5F3EC', padding: '40px 24px' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
          <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>Link expired or invalid</h1>
          <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.7)', maxWidth: 340, margin: '0 auto', lineHeight: 1.6 }}>
            This link has expired or is invalid. Ask the business owner for a new link.
          </p>
        </div>
      </div>
    )
  }

  const bizName = (data.biz?.trading_name ?? data.biz?.name) as string | null ?? 'Business'
  const today = new Date().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: (data.biz?.timezone as string | null) || DEFAULT_TZ })

  const card = (label: string, value: string, sub: string) => (
    <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, padding: '16px 18px' }}>
      <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, color: '#7FB897', lineHeight: 1 }}>{value}</div>
      <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)', marginTop: 4 }}>{sub}</div>
    </div>
  )

  return (
    <ReadOnlyProvider>
    <div style={{ minHeight: '100vh', background: '#0E1611', fontFamily: 'system-ui,-apple-system,sans-serif', color: '#F5F3EC' }}>
      {/* Top bar */}
      <div style={{ background: 'rgba(255,255,255,0.03)', borderBottom: '1px solid rgba(255,255,255,0.07)', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontFamily: 'Georgia,serif', fontStyle: 'italic', fontSize: 18, color: '#7FB897' }}>Aria OS</span>
          <span style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>·</span>
          <span style={{ fontSize: 14, fontWeight: 600 }}>{bizName}</span>
        </div>
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)' }}>{today} · Read-only view</div>
      </div>

      <div style={{ maxWidth: 900, margin: '0 auto', padding: '32px 20px' }}>
        <div style={{ marginBottom: 28 }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 4 }}>{data.label}</h1>
          <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.7)' }}>
            Shared business intelligence for {bizName}{data.biz?.city ? `, ${data.biz.city}` : ''}
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14, marginBottom: 32 }}>
          {card('Yesterday revenue', `A$${data.yesterday_revenue.toFixed(2)}`, `${data.yesterday_count} transactions`)}
          {card('Last 30 days', `A$${data.monthly_revenue.toFixed(2)}`, 'Rolling 30-day total')}
          {card('Daily average', `A$${(data.monthly_revenue / 30).toFixed(2)}`, 'Based on last 30 days')}
        </div>

        {data.pages.length > 0 && (
          <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 14, padding: '20px 24px', marginBottom: 32 }}>
            <h2 style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Sections included in this share</h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {data.pages.map(p => (
                <span key={p} style={{ padding: '5px 12px', borderRadius: 99, background: 'rgba(127,184,151,0.1)', border: '1px solid rgba(127,184,151,0.2)', fontSize: 12, color: '#7FB897' }}>{p}</span>
              ))}
            </div>
          </div>
        )}

        <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 20, fontSize: 12, color: 'rgba(255,255,255,0.7)', textAlign: 'center' }}>
          This is a read-only view shared by {bizName}. Data refreshes daily.<PoweredBy of={data.biz?.id as string | undefined} before=" · " words="Powered by Aria OS" />
        </div>
      </div>
    </div>
    </ReadOnlyProvider>
  )
}
