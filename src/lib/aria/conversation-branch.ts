/**
 * S1 PHASES 2 & 3 — SUPERSEDE, NEVER DELETE.
 *
 * Regenerating an answer and editing an earlier question both replace part of a thread. Neither may
 * destroy what was there before: an owner who regenerates and prefers the first answer has lost it,
 * and a support question about "what did Aria tell me on Tuesday" needs the original to still exist.
 *
 * There is no messages table — `aria_conversations.messages` is a JSONB array — so a branch is
 * modelled INSIDE the message objects:
 *
 *   superseded_at : when this message stopped being part of the live thread
 *   superseded_by : the id of the message that replaced it (a parent pointer, in reverse)
 *   branch_root   : the id of the message the new branch grew from
 *
 * Nothing is spliced out of the array. `renderPath()` filters to what the owner should see, and the
 * superseded rows stay in the database for good.
 *
 * ~~DELIBERATELY NOT BUILT: any branch-navigation UI. A café owner will never sit and compare three
 * generations side by side; they want the newest one to be right. The old branch is for the
 * database and for support, not for the screen.~~
 *
 * SUPERSEDED 20 Dec 2026 (PARITY-2A Phase 3, report rows A4–A6, founder: "every feature you and other
 * AIs have"): the default Ask surface now shows a ‹ 1/2 › switcher on a regenerated answer. The data
 * model is unchanged — `earlierVersions()` below only READS the superseded rows this file already
 * keeps. Nothing is ever un-superseded by viewing an older version.
 */

export interface ThreadMessage {
  role: string
  content: string
  ts?: string
  id?: string
  incomplete?: boolean
  stopped_by?: string
  superseded_at?: string
  superseded_by?: string
  branch_root?: string
  edited_from?: string
  /**
   * S3 PHASE 1 — the ground truth this assistant turn was checked against, stored WITH the turn.
   * Absent (not empty) when the turn computed no anchors, so "never captured" stays distinct from
   * "captured nothing".
   */
  provenance?: { anchors: number[]; anchorLabels?: Record<string, string> }
  [k: string]: unknown
}

/** A stable id for a message that predates ids, derived from its position and timestamp. */
export function messageId(m: ThreadMessage, index: number): string {
  return String(m.id ?? `${index}:${m.ts ?? ''}`)
}

/** Is this message part of the thread the owner should see? */
export function isLive(m: ThreadMessage): boolean {
  return !m.superseded_at
}

/** The messages that render: everything not superseded, in order. */
export function renderPath(messages: ThreadMessage[] | null | undefined): ThreadMessage[] {
  return (messages ?? []).filter(isLive)
}

/** Index of the last LIVE assistant message, or -1. */
export function lastLiveAssistantIndex(messages: ThreadMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!
    if (m.role === 'assistant' && isLive(m)) return i
  }
  return -1
}

/**
 * PHASE 2 — regenerate. Marks the last live assistant turn superseded and returns the new array.
 *
 * The old row STAYS in the array. Length never shrinks; it only ever grows.
 */
export function supersedeLastAssistant(
  messages: ThreadMessage[],
  replacementId: string,
  now: string = new Date().toISOString(),
): { messages: ThreadMessage[]; supersededIndex: number } {
  const idx = lastLiveAssistantIndex(messages)
  if (idx === -1) return { messages, supersededIndex: -1 }

  const next = messages.map((m, i) =>
    i === idx ? { ...m, superseded_at: now, superseded_by: replacementId } : m,
  )
  return { messages: next, supersededIndex: idx }
}

/**
 * PHASE 3 — edit and re-run. Marks the edited message AND everything after it superseded, then the
 * caller appends the edited question and its new answer.
 *
 * Everything downstream is superseded rather than removed, because an answer that was given is a
 * fact about what happened, whatever the question was later changed to.
 */
