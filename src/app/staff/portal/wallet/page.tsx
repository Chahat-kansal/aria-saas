'use client'
/** TEAM-2 — Wallet: what this person has earned and not been paid, early pay if their workplace offers it, tips, pay slips, super and leave. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AskSheet, EarlyPay, Earned, GoalCard, Slips, StopSheet, Tips } from '@/components/staff-app/Wallet'
import { fs, Card, Failed, Note, PageTop, Skeleton, T, Title, useLoad } from '@/components/staff-app/ui'
import { useWords } from '@/components/staff-app/words'
import type { LeaveBalance } from '@/lib/staff/leave-balance'
import type { Payslip } from '@/lib/staff/payslip'
import { GOAL_KEY, readGoal, walletSums, type Goal, type WalletView } from '@/lib/staff/wallet'

interface Mine { balances: LeaveBalance[]; identity: { employment_type?: string | null } }

export default function WalletPage() {
  const { w, day, known } = useWords()
  const pay = useLoad<WalletView>('/api/staff/early-pay/me'), slips = useLoad<{ payslips: Payslip[] }>('/api/staff/payslips/me'), mine = useLoad<Mine>('/api/staff/portal/me'), v = pay.data
  const [sheet, setSheet] = useState<'ask' | 'stop' | null>(null), [said, setSaid] = useState(''), [goal, setGoal] = useState<Goal | null>(null)
  useEffect(() => { try { setGoal(readGoal(localStorage.getItem(GOAL_KEY))) } catch { /* no storage on this phone */ } }, [])
  const close = useCallback(() => setSheet(null), []), done = (m: string) => { setSheet(null); setSaid(m); void pay.reload(); window.scrollTo({ top: 0 }) }
  const keep = (g: Goal | null) => { setGoal(g); try { if (g) localStorage.setItem(GOAL_KEY, JSON.stringify(g)); else localStorage.removeItem(GOAL_KEY) } catch { /* shown for now, not kept */ } }
  const days = (b: LeaveBalance) => (b.leave_type === 'annual' ? w('{n} days annual leave', { n: b.remaining_days }) : b.leave_type === 'sick' ? w('{n} days sick and carer’s leave', { n: b.remaining_days }) : w('{n} days {kind}', { n: b.remaining_days, kind: known(b.leave_type) }))
  const failed = (s: string) => s === 'failed' || s === 'denied'
  return (
    <div>
      <PageTop title={w('Wallet')} sub={w('What you have earned, and when it is paid')} />
      {said && <div style={{ marginBottom: 14 }}><Note tone="good">{said}</Note></div>}
      {pay.stale && <div style={{ marginBottom: 14 }}><Note tone="warn">{w('This could not be refreshed, so it may be out of date.')}</Note></div>}
      {v ? <><Earned v={v} /><EarlyPay v={v} onAsk={() => { setSaid(''); setSheet('ask') }} onStop={() => { setSaid(''); setSheet('stop') }} /><Tips v={v} /></> : failed(pay.state) ? <Failed what={w('Your pay')} onTry={() => void pay.reload()} /> : <Skeleton blocks={[220, 120]} />}
      {(slips.data || failed(slips.state)) && <Slips slips={slips.data?.payslips ?? null} onTry={() => void slips.reload()} />}
      {(mine.data || failed(mine.state)) && <><Title right={<Link href="/staff/portal/leave" style={{ fontSize: fs(14), color: T.deep, fontWeight: 600, display: 'inline-flex', alignItems: 'center', minHeight: 44, margin: '-12px 0' }}>{w('Ask for leave')}</Link>}>{w('Leave')}</Title>
        {!mine.data ? <Failed what={w('Your leave')} onTry={() => void mine.reload()} /> : <Card>{mine.data.balances.length ? mine.data.balances.map(b => <p key={b.leave_type} style={{ margin: '3px 0', fontSize: fs(15), color: T.ink }}><b>{days(b)}</b><span style={{ color: T.muted, fontSize: fs(14) }}>, {w('counted from {day}', { day: day(b.as_at) })}</span></p>)
          : <p style={{ margin: 0, fontSize: fs(15), color: T.muted, lineHeight: 1.5 }}>{mine.data.identity.employment_type === 'casual' ? w('Casual shifts have no paid leave balance. You can still ask for days off.') : w('Your manager has not added your leave balance yet.')}</p>}</Card>}</>}
      {v && <GoalCard goal={goal} earned={walletSums(v).earned_cents} onSave={keep} />}
      {v && sheet === 'ask' && <AskSheet v={v} onClose={close} onDone={done} />}
      {v && sheet === 'stop' && <StopSheet v={v} onClose={close} onDone={done} />}
    </div>
  )
}
