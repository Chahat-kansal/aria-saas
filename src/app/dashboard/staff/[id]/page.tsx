'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { superRateFor } from '@/lib/staff/pay-tax'
import { AskAboutLink } from '@/components/aria/AskAboutLink'
import { useEffect, useState, useCallback, useRef } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import type { StaffMember, StaffPayRate } from '@/types/staff'
import { useStepUp } from '@/components/security/useStepUp'
import { formatAuDate } from '@/lib/date-au'
import { AppAccess } from '@/components/staff/AppAccess'
import { StaffPapers } from '@/components/staff/StaffPapers'
import { AwardSettingsCard } from '@/components/staff/AwardSettingsCard'
import { PayItemsCard } from '@/components/staff/PayItemsCard'
import { JoinCreditPanel } from '@/components/loyalty/JoinCreditPanel'
import { ownInk, tint } from '@/lib/staff/schedule-look'

type Tab = 'overview' | 'visa' | 'pay' | 'bank' | 'skills' | 'documents' | 'leave'

type MemberDetail = StaffMember & {
  business_id?: string
  // Visa / right to work
  visa_type?: string | null
  visa_subclass?: string | null
  visa_expiry_date?: string | null
  visa_work_restrictions?: string | null
  passport_expiry_date?: string | null
  passport_country?: string | null
  right_to_work_verified?: boolean
  right_to_work_verified_date?: string | null
  date_of_birth?: string | null
  // Banking / tax
  bank_account_name?: string | null
  bank_bsb?: string | null
  bank_account_number?: string | null
  tax_file_number?: string | null
  notes?: string | null
  // Relations
  staff_member_skills?: Array<{ staff_skills: { name: string; color: string } | null; certified_at: string | null }>
  staff_pay_rates?: StaffPayRate[]
  staff_documents?: Array<{ id: string; document_name: string; document_type: string; expiry_date: string | null; file_url: string | null; is_verified: boolean }>
  invite_sent_at?: string | null
  portal_enabled?: boolean
  user_id?: string | null
  staff_leave?: Array<{ id: string; leave_type: string; start_date: string; end_date: string; days_taken: number | null; status: string }>
}

function daysUntil(dateStr?: string | null): number | null {
  if (!dateStr) return null
  return Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86400_000)
}

function ExpiryBadge({ date, label }: { date?: string | null; label: string }) {
  if (!date) return <span className="text-xs" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>Not recorded</span>
  const days = daysUntil(date)
  if (days === null) return null
  const color = days < 0 ? 'var(--team-bad, #ef4444)' : days < 30 ? 'var(--team-warn, #f97316)' : days < 90 ? 'var(--team-warn, #f59e0b)' : 'var(--team-ok, #22c55e)'
  const label2 = days < 0 ? `Expired ${Math.abs(days)}d ago` : `${days}d remaining`
  return (
    <div>
      {/* FIX-ROUND-4B — dd/mm/yyyy, not ISO (falls back to the raw value if it is not a plain date). */}
      <span className="text-sm">{formatAuDate(date.slice(0, 10)) || date}</span>
      <span className="ml-2 text-xs px-2 py-0.5 rounded" style={{ background: tint(color, 13.3), color }}>{label2}</span>
    </div>
  )
}

