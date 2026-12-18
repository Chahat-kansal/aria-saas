'use client'
import { useState } from 'react'

// SCAM-QW1 — "Pause before you pay". The owner pastes what they were sent; Aria answers with a
// verdict, the reasons and what to do. Nothing pasted here is stored (the activity log keeps only
// that a check ran and its verdict). Watch-and-warn only: Aria contacts no one and blocks nothing.

type Kind = 'message' | 'link' | 'phone' | 'screenshot_text'

interface Signal { id: string; strength: 'strong' | 'medium' | 'weak'; label: string; why: string; source: string }
interface LinkResult { url: string; host: string | null; status: string; note: string }
interface Step { id: string; text: string; href?: string; phone?: string }
interface CheckResult {
  verdict: 'likely_scam' | 'suspicious' | 'no_red_flags_found'
  headline: string
  detail: string
  signals: Signal[]
  links: LinkResult[]
  link_check: 'checked' | 'not_connected' | 'partial' | 'no_links'
  ai: string
  steps: Step[]
}

const KINDS: Array<{ id: Kind; label: string; placeholder: string }> = [
  { id: 'message', label: 'Message or email', placeholder: 'Paste the text or email you were sent…' },
  { id: 'link', label: 'Link', placeholder: 'Paste the link…' },
  { id: 'phone', label: 'Phone number', placeholder: 'Paste the number that called or texted you, and what they said…' },
  { id: 'screenshot_text', label: 'Screenshot text', placeholder: 'Copy the text out of the screenshot (long-press the image on your phone → Copy text) and paste it here…' },
]

const VERDICT_STYLE: Record<CheckResult['verdict'], { ring: string; text: string }> = {
  likely_scam: { ring: 'rgba(239,68,68,0.45)', text: '#fca5a5' },
  suspicious: { ring: 'rgba(245,158,11,0.45)', text: '#fcd34d' },
  no_red_flags_found: { ring: 'rgba(127,184,151,0.45)', text: '#7FB897' },
}

function LinkLine({ l }: { l: LinkResult }) {
  const colour = l.status === 'listed_threat' ? '#fca5a5' : 'rgba(255,255,255,0.55)'
  return (
    <li className="text-[12px] leading-relaxed" style={{ color: colour }}>
      <span className="font-mono">{l.host ?? l.url}</span> — {l.note}
    </li>
  )
}

export default function ScamCheckPage() {
  const [kind, setKind] = useState<Kind>('message')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<CheckResult | null>(null)

  async function runCheck() {
    if (!text.trim() || busy) return
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetch('/api/security/pause-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, text }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) setError((json && json.error) || 'Could not run the check. Treat the message as unchecked.')
      else setResult(json as CheckResult)
    } catch {
      setError('Could not reach Aria. Treat the message as unchecked.')
    } finally {
      setBusy(false)
    }
  }

  const current = KINDS.find(k => k.id === kind) ?? KINDS[0]
  const style = result ? VERDICT_STYLE[result.verdict] : null

  return (
    <div className="flex-1 overflow-y-auto bg-[#0d0d14] min-h-screen">
      <div className="max-w-3xl mx-auto px-6 py-8">
        <h1 className="text-xl font-semibold text-white mb-1">Pause before you pay</h1>
        <p className="text-sm text-[rgba(255,255,255,0.45)] mb-6">
          Got a message, link, call or invoice that wants money, a code or a login? Paste it here first.
          Aria checks it and tells you what to do. Nothing you paste is saved.
        </p>

        <div className="flex flex-wrap gap-2 mb-3">
          {KINDS.map(k => (
            <button
              key={k.id}
              onClick={() => setKind(k.id)}
              className="text-[12px] px-3 py-1.5 rounded-full transition-colors"
              style={{
                background: kind === k.id ? 'rgba(127,184,151,0.18)' : 'rgba(255,255,255,0.05)',
                color: kind === k.id ? '#7FB897' : 'rgba(255,255,255,0.6)',
              }}
            >
              {k.label}
            </button>
          ))}
        </div>

        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={current.placeholder}
          rows={kind === 'link' ? 2 : 7}
          maxLength={8000}
          className="w-full rounded-2xl p-4 text-sm text-white bg-[rgba(255,255,255,0.04)] border border-[rgba(255,255,255,0.08)] focus:outline-none focus:border-[rgba(127,184,151,0.5)] placeholder:text-[rgba(255,255,255,0.3)]"
        />
        <div className="flex items-center justify-between mt-3">
          <span className="text-[11px] text-[rgba(255,255,255,0.3)]">Owner-only · checked once, not stored</span>
          <button
            onClick={runCheck}
            disabled={busy || !text.trim()}
            className="text-[13px] font-semibold px-5 py-2 rounded-xl text-white disabled:opacity-40"
            style={{ background: '#2D5240' }}
          >
            {busy ? 'Checking…' : 'Check it'}
          </button>
        </div>

        {error && (
          <div className="mt-6 rounded-2xl p-4 text-sm text-amber-300 bg-amber-400/10">{error}</div>
        )}

        {result && style && (
          <div className="mt-6 rounded-2xl p-5 bg-[rgba(255,255,255,0.03)]" style={{ boxShadow: '0 0 0 1px ' + style.ring }}>
            <h2 className="text-lg font-semibold mb-1" style={{ color: style.text }}>{result.headline}</h2>
            <p className="text-sm text-[rgba(255,255,255,0.6)] mb-4">{result.detail}</p>

            {result.signals.length > 0 && (
              <div className="mb-4">
                <h3 className="text-[12px] uppercase tracking-wide text-[rgba(255,255,255,0.4)] mb-2">Why</h3>
                <ul className="space-y-2">
                  {result.signals.map((s, i) => (
                    <li key={s.id + i} className="text-sm">
                      <span className="text-white">{s.label}</span>
                      {s.source === 'ai' && <span className="text-[10px] ml-2 text-[rgba(255,255,255,0.35)]">spotted by Aria&apos;s AI</span>}
                      <div className="text-[12px] text-[rgba(255,255,255,0.5)]">{s.why}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {result.link_check === 'not_connected' && (
              <p className="text-[12px] text-amber-300 mb-3">Link check not connected — the links in this were not checked against Google&apos;s list of dangerous sites.</p>
            )}
            {result.links.length > 0 && result.link_check !== 'not_connected' && (
              <ul className="mb-4 space-y-1">
                {result.links.map(l => <LinkLine key={l.url} l={l} />)}
              </ul>
            )}

            <h3 className="text-[12px] uppercase tracking-wide text-[rgba(255,255,255,0.4)] mb-2">What to do</h3>
            <ol className="space-y-2 list-decimal list-inside">
              {result.steps.map(s => (
                <li key={s.id} className="text-sm text-[rgba(255,255,255,0.8)]">
                  {s.text}
                  {s.href && (
                    <a href={s.href} target="_blank" rel="noopener noreferrer" className="ml-1 underline text-[#7FB897]">Open</a>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  )
}
