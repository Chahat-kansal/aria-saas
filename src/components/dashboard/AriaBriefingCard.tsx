'use client'
import { useState, useEffect, useRef, useCallback } from 'react'
import { BlockRenderer } from '@/components/dashboard/BlockRenderer'
import type { AskBlock } from '@/lib/aria/ask-types'
import { useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { briefingCardState, shouldAutoGenerate } from '@/components/dashboard/briefing-card-state'
import { briefingSourceLabel } from '@/lib/aria/briefing-source'

/* ─── Types ─────────────────────────────────────────────────── */
interface BriefingLayout {
  mood: 'urgent' | 'positive' | 'strategic' | 'split' | 'external'
  lead_type: 'metric' | 'alert' | 'question' | 'debate' | 'context'
  lead_value: string
  lead_label: string
  accent: 'red' | 'green' | 'amber' | 'violet' | 'blue'
  show_debate_first: boolean
  highlight_metrics: string[]
  section_order: string[]
}
interface Contested { topic: string; optimist_view: string; critic_view: string; strategist_view: string }
interface BriefingResponse {
  briefing: string; council_mode: boolean
  /** FIX-ROUND-4A P3 — additive fields the route already sends; they decide the header's source label. */
  setup_mode?: boolean; from_cache?: boolean; generated_at?: string | null
  ask_blocks?: AskBlock[]
  consensus?: string[]; contested?: Contested[]
  confidence_map?: Record<string, string>
  layout?: BriefingLayout
}

/* ─── Accent palette (council decides which) ─────────────────── */
const ACCENTS: Record<string, { main: string; dim: string; border: string; glow: string }> = {
  red:    { main: '#F87171', dim: 'rgba(248,113,113,0.1)',  border: 'rgba(248,113,113,0.25)',  glow: 'rgba(248,113,113,0.15)' },
  green:  { main: '#7FB897', dim: 'rgba(127,184,151,0.1)',  border: 'rgba(127,184,151,0.25)',  glow: 'rgba(127,184,151,0.12)' },
  amber:  { main: '#F59E0B', dim: 'rgba(245,158,11,0.1)',   border: 'rgba(245,158,11,0.25)',   glow: 'rgba(245,158,11,0.12)'  },
  violet: { main: '#A78BFA', dim: 'rgba(167,139,250,0.1)',  border: 'rgba(167,139,250,0.25)',  glow: 'rgba(167,139,250,0.12)' },
  blue:   { main: '#60A5FA', dim: 'rgba(96,165,250,0.1)',   border: 'rgba(96,165,250,0.25)',   glow: 'rgba(96,165,250,0.12)'  },
}
const FALLBACK_LAYOUT: BriefingLayout = {
  mood: 'strategic', lead_type: 'metric', lead_value: '', lead_label: 'Today',
  accent: 'green', show_debate_first: false, highlight_metrics: [],
  section_order: ['lead', 'briefing', 'consensus', 'debate', 'confidence'],
}

/* ─── Helpers ────────────────────────────────────────────────── */
function parseBriefing(text: string) {
  const result: { type: 'heading' | 'bold' | 'text' | 'br'; content: string }[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) { result.push({ type: 'br', content: '' }); continue }
    // BRIEF-FIX-1 (BUG 2) — literal "#"/"##"/"###" markdown headings were falling through to
    // plain-text rendering (the "#" itself showed up as text). This surface already renders
    // markdown-lite properly for bold/heading-colon syntax; this extends the same treatment to
    // ATX-style headings instead of stripping them at the source, so the visual heading survives.
    const atxHeading = line.match(/^#{1,6}\s+(.+)$/)
    if (atxHeading) {
      result.push({ type: 'heading', content: atxHeading[1].trim() })
      continue
    }
    const hm = line.match(/^\*\*(.+?):\*\*(.*)$/)
    if (hm) {
      result.push({ type: 'heading', content: hm[1] })
      if (hm[2].trim()) result.push({ type: 'text', content: hm[2].trim() })
      continue
    }
    const segs = line.split(/(\*\*[^*]+\*\*)/)
    for (const s of segs) {
      if (s.startsWith('**') && s.endsWith('**'))
        result.push({ type: 'bold', content: s.slice(2, -2) })
      else if (s) result.push({ type: 'text', content: s })
    }
    result.push({ type: 'br', content: '' })
  }
  return result
}

/* ─── Sub-components ─────────────────────────────────────────── */
function LeadBlock({ layout, accent }: { layout: BriefingLayout; accent: typeof ACCENTS[string] }) {
  if (!layout.lead_value) return null
  if (layout.lead_type === 'alert') return (
    <div style={{ margin: '0 0 16px', padding: '14px 18px', borderRadius: 12, background: accent.dim, border: `1px solid ${accent.border}`, display: 'flex', alignItems: 'center', gap: 12 }}>
      <span style={{ fontSize: 22 }}>⚠️</span>
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, color: accent.main, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 3 }}>{layout.lead_label}</div>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'rgba(255,255,255,0.9)' }}>{layout.lead_value}</div>
      </div>
    </div>
  )
  if (layout.lead_type === 'question') return (
    <div style={{ margin: '0 0 16px', padding: '14px 18px', borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: `1px solid ${accent.border}` }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: accent.main, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>Key Decision</div>
      <div style={{ fontSize: 14, fontWeight: 600, color: 'rgba(255,255,255,0.9)', lineHeight: 1.5 }}>❓ {layout.lead_value}</div>
    </div>
  )
  if (layout.lead_type === 'context') return (
    <div style={{ margin: '0 0 16px', padding: '12px 16px', borderRadius: 12, background: accent.dim, border: `1px solid ${accent.border}`, display: 'flex', alignItems: 'center', gap: 10 }}>
      <span style={{ fontSize: 18 }}>🌐</span>
      <div>
        <div style={{ fontSize: 10, fontWeight: 700, color: accent.main, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 2 }}>External · {layout.lead_label}</div>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.85)' }}>{layout.lead_value}</div>
      </div>
    </div>
  )
  // Default: big metric
  return (
    <div style={{ margin: '0 0 16px', display: 'flex', alignItems: 'baseline', gap: 10 }}>
      <div style={{ fontSize: 36, fontWeight: 800, color: accent.main, fontVariantNumeric: 'tabular-nums', lineHeight: 1, letterSpacing: '-0.02em' }}>{layout.lead_value}</div>
      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', fontWeight: 500 }}>{layout.lead_label}</div>
    </div>
  )
}

