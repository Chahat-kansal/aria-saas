'use client'
/** TEAM-2 — Wallet: what this person has earned and not been paid, early pay if their workplace offers it, tips, pay slips, super and leave. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AskSheet, EarlyPay, Earned, GoalCard, Slips, StopSheet, Tips } from '@/components/staff-app/Wallet'
import { Btn, Card, dayWords, Note, PageTop, T, Title } from '@/components/staff-app/ui'
import type { LeaveBalance } from '@/lib/staff/leave-balance'
import type { Payslip } from '@/lib/staff/payslip'
import { GOAL_KEY, readGoal, walletSums, type Goal, type WalletView } from '@/lib/staff/wallet'

const get = async <X,>(url: string): Promise<X | null> => { try { const r = await fetch(url); return r.ok ? await r.json() as X : null } catch { return null } }
interface Mine { balances: LeaveBalance[]; identity: { employment_type?: string | null } }

export default function WalletPage() {
  const [v, setV] = useState<WalletView | null>(null), [failed, setFailed] = useState(false), [slips, setSlips] = useState<Payslip[] | null | undefined>(undefined), [mine, setMine] = useState<Mine | null | undefined>(undefined)
  const [sheet, setSheet] = useState<'ask' | 'stop' | null>(null), [said, setSaid] = useState(''), [goal, setGoal] = useState<Goal | null>(null)
  const load = useCallback(async () => { const j = await get<WalletView>('/api/staff/early-pay/me'); setFailed(!j); if (j) setV(j) }, [])
  useEffect(() => {
    void load()
    void get<{ payslips: Payslip[] }>('/api/staff/payslips/me').then(j => setSlips(j ? j.payslips : null))
    void get<Mine>('/api/staff/portal/me').then(setMine)
    try { setGoal(readGoal(localStorage.getItem(GOAL_KEY))) } catch { /* no storage on this phone */ }
  }, [load])
  const close = useCallback(() => setSheet(null), []), done = (m: string) => { setSheet(null); setSaid(m); void load(); window.scrollTo({ top: 0 }) }
  const keep = (g: Goal | null) => { setGoal(g); try { if (g) localStorage.setItem(GOAL_KEY, JSON.stringify(g)); else localStorage.removeItem(GOAL_KEY) } catch { /* shown for now, not kept */ } }
  return (
    <div>
      <PageTop title="Wallet" sub="What you have earned, and when it is paid" />
      {said && <div style={{ marginBottom: 14 }}><Note tone="good">{said}</Note></div>}
      {failed && <Card style={{ marginBottom: 14 }}><p style={{ margin: 0, fontSize: 15, color: T.ink }}>{v ? 'This could not be refreshed, so it may be out of date.' : 'Your pay could not be loaded.'}</p><Btn kind="plain" style={{ marginTop: 10 }} onClick={() => void load()}>Try again</Btn></Card>}
      {v ? <><Earned v={v} /><EarlyPay v={v} onAsk={() => { setSaid(''); setSheet('ask') }} onStop={() => { setSaid(''); setSheet('stop') }} /><Tips v={v} /></> : !failed && <div aria-busy="true" style={{ height: 220, borderRadius: 18, background: T.line }} />}
      {slips !== undefined && <Slips slips={slips} />}
      {mine !== undefined && <><Title right={<Link href="/staff/portal/leave" style={{ fontSize: 14, color: T.deep, fontWeight: 600, padding: '14px 0', margin: '-14px 0' }}>Ask for leave</Link>}>Leave</Title><Card>{mine === null ? <p style={{ margin: 0, fontSize: 15, color: T.ink }}>Your leave could not be loaded.</p> : mine.balances.length ? mine.balances.map(b => <p key={b.leave_type} style={{ margin: '3px 0', fontSize: 15, color: T.ink }}><b>{b.remaining_days} days</b> {b.leave_type === 'annual' ? 'annual leave' : b.leave_type === 'sick' ? 'sick and carer’s leave' : b.leave_type}<span style={{ color: T.muted, fontSize: 14 }}>, counted from {dayWords(b.as_at)}</span></p>)
        : <p style={{ margin: 0, fontSize: 15, color: T.muted, lineHeight: 1.5 }}>{mine.identity.employment_type === 'casual' ? 'Casual shifts have no paid leave balance. You can still ask for days off.' : 'Your manager has not added your leave balance yet.'}</p>}</Card></>}
      {v && <GoalCard goal={goal} earned={walletSums(v).earned_cents} onSave={keep} />}
      {v && sheet === 'ask' && <AskSheet v={v} onClose={close} onDone={done} />}
      {v && sheet === 'stop' && <StopSheet v={v} onClose={close} onDone={done} />}
    </div>
  )
}
