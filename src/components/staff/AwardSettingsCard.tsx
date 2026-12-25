'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/**
 * TEAM-3 — on a person's profile: the award level they are on and, for under-21s in hospitality, whether they serve alcohol.
 * It shows the lowest hourly rate Aria will accept for them today and every reason a junior or level rate is NOT being used,
 * so nothing is guessed. The pay rate itself is not changed here.
 */
import { useCallback, useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'

interface Award { kind: string; name: string; url: string; current_to: string; levels: Array<{ id: string; label: string; hourly: number }>; chosen: string | null; floor: number | null; junior_liquor_rule: boolean }
interface Data { first_name: string; award_classification: string | null; date_of_birth_set: boolean; age: number | null; hr: { serves_alcohol: boolean | null }; awards: Award[]; award_confirmed: boolean; notes: string[] }
const C = { card: 'var(--bg-surface)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))' }
const field: React.CSSProperties = { width: '100%', minHeight: 46, borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: 'var(--bg-elevated)', color: C.text, padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box', marginTop: 5 }

export function AwardSettingsCard({ staffId }: { staffId: string }) {
  const [d, setD] = useState<Data | null | 'failed'>(null), [busy, setBusy] = useState(false)
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<Data>(`/api/staff/hr?staff_member_id=${staffId}`, { quiet: 'first' })) } catch { setD(p => (p && p !== 'failed' ? p : 'failed')) } }, [staffId, read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  if (d === 'failed' || !d) return null
  const save = async (body: Record<string, unknown>) => { setBusy(true); const r = await saveFetch('/api/staff/hr', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_member_id: staffId, ...body }) }); setBusy(false); if (r.ok) void load() }
  const levels = d.awards[0]?.levels ?? [], sameLevels = d.awards.every(a => a.levels.map(l => l.id).join() === levels.map(l => l.id).join())
  const liquor = d.awards.some(a => a.junior_liquor_rule) && (d.age == null || d.age < 21)
  return (
    <section aria-label="Award level" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 16, color: C.text, marginTop: 16 }}>
      <b style={{ fontSize: 15.5 }}>Award level</b>
      <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, margin: '4px 0 10px' }}>{d.award_confirmed ? `Checked against the ${d.awards[0].name}.` : `Your award is not confirmed, so Aria uses the highest of: ${d.awards.map(a => a.name).join(', ')}.`} Aria never prices {d.first_name} below the award minimum for their level.</p>
      {sameLevels ? (
        <label style={{ fontSize: 14, color: C.muted, display: 'block' }}>Classification level
          <select value={d.awards[0]?.chosen ?? ''} disabled={busy} onChange={e => void save({ award_classification: e.target.value ? (e.target.value === 'intro' ? 'Introductory' : `Level ${e.target.value}`) : null })} style={field}>
            <option value="">Not set (the lowest adult level is used)</option>
            {levels.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </label>
      ) : <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5 }}>The awards that may cover you use different level names. Set your business type in Settings first, then pick a level here.</p>}
      {liquor && <label style={{ fontSize: 14, color: C.muted, display: 'block', marginTop: 10 }}>Do they serve alcohol?
        <select value={d.hr.serves_alcohol == null ? '' : d.hr.serves_alcohol ? 'yes' : 'no'} disabled={busy} onChange={e => void save({ serves_alcohol: e.target.value === '' ? null : e.target.value === 'yes' })} style={field}>
          <option value="">Not said (the adult rate is used)</option><option value="yes">Yes: adult rate</option><option value="no">No</option>
        </select>
      </label>}
      <div style={{ fontSize: 14.5, lineHeight: 1.55, marginTop: 12 }}>
        {d.awards.map(a => <div key={a.kind}>{a.name}: <b>{a.floor != null ? `$${a.floor.toFixed(2)} an hour is the least for an ordinary hour` : 'the lowest adult level is the minimum'}</b> <a href={a.url} target="_blank" rel="noreferrer" style={{ color: C.muted, fontSize: 13.5 }}>(award, current to {a.current_to})</a></div>)}
        {d.notes.map(n => <p key={n} style={{ color: C.muted, margin: '6px 0 0' }}>{n}</p>)}
      </div>
    </section>
  )
}