export default function StaffProfilePage() {
  const params = useParams() as { id: string }
  // AUTH-HARDEN-1 P3 — changing bank details asks the owner to confirm it's them.
  const { stepUpFetch, sheet: stepUpSheet } = useStepUp('Changing where this person\'s pay goes — confirm it\'s you.')
  const [member, setMember] = useState<MemberDetail | null>(null)
  const [rates, setRates] = useState<StaffPayRate[]>([])
  const [tab, setTab] = useState<Tab>('overview')
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [inviteMsg, setInviteMsg] = useState('')
  const [sendingLoginLink, setSendingLoginLink] = useState(false)
  const [loginLinkMsg, setLoginLinkMsg] = useState('')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState('')
  const [edit, setEdit] = useState<Partial<MemberDetail>>({})
  const [visaInsight, setVisaInsight] = useState('')
  const [loadingInsight, setLoadingInsight] = useState(false)

  const read = useReader(), editingNow = useRef(false); editingNow.current = editing
  const [loadFailed, setLoadFailed] = useState('')
  const load = useCallback(async () => {
    try {
      const [mr, rr] = await Promise.all([
        read<{ member?: MemberDetail }>(`/api/staff/members/${params.id}`, { what: 'this person', quiet: 'first' }),
        read<{ rates?: StaffPayRate[] }>(`/api/staff/members/${params.id}/pay-rates`, { what: 'pay rates' }).catch(() => null),
      ])
      if (!mr.member) { setNotFound(true); setLoading(false); return }
      setMember(mr.member)
      // Read again after a save elsewhere: a form someone is filling in is left alone.
      if (!editingNow.current) setEdit(mr.member)
      if (rr) setRates(rr.rates ?? [])
    } catch (e) {
      // A dropped connection used to say this person does not exist.
      const status = (e as { status?: number }).status
      if (status === 404 || status === 403) setNotFound(true); else setLoadFailed(l => l || (e as Error).message)
    }
    setLoading(false)
  }, [params.id, read])

  useEffect(() => { void load() }, [load])
  useOnDataChanged(() => void load())

  const resendInvite = async () => {
    if (!member) return
    setInviting(true); setInviteMsg('')
    const r = await saveFetch('/api/staff/invite/resend', {
      inline: true,
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ staff_member_id: params.id, business_id: member.business_id }),
    })
    const j = await r.json() as { email?: string; error?: string }
    setInviteMsg(r.ok ? `Invite resent to ${j.email}` : (j.error ?? 'Failed'))
    setInviting(false)
  }

  const sendLoginLink = async () => {
    if (!member) return
    setSendingLoginLink(true); setLoginLinkMsg('')
    const r = await saveFetch(`/api/staff/${params.id}/send-login-link`, { inline: true, method: 'POST' })
    const j = await r.json() as { email?: string; error?: string }
    setLoginLinkMsg(r.ok ? `Login link sent to ${j.email}` : (j.error ?? 'Failed to send'))
    setSendingLoginLink(false)
  }

  const sendInvite = async () => {
    if (!member) return
    setInviting(true); setInviteMsg('')
    const r = await saveFetch('/api/staff/invite', {
      inline: true,
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ staff_member_id: params.id }),
    })
    const j = await r.json() as { email?: string; error?: string }
    setInviteMsg(r.ok ? `Invite sent to ${j.email}` : (j.error ?? 'Failed'))
    setInviting(false)
    if (r.ok) load()
  }

  const save = async () => {
    setSaving(true); setSaveMsg('')
    const r = await stepUpFetch(`/api/staff/members/${params.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(edit),
    })
    const j = await r.json() as { member?: MemberDetail; error?: string }
    setSaving(false)
    if (r.ok && j.member) {
      setMember(j.member); setEdit(j.member); setEditing(false)
      setSaveMsg('Saved')
      setTimeout(() => setSaveMsg(''), 2000)
    } else {
      setSaveMsg(j.error ?? 'Failed to save')
    }
  }

  const fetchVisaInsight = async () => {
    if (!member) return
    setLoadingInsight(true)
    const snap = await saveFetch('/api/aria/staff-visa-insight', {
      inline: true, alone: true,
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ staff_id: params.id, business_id: (member as unknown as Record<string,unknown>).business_id }),
    }).then(res => res.json()) as { insight?: string }
    setVisaInsight(snap.insight ?? 'No insight available.')
    setLoadingInsight(false)
  }

  const setF = (k: keyof MemberDetail, v: unknown) => setEdit(e => ({ ...e, [k]: v }))

  const tabs: { key: Tab; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'visa', label: 'Visa & Right to Work' },
    { key: 'pay', label: 'Pay' },
    { key: 'bank', label: 'Bank & Tax' },
    { key: 'skills', label: 'Skills' },
    { key: 'documents', label: 'Documents' },
    { key: 'leave', label: 'Leave' },
  ]

  const PAY_RATE_LABELS: Record<string, string> = {
    default: 'Default', weekday: 'Weekday', weekend: 'Weekend',
    evening: 'Evening', public_holiday: 'Public Holiday', overtime: 'Overtime', custom: 'Custom',
  }

  if (loading) return <div className="p-6 text-sm" style={{ color: 'var(--text-secondary, #E8EDE7)' }}>Loading…</div>
  if (notFound) return (
    <div className="p-6 space-y-3" style={{ color: 'var(--text-primary, #E8EDE7)' }}>
      <p>Staff member not found.</p>
      <Link href="/dashboard/staff" className="text-sm hover:underline" style={{ color: 'var(--team-accent, #7FB897)' }}>← Back to team</Link>
    </div>
  )
  if (!member) return loadFailed ? (
    <div role="alert" className="p-6" style={{ color: 'var(--text-primary, #E8EDE7)', fontSize: 15 }}>{loadFailed} <button type="button" onClick={() => { setLoadFailed(''); setLoading(true); void load() }} style={{ minHeight: 44, padding: '0 14px', marginLeft: 6, borderRadius: 10, border: '1px solid var(--team-line, rgba(127,184,151,0.4))', background: 'transparent', color: 'inherit', fontSize: 15, cursor: 'pointer' }}>Try again</button></div>
  ) : null

  const displayName = member.preferred_name ?? `${member.first_name} ${member.last_name}`
  const hasPortal = !!(member.portal_enabled && member.user_id)
  const switchedOff = !!(member.user_id && !member.portal_enabled)   // TEAM-8 S3 — they have a login, and it is off
  const invitePending = !!(!switchedOff && member.invite_sent_at && !member.portal_enabled && (member.work_email || member.personal_email))
  const canInvite = !hasPortal && !invitePending && !!(member.work_email || member.personal_email)

  const inp = (k: keyof MemberDetail, type = 'text', placeholder = '') => (
    <input type={type} value={String(edit[k] ?? '')} onChange={e => setF(k, e.target.value)} placeholder={placeholder}
      className="w-full px-3 py-1.5 rounded-lg text-sm"
      style={{ background: 'var(--bg-surface, #0E1812)', border: '1px solid var(--team-line, rgba(127,184,151,0.3))', color: 'var(--text-primary, #E8EDE7)' }} />
  )

  const sel = (k: keyof MemberDetail, opts: string[]) => (
    <select value={String(edit[k] ?? '')} onChange={e => setF(k, e.target.value)}
      className="w-full px-3 py-1.5 rounded-lg text-sm"
      style={{ background: 'var(--bg-surface, #0E1812)', border: '1px solid var(--team-line, rgba(127,184,151,0.3))', color: 'var(--text-primary, #E8EDE7)' }}>
      <option value="" style={{ background: 'var(--team-field, #1a2420)', color: 'var(--text-primary, #e8ede7)' }}>— select —</option>
      {opts.map(o => <option key={o} value={o} style={{ background: 'var(--team-field, #1a2420)', color: 'var(--text-primary, #e8ede7)' }}>{o}</option>)}
    </select>
  )

  const row = (label: string, value: React.ReactNode, editEl?: React.ReactNode) => (
    <div>
      <div className="text-xs mb-0.5" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{label}</div>
      <div className="text-sm">{editing && editEl ? editEl : (value ?? <span style={{ color: 'var(--text-secondary, #A8B5A8)' }}>—</span>)}</div>
    </div>
  )

  return (
    <div className="p-6 max-w-4xl space-y-5" style={{ color: 'var(--text-primary, #E8EDE7)' }}>
      {stepUpSheet}
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div className="flex items-center gap-4">
          <div data-own className="w-14 h-14 rounded-full flex items-center justify-center text-[color:var(--team-on-accent,#fff)] text-xl font-semibold shrink-0"
            style={{ background: member.color ?? 'var(--team-accent, #6366f1)' }}>
            {member.first_name[0]}{member.last_name[0]}
          </div>
          <div>
            <h1 className="text-2xl font-medium">{displayName}</h1>
            <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{member.position}</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
              {member.employment_type?.replace('_', ' ')} · {member.status}
            </p>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {/* PARITY-10 (L4) — ask about this staff member: id + name only; Aria re-reads the record. */}
          <AskAboutLink type="staff" id={member.id} label={displayName} />
          {saveMsg && <span className="text-xs" style={{ color: saveMsg === 'Saved' ? 'var(--team-accent, #7FB897)' : 'var(--team-bad, #ef4444)' }}>{saveMsg}</span>}
          {editing ? (
            <>
              <button onClick={save} disabled={saving}
                className="px-4 py-1.5 text-sm rounded-lg font-medium disabled:opacity-50"
                style={{ background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #9AD0B2)' }}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button onClick={() => { setEditing(false); setEdit(member) }}
                className="px-4 py-1.5 text-sm rounded-lg" style={{ border: '1px solid var(--divider)', color: 'var(--text-secondary, #A8B5A8)' }}>
                Cancel
              </button>
            </>
          ) : (
            <button onClick={() => setEditing(true)}
              className="px-4 py-1.5 text-sm rounded-lg"
              style={{ border: '1px solid var(--team-line, rgba(127,184,151,0.3))', color: 'var(--team-accent, #7FB897)' }}>
              Edit
            </button>
          )}
          {canInvite && (
            <button onClick={sendInvite} disabled={inviting} className="px-4 py-1.5 text-sm rounded-lg"
              style={{ border: '1px solid var(--team-line, rgba(127,184,151,0.2))', color: 'var(--team-accent, #7FB897)' }}>
              {inviting ? 'Sending…' : 'Send portal invite'}
            </button>
          )}
          {invitePending && (
            <>
              <span className="px-3 py-1.5 text-xs rounded-lg" style={{ background: 'var(--team-warn-soft, rgba(251,191,36,0.1))', color: 'var(--team-warn, #fbbf24)', border: '1px solid rgba(251,191,36,0.2)' }}>
                ⏳ Invite pending
              </span>
              <button onClick={resendInvite} disabled={inviting} className="px-4 py-1.5 text-sm rounded-lg"
                style={{ border: '1px solid var(--team-line, rgba(127,184,151,0.2))', color: 'var(--team-accent, #7FB897)' }}>
                {inviting ? 'Sending…' : 'Resend invite'}
              </button>
            </>
          )}
          {hasPortal && (
            <>
              <span className="px-3 py-1.5 text-xs rounded-lg bg-[var(--team-accent-soft,rgba(16,185,129,0.2))] text-[color:var(--team-ok,#34d399)]">✓ Portal active</span>
              <button onClick={sendLoginLink} disabled={sendingLoginLink}
                className="px-4 py-1.5 text-sm rounded-lg"
                style={{ border: '1px solid var(--team-line, rgba(127,184,151,0.2))', color: 'var(--team-accent, #7FB897)' }}>
                {sendingLoginLink ? 'Sending…' : 'Send login link'}
              </button>
            </>
          )}
          <Link href="/dashboard/staff" className="px-4 py-1.5 text-sm rounded-lg"
            style={{ border: '1px solid var(--divider, rgba(232,237,231,0.08))', color: 'var(--text-secondary, #A8B5A8)' }}>
            ← Team
          </Link>
        </div>
      </div>

      {inviteMsg && <p className="text-sm" style={{ color: inviteMsg.startsWith('Invite') ? 'var(--team-accent, #7FB897)' : 'var(--team-bad, #ef4444)' }}>{inviteMsg}</p>}
      {loginLinkMsg && <p className="text-sm" style={{ color: loginLinkMsg.startsWith('Login link') ? 'var(--team-accent, #7FB897)' : 'var(--team-bad, #ef4444)' }}>{loginLinkMsg}</p>}

      {(hasPortal || switchedOff) && <AppAccess staffId={params.id} name={member.first_name} on={hasPortal} onChanged={() => void load()} />}

      {/* Visa expiry alert banner */}
      {(() => {
        const vDays = daysUntil(member.visa_expiry_date)
        const pDays = daysUntil(member.passport_expiry_date)
        const alerts: string[] = []
        if (vDays !== null && vDays < 90) alerts.push(`Visa ${vDays < 0 ? 'expired' : `expires in ${vDays}d`}`)
        if (pDays !== null && pDays < 90) alerts.push(`Passport ${pDays < 0 ? 'expired' : `expires in ${pDays}d`}`)
        if (!alerts.length) return null
        return (
          <div className="rounded-xl px-4 py-3 flex items-center gap-2 text-sm"
            style={{ background: 'var(--team-bad-soft, rgba(239,68,68,0.1))', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--team-bad, #F87171)' }}>
            ⚠ {alerts.join(' · ')} — update details or check with a registered migration agent.
          </div>
        )
      })()}

      {/* Tabs */}
      <div className="flex gap-0.5 flex-wrap" style={{ borderBottom: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className="px-4 py-2 text-sm transition-colors whitespace-nowrap"
            style={{
              color: tab === t.key ? 'var(--team-accent, #7FB897)' : 'var(--text-secondary, #A8B5A8)',
              borderBottom: tab === t.key ? '2px solid var(--team-accent, #7FB897)' : '2px solid transparent',
              marginBottom: -1,
            }}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && <JoinCreditPanel staffMemberId={member.id} />}
      {/* TEAM-3 — award level, junior and liquor-service rules, and the award minimum Aria will use for this person. */}
      {tab === 'overview' && <AwardSettingsCard staffId={member.id} />}
      {/* TEAM-3 — allowances, authorised deductions, super fund, guardian's agreement for an under-18, and a final-pay estimate. */}
      {tab === 'overview' && <PayItemsCard staffId={member.id} />}

      {/* Overview */}
      {tab === 'overview' && (
        <div className="grid grid-cols-2 gap-4 text-sm">
          {row('First name', member.first_name, inp('first_name'))}
          {row('Last name', member.last_name, inp('last_name'))}
          {row('Preferred name', member.preferred_name, inp('preferred_name'))}
          {row('Position', member.position, inp('position'))}
          {row('Employment type', member.employment_type?.replace('_', ' '),
            sel('employment_type', ['full_time','part_time','casual','contractor']))}
          {row('Status', member.status, sel('status', ['active','on_leave','terminated']))}
          {row('Start date', member.start_date, inp('start_date', 'date'))}
          {row('Date of birth', member.date_of_birth, inp('date_of_birth', 'date'))}
          {row('Work email', member.work_email, inp('work_email', 'email'))}
          {row('Personal email', member.personal_email, inp('personal_email', 'email'))}
          {row('Mobile', member.mobile, inp('mobile', 'tel'))}
          {row('Notes', member.notes, <textarea value={String(edit.notes ?? '')} onChange={e => setF('notes', e.target.value)}
            rows={2} className="w-full px-3 py-1.5 rounded-lg text-sm resize-none"
            style={{ background: 'var(--bg-surface, #0E1812)', border: '1px solid var(--team-line, rgba(127,184,151,0.3))', color: 'var(--text-primary, #E8EDE7)' }} />)}
          <div className="col-span-2 mt-2">
            <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>Emergency contact</p>
            <div className="grid grid-cols-2 gap-4">
              {row('Name', member.emergency_contact_name, inp('emergency_contact_name'))}
              {row('Phone', member.emergency_contact_phone, inp('emergency_contact_phone', 'tel'))}
              {row('Relationship', member.emergency_contact_relationship, inp('emergency_contact_relationship'))}
            </div>
          </div>
        </div>
      )}

      {/* Visa & Right to Work */}
      {tab === 'visa' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 text-sm">
            {row('Visa type', member.visa_type,
              sel('visa_type', ['Australian Citizen','Permanent Resident','Student Visa','Working Holiday','Temporary Skill Shortage','Partner Visa','Bridging Visa','Other']))}
            {row('Visa subclass', member.visa_subclass, inp('visa_subclass', 'text', 'e.g. 482'))}
            {row('Visa expiry', <ExpiryBadge date={member.visa_expiry_date} label="visa" />, inp('visa_expiry_date', 'date'))}
            {row('Work restrictions', member.visa_work_restrictions, inp('visa_work_restrictions', 'text', 'e.g. 40h/fortnight'))}
            {row('Passport country', member.passport_country, inp('passport_country'))}
            {row('Passport expiry', <ExpiryBadge date={member.passport_expiry_date} label="passport" />, inp('passport_expiry_date', 'date'))}
            {row('Right to work verified',
              member.right_to_work_verified
                ? <span className="text-xs px-2 py-0.5 rounded bg-[var(--team-accent-soft,rgba(16,185,129,0.2))] text-[color:var(--team-ok,#34d399)]">Verified {member.right_to_work_verified_date ?? ''}</span>
                : <span className="text-xs px-2 py-0.5 rounded bg-[var(--team-bad-soft,rgba(239,68,68,0.2))] text-[color:var(--team-bad,#f87171)]">Not verified</span>,
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={Boolean(edit.right_to_work_verified)} onChange={e => setF('right_to_work_verified', e.target.checked)} />
                <span className="text-sm">Verified</span>
              </label>)}
            {row('Verification date', member.right_to_work_verified_date, inp('right_to_work_verified_date', 'date'))}
          </div>

          {/* Aria visa insight */}
          <div className="rounded-xl p-4 space-y-3"
            style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
                Aria Visa Insight
              </p>
              <button onClick={fetchVisaInsight} disabled={loadingInsight}
                className="text-xs px-3 py-1 rounded-lg disabled:opacity-50"
                style={{ background: 'var(--team-accent-soft, rgba(45,82,64,0.3))', color: 'var(--team-accent, #7FB897)', border: '1px solid var(--team-line, rgba(45,82,64,0.4))' }}>
                {loadingInsight ? 'Analysing…' : 'Get Aria insight'}
              </button>
            </div>
            {visaInsight ? (
              <p className="text-sm" style={{ color: 'var(--text-primary, #E8EDE7)' }}>{visaInsight}</p>
            ) : (
              <p className="text-xs" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
                Click "Get Aria insight" to receive an AI-powered analysis of this staff member's visa situation and recommended actions.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Pay */}
      {tab === 'pay' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 text-sm">
            {row('Pay type', member.pay_type, sel('pay_type', ['hourly','salary']))}
            {row('Hourly rate', member.pay_rate_cents ? `$${(Number(member.pay_rate_cents) / 100).toFixed(2)}/hr` : '—',
              <input type="number" step="0.01" placeholder="0.00"
                value={String(edit.pay_rate_cents ? (Number(edit.pay_rate_cents) / 100).toFixed(2) : '')}
                onChange={e => setF('pay_rate_cents', Math.round(Number(e.target.value) * 100))}
                className="w-full px-3 py-1.5 rounded-lg text-sm"
                style={{ background: 'var(--bg-surface, #0E1812)', border: '1px solid var(--team-line, rgba(127,184,151,0.3))', color: 'var(--text-primary, #E8EDE7)' }} />)}
            {row('Superannuation', `${superRateFor(member.superannuation_rate)}%`,
              <input type="number" step="0.1" value={String(edit.superannuation_rate ?? 12)} onChange={e => setF('superannuation_rate', Number(e.target.value))}
                className="w-full px-3 py-1.5 rounded-lg text-sm"
                style={{ background: 'var(--bg-surface, #0E1812)', border: '1px solid var(--team-line, rgba(127,184,151,0.3))', color: 'var(--text-primary, #E8EDE7)' }} />)}
            {row('Pay frequency', member.pay_frequency, sel('pay_frequency', ['weekly','fortnightly','monthly']))}
          </div>
          <NextRate id={params.id} onDone={load} />
          {rates.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>Pay rate history</p>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
                    {['Type','Rate','From','Until'].map(h => <th key={h} className="text-left px-3 py-2 text-xs font-medium" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rates.map(r => (
                    <tr key={r.id} style={{ borderBottom: '1px solid var(--divider, rgba(232,237,231,0.04))' }}>
                      <td className="px-3 py-2">{PAY_RATE_LABELS[r.rate_type] ?? r.rate_type}</td>
                      <td className="px-3 py-2 font-medium">${r.hourly_rate_dollars}/hr</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{r.effective_from}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{r.effective_until ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Bank & Tax */}
      {tab === 'bank' && (
        <div className="space-y-3">
          <div className="rounded-xl px-4 py-2 text-xs" style={{ background: 'var(--team-warn-soft, rgba(245,158,11,0.08))', border: '1px solid rgba(245,158,11,0.2)', color: 'var(--team-warn, #f59e0b)' }}>
            Sensitive — only visible to authorised managers. Not shared with the staff portal.
          </div>
          <div className="grid grid-cols-2 gap-4 text-sm">
            {row('Account name', member.bank_account_name, inp('bank_account_name'))}
            {row('BSB', member.bank_bsb, inp('bank_bsb', 'text', '000-000'))}
            {row('Account number', member.bank_account_number, inp('bank_account_number'))}
            {row('Tax File Number', member.tax_file_number ? '••• ••• •••' : '—',
              <input type="text" value={String(edit.tax_file_number ?? '')} onChange={e => setF('tax_file_number', e.target.value)}
                placeholder="123 456 789"
                className="w-full px-3 py-1.5 rounded-lg text-sm"
                style={{ background: 'var(--bg-surface, #0E1812)', border: '1px solid var(--team-line, rgba(127,184,151,0.3))', color: 'var(--text-primary, #E8EDE7)' }} />)}
          </div>
        </div>
      )}

      {/* Skills */}
      {tab === 'skills' && (
        <div>
          <p style={{ fontSize: 14.5, margin: '0 0 10px' }}>Skills are given on <Link href="/staff/setup" style={{ color: 'var(--team-accent, #7FB897)' }}>Staff app set-up</Link>.</p>
          {!(member.staff_member_skills ?? []).length
            ? <p className="text-sm" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>No skills assigned.</p>
            : <div className="flex flex-wrap gap-2">
                {(member.staff_member_skills ?? []).map((s, i) => s.staff_skills && (
                  <div key={i} className="px-3 py-1.5 rounded-lg text-sm"
                    style={{ background: tint(s.staff_skills.color ?? 'var(--team-accent, #6366f1)', 13.3), color: ownInk(s.staff_skills.color ?? 'var(--team-accent, #6366f1)') }}>
                    {s.staff_skills.name}
                    {s.certified_at && <span className="ml-2 text-xs opacity-70">cert {formatAuDate(s.certified_at.slice(0, 10))}</span>}
                  </div>
                ))}
              </div>}
        </div>
      )}

      {/* Documents */}
      {tab === 'documents' && <StaffPapers staffId={member.id} docs={member.staff_documents ?? []} onChanged={load} />}

      {/* Leave */}
      {tab === 'leave' && (
        <div>
          {!(member.staff_leave ?? []).length
            ? <p className="text-sm" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>No leave records.</p>
            : <table className="w-full text-sm">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
                    {['Type','Start','End','Days','Status'].map(h => (
                      <th key={h} className="text-left px-3 py-2 text-xs font-medium" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(member.staff_leave ?? []).map(l => (
                    <tr key={l.id} style={{ borderBottom: '1px solid var(--divider, rgba(232,237,231,0.04))' }}>
                      <td className="px-3 py-2 capitalize">{l.leave_type}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{formatAuDate(l.start_date) || l.start_date}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{formatAuDate(l.end_date) || l.end_date}</td>
                      <td className="px-3 py-2">{l.days_taken == null ? '—' : +Number(l.days_taken).toFixed(2)}</td>
                      <td className="px-3 py-2 capitalize" style={{ color: l.status === 'approved' ? 'var(--team-accent, #7FB897)' : 'var(--text-secondary, #A8B5A8)' }}>{l.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>}
        </div>
      )}
    </div>
  )
}

/** TEAM-3 — a pay rise that starts on a day: rosters and pay before it keep the old rate. */
function NextRate({ id, onDone }: { id: string; onDone: () => void | Promise<void> }) {
  const [rate, setRate] = useState(''), [from, setFrom] = useState(''), [busy, setBusy] = useState(false), n = Number(rate), ok = n >= 5 && n <= 500 && !!from
  const box: React.CSSProperties = { display: 'block', width: '100%', minHeight: 44, marginTop: 4, padding: '8px 12px', borderRadius: 10, fontSize: 16, background: 'var(--bg-surface, #0E1812)', border: '1px solid var(--team-line, rgba(127,184,151,0.3))', color: 'var(--text-primary, #E8EDE7)' }
  const save = async () => { setBusy(true); const r = await saveFetch(`/api/staff/members/${id}/pay-rates`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hourly_rate_dollars: n, rate_type: 'default', effective_from: from }) }); setBusy(false); if (r.ok) { setRate(''); setFrom(''); await onDone() } }
  return <div style={{ color: 'var(--text-secondary, #A8B5A8)', fontSize: 14 }}>
    <b style={{ color: 'var(--text-primary, #E8EDE7)', fontSize: 15 }}>A new rate from a date</b>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10, marginTop: 8 }}><label>New rate, $ an hour<input inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)} style={box} /></label><label>Starts on<input type="date" value={from} onChange={e => setFrom(e.target.value)} style={box} /></label></div>
    <button type="button" disabled={busy || !ok} onClick={() => void save()} style={{ minHeight: 44, marginTop: 10, padding: '0 16px', borderRadius: 10, border: 'none', background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #fff)', fontSize: 15, opacity: busy || !ok ? 0.55 : 1, cursor: 'pointer' }}>{busy ? 'Saving…' : 'Set the new rate'}</button>
  </div>
}
