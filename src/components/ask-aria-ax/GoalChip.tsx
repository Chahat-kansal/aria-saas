'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'

/**
 * PARITY-FEAT-1 P4 (G5) — which goal this chat sits in. A chat inside a goal is answered with the
 * goal's target and the owner's instructions for it. Choosing a goal for an OPEN thread moves it
 * there at once (PATCH /api/aria/ask/thread); for a new chat it is sent with the first question.
 * Private chats never sit in a goal — the chip is not shown for them.
 */
interface GoalLite { id: string; title: string; status: string }

export default function GoalChip({
  conversationId, goalId, onChange, disabled,
}: { conversationId: string | null; goalId: string | null; onChange: (id: string | null) => void; disabled?: boolean }) {
  const [goals, setGoals] = useState<GoalLite[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetch('/api/aria/goals')
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'Goals could not be read.'); return j })
      .then(j => setGoals(((j.goals ?? []) as GoalLite[])))
      .catch(e => setErr((e as Error).message))
  }, [])

  const choose = async (id: string | null) => {
    setErr(null)
    if (!conversationId) { onChange(id); return }
    setSaving(true)
    try {
      const r = await fetch('/api/aria/ask/thread', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: conversationId, goal_id: id }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'The chat was not moved.')
      onChange(id)
    } catch (e) { setErr((e as Error).message) } finally { setSaving(false) }
  }

  if (goals && goals.length === 0 && !goalId) {
    return <Link className="mode ax-goal" href="/dashboard/aria/goals" title="Group chats and files under a goal, with instructions Aria follows">🎯 Goals</Link>
  }
  return (
    <span className="ax-goal-wrap">
      <label className="ax-goal-label" htmlFor="ax-goal-select">🎯</label>
      <select id="ax-goal-select" className="ax-goal-select" value={goalId ?? ''} disabled={disabled || saving || !goals}
        aria-label="Goal for this chat" title="Goal for this chat"
        onChange={e => void choose(e.target.value || null)}>
        <option value="">No goal</option>
        {(goals ?? []).map(g => <option key={g.id} value={g.id}>{g.title}{g.status !== 'active' ? ' (' + g.status + ')' : ''}</option>)}
      </select>
      {err && <span className="ax-goal-err" role="alert">{err}</span>}
    </span>
  )
}
