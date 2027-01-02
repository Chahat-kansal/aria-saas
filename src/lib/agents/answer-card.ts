/**
 * M11P2 — the owner's answer to one agent's card, and what came of it. The screens used to send it and never look at the reply, so an order that was
 * refused looked approved. When something else changed the same thing first, the reply says what, and the next Approve of that card goes ahead.
 */
const evens = new Map<string, string>()
export async function answerCard(type: string, id: string, action: 'approve' | 'reject' | 'snooze'): Promise<string | null> {
  try {
    const r = await fetch('/api/pos/agents/' + type, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, decision_id: id, ...(action === 'approve' && evens.has(id) ? { even: evens.get(id) } : {}) }) })
    const j = await r.json().catch(() => ({})) as { error?: string; even?: string; already?: boolean; success?: boolean }
    evens.delete(id)
    if (j.already && j.even) evens.set(id, j.even)
    return r.ok && j.success !== false ? null : j.error ?? 'That was not saved. Try again.'
  } catch { return 'No connection. Nothing was saved.' }
}
