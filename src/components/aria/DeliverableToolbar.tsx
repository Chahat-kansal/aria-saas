'use client'
import { useState } from 'react'
import { SaveToFilesButton } from '@/components/dashboard/SaveToFilesButton'
import type { TurnDeliverable } from '@/lib/aria/turn-outputs'

/**
 * ASK-PARITY-1 PHASE 1 — MOVED from src/app/dashboard/ask-aria/classic/page.tsx so the default
 * surface renders deliverables through the SAME toolbar (chart/summary view, PDF, email,
 * Save to Files, schedule) instead of a second implementation.
 *
 * `tone="dark"` (the default) is the classic page's exact palette, so that page renders as before.
 * `tone="light"` is for the light Ask Aria surface (`.ax-surface`).
 */
const PALETTE = {
  dark: {
    border: 'rgba(127,184,151,0.12)', borderMd: 'rgba(127,184,151,0.22)', sage: '#7FB897', forest: '#2D5240',
    textPri: '#f0f0f5', textSec: 'rgba(255,255,255,0.55)', textMut: 'rgba(255,255,255,0.5)', red: '#E24B4A',
    btnBg: 'rgba(255,255,255,0.04)', activeBg: 'rgba(127,184,151,0.1)', panelBg: 'rgba(255,255,255,0.02)',
    schedBg: 'rgba(255,255,255,0.03)', inputBg: 'rgba(255,255,255,0.05)',
  },
  light: {
    border: 'var(--ax-c-line,rgba(16,24,40,0.10))', borderMd: 'rgba(45,82,64,0.30)', sage: 'var(--ax-c-green,#2D5240)', forest: '#2D5240',
    textPri: 'var(--ax-c-ink,#101828)', textSec: 'var(--ax-c-muted,#475467)', textMut: 'var(--ax-c-muted,#475467)', red: 'var(--ax-c-bad,#B42318)',
    btnBg: 'var(--ax-c-panel,#FFFFFF)', activeBg: 'rgba(45,82,64,0.08)', panelBg: 'var(--ax-c-panel,#FFFFFF)',
    schedBg: 'var(--ax-c-panel,#FFFFFF)', inputBg: 'var(--ax-c-panel,#FFFFFF)',
  },
} as const

const BODY_FONT = 'var(--font-body, Outfit), Outfit, Inter, sans-serif'