export function supersedeFrom(
  messages: ThreadMessage[],
  fromIndex: number,
  replacementId: string,
  now: string = new Date().toISOString(),
): { messages: ThreadMessage[]; supersededCount: number } {
  if (fromIndex < 0 || fromIndex >= messages.length) {
    return { messages, supersededCount: 0 }
  }
  let count = 0
  const next = messages.map((m, i) => {
    if (i < fromIndex || !isLive(m)) return m
    count++
    return { ...m, superseded_at: now, superseded_by: replacementId }
  })
  return { messages: next, supersededCount: count }
}

/** The index of the Nth live message — the client counts what it can see, the server stores all. */
export function liveIndexToAbsolute(messages: ThreadMessage[], liveIndex: number): number {
  let seen = -1
  for (let i = 0; i < messages.length; i++) {
    if (isLive(messages[i]!)) {
      seen++
      if (seen === liveIndex) return i
    }
  }
  return -1
}

/* ── PARITY-2A PHASE 3 — READ BACK THE EARLIER ANSWERS A REGENERATE KEPT ───────────────────────── */

/** One earlier answer to the same question, and what followed it before it was replaced. */
export interface EarlierVersion {
  content: string
  blocks?: unknown
  followups?: unknown
  provenance?: ThreadMessage['provenance']
  downloads?: unknown
  /** Messages that came after this answer on its own branch (a mid-thread regenerate). */
  tail: Array<{ role: string; content: string }>
}

const pickAnswer = (m: ThreadMessage): Omit<EarlierVersion, 'tail'> => ({
  content: String(m.content ?? ''),
  ...(m.blocks !== undefined ? { blocks: m.blocks } : {}),
  ...(m.followups !== undefined ? { followups: m.followups } : {}),
  ...(m.provenance ? { provenance: m.provenance } : {}),
  ...(m.downloads !== undefined ? { downloads: m.downloads } : {}),
})

/**
 * The earlier answers a live assistant message replaced, OLDEST FIRST, following the
 * `superseded_by` chain. Only REGENERATIONS count: an edit that changed the question is a different
 * question, not another answer to this one, so a group whose superseded question differs from the
 * live one is skipped. Pure; reads only.
 */
export function earlierVersions(all: ThreadMessage[], liveAnswerIndex: number): EarlierVersion[] {
  const live = all[liveAnswerIndex]
  if (!live || live.role !== 'assistant' || !isLive(live)) return []
  // the live question this answer answers: the nearest live user message before it
  let question: string | null = null
  for (let i = liveAnswerIndex - 1; i >= 0; i--) {
    const m = all[i]!
    if (m.role === 'user' && isLive(m)) { question = String(m.content ?? ''); break }
  }
  const out: EarlierVersion[] = []
  const seen = new Set<string>()
  let currentId: string | undefined = typeof live.id === 'string' ? live.id : undefined
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId)
    const group = all.filter(m => m.superseded_by === currentId)
    if (group.length === 0) break
    let start = 0
    if (group[0]!.role === 'user') {
      if (question === null || String(group[0]!.content ?? '') !== question) break
      start = 1
    }
    const ansAt = group.findIndex((m, k) => k >= start && m.role === 'assistant')
    if (ansAt === -1) break
    const answer = group[ansAt]!
    out.unshift({
      ...pickAnswer(answer),
      tail: group.slice(ansAt + 1).map(m => ({ role: m.role, content: String(m.content ?? '') })),
    })
    currentId = typeof answer.id === 'string' ? answer.id : undefined
  }
  return out
}

/**
 * `renderPath()` with each live answer's earlier versions attached as `earlier_versions` — absent
 * (not empty) when there are none. Same length and order as `renderPath()`, so paging is unchanged.
 */
export function renderPathWithVersions(messages: ThreadMessage[] | null | undefined): ThreadMessage[] {
  const all = messages ?? []
  const out: ThreadMessage[] = []
  all.forEach((m, i) => {
    if (!isLive(m)) return
    if (m.role !== 'assistant') { out.push(m); return }
    const v = earlierVersions(all, i)
    out.push(v.length > 0 ? { ...m, earlier_versions: v } : m)
  })
  return out
}