function MetricChips({ metrics, accent }: { metrics: string[]; accent: typeof ACCENTS[string] }) {
  if (!metrics.length) return null
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
      {metrics.map((m, i) => (
        <span key={i} style={{ padding: '3px 10px', borderRadius: 20, background: accent.dim, border: `1px solid ${accent.border}`, fontSize: 11, fontWeight: 700, color: accent.main }}>
          {m}
        </span>
      ))}
    </div>
  )
}

function BriefingText({ text, accent }: { text: string; accent: typeof ACCENTS[string] }) {
  const parts = parseBriefing(text)
  return (
    <div style={{ fontSize: 13.5, lineHeight: 1.78, color: 'rgba(255,255,255,0.82)', marginBottom: 14 }}>
      {parts.map((p, i) => {
        if (p.type === 'br') return <br key={i} />
        if (p.type === 'heading') return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, marginBottom: 4 }}>
            <div style={{ width: 3, height: 14, borderRadius: 2, background: accent.main, flexShrink: 0 }} />
            <span style={{ fontSize: 12, fontWeight: 700, color: accent.main }}>{p.content}</span>
          </div>
        )
        if (p.type === 'bold') return <strong key={i} style={{ color: 'rgba(255,255,255,0.95)' }}>{p.content}</strong>
        return <span key={i}>{p.content}</span>
      })}
    </div>
  )
}

function ConsensusBlock({ items, accent }: { items: string[]; accent: typeof ACCENTS[string] }) {
  if (!items.length) return null
  return (
    <div style={{ padding: '12px 14px', borderRadius: 10, background: 'rgba(127,184,151,0.04)', border: '1px solid rgba(127,184,151,0.12)', marginBottom: 12 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: 'rgba(127,184,151,0.7)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>All 3 Brains Agree</div>
      {items.slice(0, 4).map((item, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: i < items.length - 1 ? 7 : 0 }}>
          <span style={{ color: '#7FB897', fontSize: 11, flexShrink: 0, marginTop: 2 }}>✓</span>
          <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)', lineHeight: 1.55 }}>{item}</span>
        </div>
      ))}
    </div>
  )
}