export function DeliverableToolbar({ deliverable, summaryText, tone = 'dark', hidePreview = false }: {
  deliverable: TurnDeliverable
  summaryText?: string
  tone?: 'dark' | 'light'
  /** BRAIN-8 — the ArtifactCard already shows the preview; the toolbar keeps every action. Default false. */
  hidePreview?: boolean
}) {
  const T = PALETTE[tone]
  const [view, setView] = useState<'chart' | 'summary'>('chart')
  const [pdfLoading, setPdfLoading] = useState(false)
  const [emailLoading, setEmailLoading] = useState(false)
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [schedFreq, setSchedFreq] = useState<'daily' | 'weekly'>('weekly')
  const [schedEmail, setSchedEmail] = useState('')
  const [schedSaving, setSchedSaving] = useState(false)
  const [status, setStatus] = useState('')

  async function downloadPdf() {
    // The tab is opened by the tap itself: phones block one opened later, after the file is ready.
    const tab = window.open('', '_blank')
    if (deliverable.artifact) {
      // The card's own current PDF, not a second print of it.
      const url = '/api/aria/artifacts/' + encodeURIComponent(deliverable.id) + '/download?format=pdf'
      if (tab) tab.location.href = url; else window.location.href = url
      return
    }
    setPdfLoading(true)
    setStatus('')
    try {
      const res = await fetch('/api/aria/deliverable-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outputId: deliverable.id }),
      })
      const data = await res.json() as { pdf_url?: string; error?: string }
      if (data.pdf_url) { if (tab) tab.location.href = data.pdf_url; else window.location.href = data.pdf_url; setStatus('PDF ready') }
      else { tab?.close(); setStatus(data.error ?? 'PDF export failed') }
    } catch (e) { tab?.close(); setStatus((e as Error).message) }
    finally { setPdfLoading(false) }
  }

  async function sendEmail() {
    setEmailLoading(true)
    setStatus('')
    try {
      const res = await fetch('/api/aria/deliverable-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outputId: deliverable.id }),
      })
      const data = await res.json() as { sent?: boolean; error?: string }
      setStatus(data.sent ? 'Email sent' : (data.error ?? 'Failed'))
    } catch (e) { setStatus((e as Error).message) }
    finally { setEmailLoading(false) }
  }

  async function saveSchedule() {
    if (!schedEmail.trim()) return
    setSchedSaving(true)
    try {
      const res = await fetch('/api/aria/intelligence/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: deliverable.title,
          report_type: 'deliverable',
          frequency: schedFreq,
          recipients: [schedEmail.trim()],
          // LIVE-REPAIR-3 C4 — the deliverable sender runs once a day, at 18:00 AEST.
          send_at_hour: 18,
          // BRAIN-8 — an artifact schedule carries its id, so the sender refreshes THIS design.
          deliverable_spec: { task_prompt: deliverable.title, output_kind: deliverable.kind, ...(deliverable.artifact ? { artifact_id: deliverable.id } : {}) },
        }),
      })
      if (res.ok) { setStatus('Scheduled'); setScheduleOpen(false) }
      else setStatus('Schedule failed')
    } catch { setStatus('Schedule failed') }
    finally { setSchedSaving(false) }
  }

  const btnBase = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors'
  const btnStyle = { background: T.btnBg, color: T.textMut, border: '1px solid ' + T.border }
  const btnActiveStyle = { background: T.activeBg, color: T.sage, border: '1px solid ' + T.borderMd }

  return (
    <div className="mt-3">
      {!hidePreview && view === 'chart' && deliverable.html && (
        <div className="rounded-xl overflow-hidden mb-3" style={{ border: '1px solid ' + T.border }}>
          <iframe
            srcDoc={deliverable.html}
            sandbox="allow-scripts"
            className="w-full"
            style={{ height: 360, border: 'none', display: 'block' }}
            title={deliverable.title}
          />
        </div>
      )}
      {view === 'summary' && (
        <div className="rounded-xl p-4 mb-3 text-sm leading-relaxed" style={{ border: '1px solid ' + T.border, color: T.textSec, background: T.panelBg, whiteSpace: 'pre-wrap' }}>
          {summaryText
            ? summaryText
            : <span style={{ color: T.textMut, fontStyle: 'italic' }}>No written summary — switch to Chart view to see the visual.</span>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {/* FREE-DESIGN-1 — under a file card there is no chart view to go back to, so this button did nothing there. */}
        {!hidePreview && <button className={btnBase} style={view === 'chart' ? btnActiveStyle : btnStyle} onClick={() => setView('chart')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-3 h-3"><rect x="3" y="3" width="18" height="18" rx="2"/><path strokeLinecap="round" d="M7 16l4-4 4 4"/></svg>
          Chart
        </button>}
        <button className={btnBase} style={view === 'summary' ? btnActiveStyle : btnStyle} aria-pressed={view === 'summary'} onClick={() => setView(v => (hidePreview && v === 'summary' ? 'chart' : 'summary'))}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-3 h-3"><path strokeLinecap="round" d="M4 6h16M4 10h16M4 14h10"/></svg>
          Summary
        </button>
        <button className={btnBase} style={pdfLoading ? btnActiveStyle : btnStyle} onClick={downloadPdf} disabled={pdfLoading}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-3 h-3"><path strokeLinecap="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
          {pdfLoading ? 'Exporting…' : 'PDF'}
        </button>
        <button className={btnBase} style={emailLoading ? btnActiveStyle : btnStyle} onClick={sendEmail} disabled={emailLoading}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-3 h-3"><path strokeLinecap="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
          {emailLoading ? 'Sending…' : 'Email'}
        </button>
        {/* CANOPY-REPORTS-AS-FILES-1 — grounded 'verified': this deliverable's numbers were pulled
            directly from live pos_sales/pos_sale_items/pos_customers queries (see
            src/lib/aria/deliverables.ts's fetch*Data functions), not an AI estimate. */}
        <SaveToFilesButton className={btnBase} style={btnStyle}
          sourceKind="ask_aria_deliverable" sourceId={deliverable.id} title={deliverable.title} grounding="verified" />
        <button className={btnBase} style={scheduleOpen ? btnActiveStyle : btnStyle} onClick={() => setScheduleOpen(v => !v)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-3 h-3"><rect x="3" y="4" width="18" height="18" rx="2"/><path strokeLinecap="round" d="M16 2v4M8 2v4M3 10h18"/></svg>
          Schedule
        </button>
      </div>
      {scheduleOpen && (
        <div className="mt-2 p-3 rounded-xl" style={{ background: T.schedBg, border: '1px solid ' + T.border }}>
          <p className="text-xs font-medium mb-2" style={{ color: T.textPri }}>Schedule recurring delivery · sent at 6pm</p>
          <div className="flex gap-2 mb-2">
            {(['daily', 'weekly'] as const).map(f => (
              <button key={f} onClick={() => setSchedFreq(f)}
                className="px-3 py-1.5 rounded-lg text-xs capitalize"
                style={schedFreq === f ? btnActiveStyle : btnStyle}>
                {f}
              </button>
            ))}
          </div>
          <input
            type="email"
            placeholder="Recipient email"
            value={schedEmail}
            onChange={e => setSchedEmail(e.target.value)}
            className="w-full px-3 py-2 rounded-lg text-xs mb-2 outline-none"
            style={{ background: T.inputBg, border: '1px solid ' + T.border, color: T.textPri, fontFamily: BODY_FONT }}
          />
          <button onClick={saveSchedule} disabled={schedSaving || !schedEmail.trim()}
            className="px-4 py-1.5 rounded-lg text-xs font-medium disabled:opacity-40"
            style={{ background: T.forest, color: '#fff' }}>
            {schedSaving ? 'Saving…' : 'Save schedule'}
          </button>
        </div>
      )}
      {status && (
        <p className="mt-1.5 text-xs" style={{ color: status.includes('fail') || status.includes('error') ? T.red : T.sage }}>
          {status}
        </p>
      )}
    </div>
  )
}