function DebateBlock({ items, prominent }: { items: Contested[]; prominent: boolean }) {
  if (!items.length) return null
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>
        ⚡ {prominent ? 'The Big Split — Brains Disagree' : 'Split Decisions'}
      </div>
      {items.slice(0, prominent ? 2 : 1).map((item, i) => (
        <div key={i} style={{ marginBottom: 10, padding: '12px 14px', borderRadius: 12, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)' }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'rgba(255,255,255,0.85)', marginBottom: 10 }}>{item.topic}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {[
              { view: item.optimist_view, color: '#7FB897', icon: '🌱', label: 'Growth' },
              { view: item.critic_view,   color: '#F87171', icon: '⚠️', label: 'Risk'   },
              { view: item.strategist_view, color: '#A78BFA', icon: '🎯', label: 'Strategy' },
            ].filter(b => b.view).map(brain => (
              <div key={brain.label} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.02)', border: `1px solid ${brain.color}20` }}>
                <span style={{ fontSize: 10 }}>{brain.icon}</span>
                <div>
                  <span style={{ fontSize: 9, fontWeight: 700, color: brain.color, textTransform: 'uppercase', letterSpacing: '0.08em', marginRight: 6 }}>{brain.label}</span>
                  <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)', lineHeight: 1.55 }}>{brain.view}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function ConfidenceBlock({ map }: { map: Record<string, string> }) {
  const items = Object.entries(map)
  if (!items.length) return null
  const val = (l: string) => l === 'high' ? 1 : l === 'medium' ? 0.6 : 0.25
  const col = (l: string) => l === 'high' ? '#7FB897' : l === 'medium' ? '#F59E0B' : '#4B5563'
  return (
    <div style={{ padding: '10px 14px', borderRadius: 10, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', marginBottom: 12 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>Signal Confidence</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        {items.slice(0, 5).map(([key, level]) => (
          <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', width: 130, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{key.replace(/_/g, ' ')}</span>
            <div style={{ flex: 1, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.06)' }}>
              <div style={{ width: `${val(level) * 100}%`, height: '100%', borderRadius: 2, background: col(level), transition: 'width 0.8s ease' }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function LoadingSkeleton() {
  return (
    <div style={{ borderRadius: 16, background: 'rgba(13,20,15,0.95)', border: '1px solid rgba(127,184,151,0.15)', padding: '20px', marginBottom: 20 }}>
      <div style={{ height: 3, background: 'linear-gradient(90deg,transparent,rgba(127,184,151,0.4),transparent)', borderRadius: 2, marginBottom: 18 }} />
      <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
        {['Growth 🌱','Risk ⚠️','Strategy 🎯'].map((b, i) => (
          <div key={b} style={{ flex: 1, padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: 9, fontWeight: 700, color: ['#7FB897','#F87171','#A78BFA'][i], marginBottom: 6, textTransform: 'uppercase' }}>{b}</div>
            <div className="animate-pulse" style={{ height: 7, width: '80%', background: 'rgba(255,255,255,0.05)', borderRadius: 4, marginBottom: 4 }} />
            <div className="animate-pulse" style={{ height: 7, width: '55%', background: 'rgba(255,255,255,0.04)', borderRadius: 4 }} />
          </div>
        ))}
      </div>
      <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', textAlign: 'center', marginBottom: 12 }}>Council is deliberating...</div>
      {[90,75,85,60,70].map((w, i) => (
        <div key={i} className="animate-pulse" style={{ height: 11, width: `${w}%`, background: 'rgba(255,255,255,0.04)', borderRadius: 6, marginBottom: 7 }} />
      ))}
    </div>
  )
}

interface DataQuality {
  overall_score: number
  /** min(100, sales in the last 30 days) — 0 means nothing to brief on (lib/aria/data-quality.ts). */
  pos_score?: number
  hedge_level: 'none' | 'light' | 'moderate' | 'heavy'
  missing_critical: string[]
  missing_helpful: string[]
  reliability_statement: string
}

/* ─── Main component ─────────────────────────────────────────── */
export function AriaBriefingCard({ businessId }: { businessId: string }) {
  const [data, setData]           = useState<BriefingResponse | null>(null)
  const [blocks, setBlocks]       = useState<AskBlock[]>([])
  const [loading, setLoading]     = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [expanded, setExpanded]   = useState(false)
  const [dataQuality, setDataQuality] = useState<DataQuality | null>(null)
  const autoTriggered = useRef(false)
  // FIX-SWEEP-B — the read had no timeout and a `catch { /* silent */ }`, so "Council is deliberating..."
  // could spin for ever. It now times out (a forced generation can take a while, so 90 s) and a failure is
  // kept and shown with Try again. See briefing-card-state.ts for the final states.
  const [loadError, setLoadError] = useState<string | null>(null)

  // M23 — the dashboard and the daily brief ask for the same briefing as this card: one answer, kept for five minutes.
  const read = useReader()
  const loadBriefing = useCallback(async (force = false) => {
    if (!businessId) return
    try {
      const url = '/api/aria/briefing?businessId=' + businessId + (force ? '&force=true' : '')
      const d = await read<BriefingResponse>(url, { timeoutMs: force ? 90000 : 30000, what: 'your briefing', costly: true, quiet: true, fresh: force })
      setLoadError(null)
      if (d) { setData(d); setBlocks(d.ask_blocks ?? []) }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Your briefing could not be read.')
    }
  }, [businessId, read])

  useEffect(() => {
    setLoading(true)
    Promise.all([
      loadBriefing(),
      read<DataQuality>('/api/aria/data-quality?businessId=' + businessId, { timeoutMs: 20000, what: 'data quality', quiet: true })
        .then(d => { if (d) setDataQuality(d) })
        // data quality only decides "not enough data yet"; unreadable = unknown, which leaves the normal path
        .catch(() => {}),
    ]).finally(() => setLoading(false))
  }, [loadBriefing, businessId, read])

  const refresh = async () => {
    setRefreshing(true)
    await loadBriefing(true)
    setRefreshing(false)
  }

  const cardState = briefingCardState({
    loading,
    hasBriefing: !!data?.briefing,
    error: loadError,
    posScore: typeof dataQuality?.pos_score === 'number' ? dataQuality.pos_score : null,
  })

  if (cardState === 'loading') return <LoadingSkeleton />

  if (!data?.briefing) {
    // Auto-trigger once on first mount if briefing is missing — FIX-SWEEP-B: only when there is data to brief
    // on and the last read did not fail (no paid generation for a business with no sales, no retry loop).
    if (shouldAutoGenerate(cardState, autoTriggered.current) && businessId) {
      autoTriggered.current = true
      setRefreshing(true)
      loadBriefing(true).finally(() => setRefreshing(false))
    }
    return (
      <div style={{ borderRadius: 16, background: 'rgba(13,20,15,0.97)', border: '1px solid rgba(127,184,151,0.25)', marginBottom: 20, overflow: 'hidden' }}>
        <div style={{ height: 3, background: 'linear-gradient(90deg, rgba(127,184,151,0), rgba(127,184,151,1), rgba(127,184,151,0))' }} />
        <div style={{ padding: '20px 24px', display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(127,184,151,0.1)', border: '1px solid rgba(127,184,151,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0 }}>
            {refreshing ? '⏳' : cardState === 'error' ? '⚠️' : '🧠'}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#7FB897', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>Aria Briefing</div>
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', lineHeight: 1.5 }}>
              {refreshing
                ? 'Generating your briefing — this takes a few seconds…'
                : cardState === 'no_data'
                ? 'Not enough data yet for a council briefing — there are no sales from the last 30 days to look at. Ring up a few sales on the till (or import your sales history) and Aria will brief you on them.'
                : cardState === 'error'
                ? `${loadError} Nothing was decided — the briefing could not be read.`
                : 'No briefing generated yet. Connect your POS, add sales data, or add inventory to get your first Aria briefing.'}
            </div>
          </div>
          {!refreshing && (
            <button
              onClick={() => { setRefreshing(true); loadBriefing(true).finally(() => setRefreshing(false)) }}
              style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: 'rgba(127,184,151,0.15)', color: '#7FB897', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>
              {cardState === 'error' ? 'Try again' : 'Generate'}
            </button>
          )}
        </div>
      </div>
    )
  }

  // Use council's layout decision — fall back gracefully
  const layout = data.layout ?? FALLBACK_LAYOUT
  const A = ACCENTS[layout.accent] ?? ACCENTS.green
  const order = layout.section_order?.length ? layout.section_order
    : ['lead', 'briefing', 'consensus', 'debate', 'confidence']
  const moodEmoji: Record<string, string> = {
    urgent: '🚨', positive: '📈', strategic: '♟️', split: '⚡', external: '🌐'
  }

  const sections: Record<string, React.ReactNode> = {
    lead:       <LeadBlock key="lead" layout={layout} accent={A} />,
    metrics:    <MetricChips key="metrics" metrics={layout.highlight_metrics ?? []} accent={A} />,
    briefing:   <BriefingText key="briefing" text={data.briefing} accent={A} />,
    consensus:  data.consensus?.length ? <ConsensusBlock key="consensus" items={data.consensus} accent={A} /> : null,
    debate:     data.contested?.length ? <DebateBlock key="debate" items={data.contested} prominent={layout.show_debate_first} /> : null,
    confidence: data.confidence_map && Object.keys(data.confidence_map).length ? <ConfidenceBlock key="confidence" map={data.confidence_map} /> : null,
  }

  return (
    <div style={{ borderRadius: 16, background: 'rgba(13,20,15,0.97)', border: `1px solid ${A.border}`, marginBottom: 20, overflow: 'hidden', position: 'relative' }}>
      {/* Council-designed accent bar */}
      <div style={{ height: 3, background: `linear-gradient(90deg, ${A.main}00, ${A.main}, ${A.main}00)` }} />

      {/* Header — council decided the mood */}
      <div style={{ padding: '14px 20px 12px', borderBottom: '1px solid rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ width: 26, height: 26, borderRadius: '50%', background: A.dim, border: `1px solid ${A.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 12 }}>
          {moodEmoji[layout.mood] ?? '🧠'}
        </div>
        <div>
          <div style={{ fontSize: 10, fontWeight: 700, color: A.main, textTransform: 'uppercase', letterSpacing: '0.1em' }}>Aria Briefing</div>
          <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.5)', marginTop: 1 }}>
            {/* FIX-ROUND-4A P3 (audit T3) — was a hard-coded "Council · {mood}" on every briefing, including the setup plan. */}
            {briefingSourceLabel(data, layout.mood)} · {(data.generated_at ? new Date(data.generated_at) : new Date()).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}
          </div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
          {['🌱','⚠️','🎯'].map((e, i) => (
            <div key={i} style={{ width: 20, height: 20, borderRadius: '50%', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9 }}>{e}</div>
          ))}
        </div>
      </div>

      {/* Data quality banner — shown above briefing when data is thin */}
      {dataQuality && (dataQuality.hedge_level === 'heavy' || dataQuality.hedge_level === 'moderate') && (
        <div style={{
          margin: '0 16px 0',
          padding: '10px 14px',
          borderRadius: 8,
          background: dataQuality.hedge_level === 'heavy' ? 'rgba(239,68,68,0.08)' : 'rgba(245,158,11,0.08)',
          border: '1px solid ' + (dataQuality.hedge_level === 'heavy' ? 'rgba(239,68,68,0.25)' : 'rgba(245,158,11,0.25)'),
          display: 'flex',
          alignItems: 'flex-start',
          gap: 10,
        }}>
          <span style={{ fontSize: 13, flexShrink: 0, marginTop: 1 }}>
            {dataQuality.hedge_level === 'heavy' ? '⚠️' : '⚠️'}
          </span>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: dataQuality.hedge_level === 'heavy' ? '#F87171' : '#F59E0B', marginBottom: 2 }}>
              Analysis based on limited data
            </div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', lineHeight: 1.5 }}>
              {dataQuality.missing_critical[0] ?? dataQuality.reliability_statement}
              {dataQuality.overall_score > 0 ? ' (data quality: ' + dataQuality.overall_score + '/100)' : ''}
            </div>
          </div>
        </div>
      )}

      {/* Body — sections rendered in council's chosen order */}
      <div style={{ padding: '16px 20px 4px' }}>
        {/* Council ask_blocks — council decides what visuals appear */}
        {blocks.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            {blocks.map((block, i) => (
              <BlockRenderer key={i} block={block} onChoice={(prompt) => {
                saveFetch('/api/aria/action-feedback', {
                  inline: true, alone: true,
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ business_id: businessId, event: 'clicked', prompt }),
                }).catch(() => {})
              }} />
            ))}
          </div>
        )}

        {/* Refresh button when council ran but returned no blocks */}
        {blocks.length === 0 && data?.council_mode && !refreshing && (
          <button onClick={refresh}
            style={{ display: 'block', width: '100%', marginBottom: 14, padding: '8px 0', borderRadius: 8, background: 'rgba(127,184,151,0.06)', border: '1px solid rgba(127,184,151,0.15)', color: 'rgba(127,184,151,0.7)', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}>
            ↺ Refresh briefing to load visual summary
          </button>
        )}
        {refreshing && (
          <div style={{ marginBottom: 14, textAlign: 'center', fontSize: 11, color: 'rgba(255,255,255,0.5)' }}>Refreshing…</div>
        )}

        {/* Always show metrics chips first if available */}
        {(layout.highlight_metrics?.length ?? 0) > 0 && sections.metrics}

        {/* Render sections in council's order */}
        {order.map(key => sections[key] ?? null)}
      </div>

      {/* Expand for more contested points */}
      {data.contested && data.contested.length > 1 && (
        <div style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }}>
          <button
            onClick={() => setExpanded(v => !v)}
            style={{ width: '100%', padding: '9px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}
          >
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)' }}>{expanded ? 'Hide' : 'See all split decisions'}</span>
            <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.5)', transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s', display: 'inline-block' }}>▼</span>
          </button>
          {expanded && (
            <div style={{ padding: '0 20px 16px' }}>
              <DebateBlock items={data.contested.slice(1)} prominent={false} />
            </div>
          )}
        </div>
      )}
      <div style={{ height: 6 }} />
    </div>
  )
}
