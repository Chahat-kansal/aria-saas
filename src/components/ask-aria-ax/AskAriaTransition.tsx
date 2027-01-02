'use client'
import HowWorked from './HowWorked'
import ChatMarksControls from './ChatMarksControls'
import type { Work } from '@/lib/aria/how-worked'
import CatchInput from '@/components/catch/CatchInput'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAriaStream } from './useAriaStream'
import AriaAvatarMount from './AriaAvatarMount'
import AnswerMarkdown from './AnswerMarkdown'
import type { ProvenanceInput } from '@/lib/aria/figure-provenance'
import { fallbackTitle } from '@/lib/aria/thread-title'
import ThreadsPanel from './rooms/ThreadsPanel'
import AwaitingRoom from './rooms/AwaitingRoom'
import MadeForYouRoom from './rooms/MadeForYouRoom'
import VoiceInput from '@/components/aria/VoiceInput'
import ChatSuggestions from '@/components/aria/ChatSuggestions'
import { SkillPicker } from '@/components/aria/SkillPicker'
import { ComposerAssist, type MentionPick } from './ComposerAssist'
import { readAbout, turnRecords } from '@/lib/aria/ask/about-link'
import ShiftOpener from './ShiftOpener'
import { BlockRenderer } from '@/components/dashboard/BlockRenderer'
import AuditLogCard from '@/components/aria/AuditLogCard'
import { segmentFigures } from '@/lib/aria/figure-provenance'
import { advisorShortfallNote } from '@/lib/aria/council-advisors'
import { toClipboardMarkdown } from '@/lib/aria/copy-markdown'
import { readDraft, writeDraft, clearDraft, adoptDraft } from '@/lib/aria/draft-store'
import { topicPrompt } from '@/lib/aria/ask-topic'
import { readThreadId, syncThreadUrl, restoreThread, rememberScroll, recallScroll } from '@/lib/aria/thread-session'
import PlanCard from './PlanCard'
import { followPlan } from '@/lib/aria/works/follow-plan'
import { rehydratePlan, type PlanResult, type StoredPlanRow, type StoredStepRow } from '@/lib/aria/works/plan-shape'
import { formatAxFigure, type AxContext } from '@/lib/aria/ax-context-types'
import { welcomeCopy } from '@/lib/aria/ax-welcome-copy'
import type { AutonomyMode, AutonomyState } from '@/lib/aria/autonomy'
import type { AskBlock } from '@/lib/aria/ask-types'
import { dropBlocksEchoingAnswer } from '@/lib/aria/block-content'
import {
  extractDeliverableIds, stripDeliverableSentinels, normaliseDownloads, normaliseDeliverable,
  recoverStoredDownloads, cleanStoredAssistantContent, type TurnDownload, type TurnDeliverable,
} from '@/lib/aria/turn-outputs'
import { DeliverableToolbar } from '@/components/aria/DeliverableToolbar'
import { ArtifactCard } from '@/components/aria/ArtifactCard'
import { SharePanel } from '@/components/aria/SharePanel'
import { RecipesSheet } from '@/components/aria/RecipesSheet'
import { threadToMarkdown, threadToHtml, exportFilename, saveTextFile, saveBlobFile, printHtmlDocument, type ThreadExportInput } from '@/lib/aria/thread-export'
import { readAvatarMuted, writeAvatarMuted, avatarSpeechText } from '@/lib/aria/avatar-mute'
import { ATTACH_ACCEPT, mergeAttachments, attachmentIcon, userTextWithAttachments } from '@/lib/aria/attach-accept'
import { photoProposalKind, type PhotoProposalKind } from '@/lib/aria/input/photo-proposal'
import AnswerFeedback, { type SavedRating } from './AnswerFeedback'
import RuleSuggestions from '@/components/aria/RuleSuggestions'
import FileLibraryPicker from './FileLibraryPicker'
import GoalChip from './GoalChip'
import { libraryFileAsFile } from '@/lib/aria/files/client'
import { ratingsByTs } from '@/lib/aria/ask/feedback-client'
import { TurnDownloads } from '@/components/aria/TurnDownloads'
import { storedTurnExtras } from '@/lib/aria/stored-turn-extras'
import { planRegenerate, visibleTurns, versionPosition } from '@/lib/aria/answer-versions'
import { TALK_STYLES, readTalkStyle, writeTalkStyle, type TalkStyle } from '@/lib/aria/talk-style'
import { readAnswerDepth, hasDeviceDepthChoice, writeAnswerDepth, type AnswerDepth } from '@/lib/aria/answer-depth'
// PARITY-RESEARCH P2 — the "Search the web" switch.
import { readWebMode, writeWebMode } from '@/lib/aria/search/web-mode'
// PARITY-RESEARCH P3 — a research task's live progress inside the thread.
import { ResearchJobCard } from './ResearchJobCard'
import { JobStrip } from './JobStrip'
import ActionApprovalCard, { type ApprovalState } from './ActionApprovalCard'
// MICRO-10 — micro-interactions (pill glide, magnetic send, origin-aware menu, skeleton handoff).
import { magnetic, originPop } from '@/components/motion/enhancers'
import { useTabPill } from '@/components/motion/TabPill'
import { SkeletonHandoff } from '@/components/motion/SkeletonHandoff'
import ThinkingLine from './ThinkingLine'
import LineIcon from '@/components/ui/LineIcon'
import { readAskAppearance, writeAskAppearance, applyAskAppearance, type AskAppearance } from '@/lib/aria/ask-appearance'
import AskSheet from './AskSheet'
import VoiceSettings from '@/components/voice/VoiceSettings'
import HandsBusyVoice, { type SettledTurn } from '@/components/voice/HandsBusyVoice'
import { spokenToRequest } from '@/lib/voice/spoken-request'
import { changesBetween, planPrint } from '@/lib/decisions/exact'
import { proposalFrom, actionDecisionRequest, sendMessageRequest, type ActionProposal } from '@/lib/aria/action-approval'

/**
 * ASK ARIA — ONE SCREEN, TWO STATES, AND NOW THE ROOMS.
 *
 * WELCOME (no thread) → WORKING (a thread is open), with the single animated transition between
 * them. Every class name comes from docs/design/ask-aria-transition.html and the stylesheet is that
 * file's <style> block lifted byte-for-byte. Nothing is re-authored; new elements use appended rules.
 *
 * ── THE THREE RULES THIS COMPONENT HOLDS ────────────────────────────────────────────────────────
 *
 * 1. NO FAKE CONTROLS. Every control below either does something real or is not here. MS17 phase 1
 *    counted TEN that did nothing: four room tabs, two mics, attach, share, more, and a mode chip
 *    that was a <span> dressed as a dropdown. Eight are now wired; two were removed and the reasons
 *    are in RUN-MS17.md. There is no disabled-but-styled third state.
 *
 * 2. THE AVATAR IS ONE DOM NODE. `.orbit`/`.corona`/`.figure` render exactly once and are never
 *    inside a conditional, so the 250px → 148px change tweens instead of remounting.
 *
 * 3. BOTH STATES ARE ALWAYS IN THE DOM. `.noticed`, `.bigask` and `.talk` are always rendered; the
 *    lifted CSS collapses them. Conditionally rendering them would make the transition a cut.
 *
 * THE DRAWN CSS FACE IS NEVER RENDERED. The contract carries it inside #ax-avatar as a marked
 * placeholder; it is not Aria and it is not reproduced here in any state.
 */

interface Turn {
  role: 'user' | 'aria'
  text: string
  streaming?: boolean
  skill?: string | null
  disagrees?: boolean
  blocks?: AskBlock[] | null
  /**
   * ASK-PARITY-1 P1 — the files this turn produced (reports, spreadsheets, posters) and the
   * deliverable it built. Both were returned by the route and dropped here until this phase.
   */
  downloads?: TurnDownload[]
  deliverable?: TurnDeliverable | null
  /** PARITY-RESEARCH P3 — this turn is a research task; its card polls the task and shows the report. */
  researchTaskId?: string
  /** A stored `[DELIVERABLE:<id>]` whose row is still being fetched (reopened thread). */
  deliverableIds?: string[]
  /** Migrated from the old surface: it showed when the council answered. */
  usedCouncil?: boolean
  /** S1 phase 1 — the owner pressed Stop. A partial answer, never shown as a finished one. */
  incomplete?: boolean
  /**
   * S8 PHASE 2 — the advisors that did not report back on this turn. An answer from two of four
   * is not wrong, but it must not present as complete.
   */
  advisorsLost?: string[]
  /** S1 phase 8 — up to three suggested next questions, from the route's own payload. */
  followups?: string[]
  /**
   * S3 PHASE 1 — the anchors this answer was grounded against, carried from the route and, for a
   * restored thread, from the stored message. Absent means the turn captured no ground truth, and
   * every figure in it renders plain — the honest outcome, not a degraded one.
   */
  provenance?: ProvenanceInput
  /**
   * M11B PHASE 1 — this turn IS a plan rather than an answer. Carried on the turn (not a parallel
   * list) so it scrolls, restores and re-renders with everything else, and so a thread that had a
   * plan in it still has one after a reload.
   */
  plan?: {
    planId: string | null; result: PlanResult; status: string | null
    /** M11B phase 3 — what each step actually did, once the plan has been run. */
    outcomes?: Array<{ step_index: number; title: string; result: 'ran' | 'skipped' | 'failed'; note: string }>
    /** M11B phase 4 — the report, generated from the step rows. */
    report?: string | null
    /** M24 — the server said the engine is carrying it out, so it goes on without this page. */
    carriesOn?: boolean
  }
  /**
   * PARITY-2A P2 — an action Aria has STAGED and not run (`result.action` fork/preview). Live turns
   * only: a reopened thread does not re-offer it, because the server-side pending action may have
   * expired or been replaced, and a button for a thing that is gone is a fake control.
   */
  proposal?: ActionProposal
  proposalState?: ApprovalState
  proposalNote?: string | null
  /**
   * PARITY-2A P3 — earlier answers to the SAME question (regenerations), oldest first, each with the
   * turns that followed it on its own branch; and which one is on screen (null/undefined = latest).
   * Viewing an older one is read-only and changes nothing server-side.
   */
  alts?: Array<{ answer: Turn; tail: Turn[] }>
  showAlt?: number | null
  /**
   * PARITY-FEAT-1 P1 — the stored `ts` of this answer (the route's additive `message_ts` for a live
   * turn, the stored message's `ts` for a reopened one). The thumbs are keyed on it; absent means
   * this answer was never stored, so it shows no thumbs.
   */
  messageTs?: string
  /** GAPS-1 (B3) — what this answer read and how long it took (stored with the answer since FEAT-186). */
  work?: Work | null
}

/** PARITY-2A P3 — a stored earlier version (history route `earlier_versions`) → a renderable alt. */
type StoredVersion = { content?: unknown; blocks?: unknown; followups?: unknown; provenance?: ProvenanceInput; downloads?: unknown; tail?: Array<{ role?: unknown; content?: unknown }> }
function altsFromStored(v: unknown): Turn['alts'] {
  if (!Array.isArray(v) || v.length === 0) return undefined
  return (v as StoredVersion[]).map(x => {
    const content = String(x.content ?? '')
    return {
      answer: {
        role: 'aria' as const, streaming: false,
        text: cleanStoredAssistantContent(content),
        downloads: recoverStoredDownloads('assistant', content, x.downloads),
        provenance: x.provenance,
        ...storedTurnExtras(x),
      },
      tail: (Array.isArray(x.tail) ? x.tail : []).map(m => ({
        role: (m.role === 'user' ? 'user' : 'aria') as 'user' | 'aria',
        text: m.role === 'user' ? String(m.content ?? '') : cleanStoredAssistantContent(String(m.content ?? '')),
        streaming: false,
      })),
    }
  })
}

/** The rooms that survived phase 3. "Routines" is absent — see RUN-MS17.md. */
type Room = 'ask' | 'awaiting' | 'made'

const ROOMS: Array<{ id: Room; label: string }> = [
  { id: 'ask', label: 'Ask' },
  { id: 'awaiting', label: 'Awaiting you' },
  { id: 'made', label: 'Made for you' },
]

const MODES: Array<{ id: AutonomyMode; label: string }> = [
  { id: 'suggest', label: 'Suggest' },
  { id: 'copilot', label: 'Co-pilot' },
  // 'auto' removed from the owner control 19 Dec 2026 — founder rule: Aria never acts on its own.
]

/** The mockup's three dot styles, in order. Identity only — never an accent. */
const DOT_CLASS = ['p', 'p b', 'p c']

const GREETING_WORD: Record<'morning' | 'afternoon' | 'evening', string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' }

function greeting(d: Date): string {
  const h = d.getHours()
  if (h < 12) return 'Morning'
  if (h < 17) return 'Afternoon'
  return 'Evening'
}

export default function AskAriaTransition() {
  const [working, setWorking] = useState(false)
  const [room, setRoom] = useState<Room>('ask')
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [welcomeInput, setWelcomeInput] = useState('')
  const [ctx, setCtx] = useState<AxContext | null>(null)
  const [ctxLoading, setCtxLoading] = useState(true)
  const [ctxUnreadable, setCtxUnreadable] = useState(false)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [autonomy, setAutonomy] = useState<(AutonomyState & { explanations?: Record<string, string> }) | null>(null)
  const [autonomyNote, setAutonomyNote] = useState<string | null>(null)
  const [savingMode, setSavingMode] = useState(false)
  const [openSrc, setOpenSrc] = useState<string | null>(null)
  const [threadsOpen, setThreadsOpen] = useState(false)
  const [skillsOpen, setSkillsOpen] = useState(false)
  // ASK-DECLUTTER-1 (22 Dec, founder on a phone: "all that features lining up in the chat panel") — the
  // composer's controls live in one Tools sheet behind ＋. Every control is kept (RULE 0); only where it sits changed.
  const [toolsOpen, setToolsOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  // ASK-PARITY-1 P3 — files riding on the NEXT question (classic's multipart path), and why any
  // file did not attach. Separate from `uploading`, which is the receipt/invoice reader below.
  const [attachedFiles, setAttachedFiles] = useState<File[]>([])
  const [attachNote, setAttachNote] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  // ASK-PARITY-1 P5 — read-aloud mute, per device. `silenced` is the reply that settled while muted,
  // so unmuting never reads out an answer the owner has already read.
  const [muted, setMuted] = useState(false)
  const [silenced, setSilenced] = useState('')
  // ASK-PARITY-1 P6 — the export menu, and what happened when it was used.
  const [exportOpen, setExportOpen] = useState(false)
  const [exportNote, setExportNote] = useState<string | null>(null)
  // Migrated from the old surface (page.tsx:534): the provider-degraded / total-outage notice.
  // It is set ONLY from what the route reports, never guessed.
  const [degraded, setDegraded] = useState<{ note: string; outage: boolean; provider?: string | null } | null>(null)
  const [copied, setCopied] = useState<number | null>(null)
  // PARITY-FEAT-1 P1 — this thread's saved ratings, by answer stamp (ms since epoch as a string).
  const [ratings, setRatings] = useState<Record<string, SavedRating>>({})
  // FEEDBACK-LEARN-1 P2 — bumped when a 👎 is saved, so the suggestion card above the composer re-reads.
  const [downTick, setDownTick] = useState(0)
  // PARITY-FEAT-1 P2 — Private chat: the open thread (or the next new one) is incognito — not in
  // history or search, never remembered or summarised, deleted after the keep period (30 days).
  const [privateMode, setPrivateMode] = useState(false)
  const [privateNote, setPrivateNote] = useState<string | null>(null)
  // PARITY-FEAT-1 P3 — the file library picker (re-attach a saved file to the next question).
  const [libraryOpen, setLibraryOpen] = useState(false)
  // PARITY-FEAT-1 P4 — the goal this chat sits in (or the one the next new chat starts in).
  const [goalId, setGoalId] = useState<string | null>(null)
  // FEAT-186 (A15) — memory is off for the open (or next new) chat.
  const [memoryOff, setMemoryOff] = useState(false)
  // S1 phase 3 — which rendered message is being edited, and its working text.
  const [editing, setEditing] = useState<{ index: number; text: string } | null>(null)
  // M11B phase 1 — a plan is being built. Separate from isBusy: the planner is not the stream.
  const [planning, setPlanning] = useState(false)
  // M11B phase 2 — which plan is mid-approval. Per plan id, not a boolean: two plans can be on
  // screen and only the one being approved should show as busy.
  const [approvingId, setApprovingId] = useState<string | null>(null)

  const { send, cancel, retry, text, stage, error, isBusy, stageLabel } = useAriaStream()
  // PARITY-2A P3 — the earlier answers a regenerate hands to the answer that replaces them.
  const pendingAltsRef = useRef<Array<{ answer: Turn; tail: Turn[] }> | null>(null)
  // PARITY-2A P4 — how Aria talks to this owner on THIS device. Read after mount (localStorage).
  const [talkStyle, setTalkStyle] = useState<TalkStyle>('normal')
  useEffect(() => { setTalkStyle(readTalkStyle()) }, [])
  // PARITY-FEAT-1 P1 — the owner's saved thumbs for the open thread. A failed read leaves the
  // thumbs unset (they still work); it never shows a rating that was not read.
  useEffect(() => {
    setRatings({})
    if (!conversationId) return
    let cancelled = false
    fetch('/api/aria/ask/feedback?conversation_id=' + encodeURIComponent(conversationId))
      .then(r => (r.ok ? r.json() : null))
      .then((j: { feedback?: unknown } | null) => { if (!cancelled && j) setRatings(ratingsByTs(j.feedback)) })
      .catch(() => { /* unrated is the honest default */ })
    return () => { cancelled = true }
  }, [conversationId])
  const chooseTalkStyle = useCallback((s: TalkStyle) => { setTalkStyle(s); writeTalkStyle(s) }, [])
  // PARITY-2A P5 — Quick / Think it through, per device. Quick is exactly the old behaviour.
  const [depth, setDepth] = useState<AnswerDepth>('quick')
  // GAPS-1 — a finished goal job links here: `?made=1` opens the room its result is in; `?made=<id>` opens that result too.
  const [madeId, setMadeId] = useState<string | null>(null)
  useEffect(() => { const made = new URLSearchParams(window.location.search).get('made'); if (made) { if (/^[0-9a-f-]{36}$/i.test(made)) setMadeId(made); setRoom('made'); setWorking(true) } }, [])
  // MICRO-10 04 — the rooms pill and the Quick/Think switch glide to the one you pick.
  const roomPill = useTabPill<HTMLElement>(room)
  const depthPill = useTabPill<HTMLSpanElement>(depth)
  useEffect(() => {
    setDepth(readAnswerDepth())
    // PARITY-14+15 P2 (P9) — no choice on this device yet → the owner's default for this role.
    if (hasDeviceDepthChoice()) return
    let cancelled = false
    fetch('/api/aria/capabilities').then(r => (r.ok ? r.json() : null))
      .then((j: { my_default_depth?: unknown } | null) => { if (!cancelled && j && (j.my_default_depth === 'think' || j.my_default_depth === 'quick')) setDepth(j.my_default_depth) })
      .catch(() => { /* Quick, exactly as before */ })
    return () => { cancelled = true }
  }, [])
  const chooseDepth = useCallback((d: AnswerDepth) => { setDepth(d); writeAnswerDepth(d) }, [])
  // PARITY-RESEARCH P2 — "Search the web", per device. Off sends nothing and changes nothing.
  const [webMode, setWebMode] = useState(false)
  // PARITY-10 P3 — records @-mentioned in the next question (sent as { type, id } only).
  const [mentions, setMentions] = useState<MentionPick[]>([])
  useEffect(() => { setWebMode(readWebMode()) }, [])
  const toggleWebMode = useCallback(() => { setWebMode(v => { writeWebMode(!v); return !v }) }, [])
  // PARITY-RESEARCH P3 — "Research": a long, multi-step web research task on the background runner.
  // The question is what is in the composer; the thread shows the task's real steps and the report.
  const [researchStarting, setResearchStarting] = useState(false)
  const startResearch = useCallback(async (raw: string) => {
    const question = raw.trim()
    if (!question || researchStarting) return
    setResearchStarting(true)
    try {
      const r = await fetch('/api/aria/research', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, ...(conversationId ? { conversation_id: conversationId } : {}) }),
      })
      const j = await r.json().catch(() => ({})) as { task_id?: string; error?: string }
      setInput('')
      setTurns(prev => [...prev, { role: 'user', text: question },
        j.task_id
          ? { role: 'aria', text: 'Researching this on the web — the steps show below as they happen.', researchTaskId: j.task_id }
          : { role: 'aria', text: j.error ?? 'Research could not start right now.' }])
    } catch {
      setTurns(prev => [...prev, { role: 'user', text: question }, { role: 'aria', text: 'Research could not start — check your connection and try again.' }])
    } finally {
      setResearchStarting(false)
    }
  }, [conversationId, researchStarting])
  const flowRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const chatFileInputRef = useRef<HTMLInputElement>(null)

  // ── live context ────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    fetch('/api/aria/ax-context')
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<AxContext> })
      .then(d => { if (!cancelled) { setCtx(d); setCtxUnreadable(false) } })
      // A failed read is stated, never smoothed into an empty-but-fine screen.
      .catch(() => { if (!cancelled) setCtxUnreadable(true) })
      .finally(() => { if (!cancelled) setCtxLoading(false) })
    return () => { cancelled = true }
  }, [])

  // ── the real autonomy setting ───────────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    fetch('/api/aria/autonomy')
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!cancelled && d) setAutonomy(d) })
      .catch(() => { /* the control shows its unknown state */ })
    return () => { cancelled = true }
  }, [])

  /**
   * M11 PHASE 1 — the offset a restore should land on, when the owner had scrolled up.
   *
   * Null in the ordinary case, and the ordinary case is the bottom: a new message arriving must
   * always pull the view to it. This is set ONCE by the reload restore below and consumed by the
   * very next run of the scroll effect, so it can never hold a live conversation away from its
   * newest turn.
   */
  const pendingScrollRef = useRef<number | null>(null)

  useEffect(() => {
    if (!flowRef.current) return
    const pending = pendingScrollRef.current
    if (pending !== null) {
      pendingScrollRef.current = null
      // Clamp: the thread may render shorter than it did last time (S2B pages the tail at 50
      // messages), and an offset past the end would silently become the bottom anyway.
      const max = Math.max(0, flowRef.current.scrollHeight - flowRef.current.clientHeight)
      flowRef.current.scrollTop = Math.min(pending, max)
      return
    }
    flowRef.current.scrollTop = 9e9
  }, [turns.length, text, room])

  /**
   * S2 PHASE 5 — restore this thread's unsent draft.
   *
   * Runs on every thread change, so switching threads swaps drafts rather than carrying one across.
   * A draft is per-thread precisely so a half-written note to one supplier cannot surface in a
   * conversation about something else.
   */
  useEffect(() => {
    setInput(readDraft(conversationId))
  }, [conversationId])

  const chooseMode = useCallback(async (mode: AutonomyMode) => {
    if (savingMode || !autonomy) return
    setAutonomyNote(null)
    setSavingMode(true)
    try {
      const res = await fetch('/api/aria/autonomy', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      })
      if (res.ok) {
        const saved = await res.json() as AutonomyState
        setAutonomy(prev => ({ ...(prev as AutonomyState), ...saved }))
      } else {
        setAutonomyNote("Couldn't save that — your setting is unchanged.")
      }
    } catch {
      setAutonomyNote("Couldn't save that — your setting is unchanged.")
    } finally { setSavingMode(false) }
  }, [autonomy, savingMode])

  // PARITY-3 P1 — the photo-proposal reader is declared further down; ask() reaches it through a ref.
  const uploadFileRef = useRef<((file: File, kind?: PhotoProposalKind, message?: string) => Promise<void>) | null>(null)
  const ask = useCallback(async (
    prompt: string,
    /**
     * S1 phases 2 & 3. 'regenerate' re-runs the last answer; 'edit' replaces an earlier question.
     * Both SUPERSEDE rather than delete — the old rows stay in the database (conversation-branch.ts).
     */
    branch?: { regenerate?: true } | { editLiveIndex: number },
    /**
     * S8 PHASE 3 — the record this question came from, when it came from clicking one of Aria's
     * own notices. An id and a source; never the notice's text. The route re-reads the row itself,
     * scoped to the business, so nothing sent from here has to be trusted.
     */
    noticeRef?: { id: string; source: 'aria_action' | 'deliverable' },
    /**
     * PARITY-2A P2 — what the owner's bubble says when it differs from what is sent. Approve sends
     * the pending-action lane's `confirm`; the owner reads "Yes, go ahead." — classic's wording.
     */
    shownAs?: string,
  ) => {
    const msg = prompt.trim()
    // PARITY-2A P3 — set by regenerateAt() just before this call; taken once, so it can never leak
    // onto a later, unrelated answer.
    const carriedAlts = pendingAltsRef.current
    pendingAltsRef.current = null
    // ASK-PARITY-1 P3 — a new question carries whatever is attached; a regenerate or an edit
    // re-runs an earlier question and never picks up files meant for the next one.
    const files = branch ? [] : attachedFiles
    if ((!msg && files.length === 0) || isBusy) return
    // PARITY-3 P1 (E4) — ONE photo with "we got this delivery" / "count this shelf" becomes a
    // propose-only card (photo-proposal route) instead of a free-text read. Private chats keep the
    // ordinary path (the proposal route stores an ordinary thread).
    const photoKind = !branch && !privateMode && files.length === 1 && files[0].type.startsWith('image/') ? photoProposalKind(msg) : null
    if (photoKind) {
      setAttachedFiles([]); setAttachNote(null); setInput(''); setWelcomeInput('')
      await uploadFileRef.current?.(files[0], photoKind, msg)
      return
    }
    // PARITY-FEAT-1 P2 — a private chat's row is created BEFORE its first question, so that turn is
    // already private when it runs. If it cannot be created, nothing is sent: sending it as an
    // ordinary chat would be the one outcome the owner asked us not to produce.
    let threadId = conversationId
    if (!threadId && privateMode) {
      try {
        const res = await fetch('/api/aria/ask/private', { method: 'POST' })
        const j = await res.json().catch(() => ({})) as { conversation_id?: string; error?: string }
        if (!res.ok || !j.conversation_id) throw new Error(j.error ?? 'A private chat could not be started. Nothing was sent.')
        threadId = j.conversation_id
        setConversationId(threadId)
        setPrivateNote(null)
      } catch (e) {
        setPrivateNote((e as Error).message)
        return
      }
    }
    setRoom('ask')            // asking always returns you to the conversation
    setWorking(true)          // enter WORKING — the transition runs
    setInput('')
    setWelcomeInput('')
    // S2 phase 5 — the thought has been sent, so it is no longer a draft.
    clearDraft(conversationId)
    if (files.length > 0) { setAttachedFiles([]); setAttachNote(null) }
    const sentMentions = mentions
    if (sentMentions.length > 0) setMentions([])
    // PARITY-2A P3 — asking always continues from the LATEST answers, so any older version on screen
    // snaps back first; what is shown then matches what the server's thread actually holds.
    setTurns(prev => [...prev.map(t => (t.showAlt != null ? { ...t, showAlt: null } : t)), { role: 'user', text: shownAs ?? userTextWithAttachments(msg, files.map(f => f.name)) }, { role: 'aria', text: '', streaming: true }])

    const askedAt = Date.now() // GAPS-1 (B3)
    const result = await send({
      message: msg,
      conversation_id: threadId,
      // PARITY-2A P4 — additive; an older server ignores it and answers as Normal.
      talk_style: talkStyle,
      // PARITY-2A P5 — additive; an older server ignores it and answers as Quick.
      depth,
      // PARITY-RESEARCH P2 — additive and only when on; an older server ignores it.
      ...(webMode ? { web_search: true } : {}),
      // PARITY-10 P3 — additive; an older server ignores it.
      ...turnRecords(sentMentions),
      ...(noticeRef ? { notice_ref: noticeRef } : {}),
      // PARITY-FEAT-1 P4 — a NEW chat started in a goal; an existing thread carries its own.
      ...(!threadId && goalId && !privateMode ? { goal_id: goalId } : {}),
      ...(memoryOff && !privateMode ? { memory_off: true } : {}),
      ...(branch && 'regenerate' in branch ? { regenerate: true } : {}),
      ...(branch && 'editLiveIndex' in branch ? { edit_live_index: branch.editLiveIndex } : {}),
    }, undefined, files)

    // PARITY-2A P2 — a staged action, if this answer carries one. Only the newest card keeps its buttons.
    const proposal = proposalFrom(result?.action)
    setTurns(prev => {
      const updated = proposal
        ? prev.map(t => (t.proposal && t.proposalState === 'pending' ? { ...t, proposalState: 'replaced' as const } : t))
        : [...prev]
      const last = updated[updated.length - 1]
      if (last?.role === 'aria') {
        updated[updated.length - 1] = {
          ...(proposal ? { proposal, proposalState: 'pending' as const, proposalNote: null } : {}),
          ...(carriedAlts && carriedAlts.length > 0 ? { alts: carriedAlts, showAlt: null } : {}),
          role: 'aria',
          text: stripDeliverableSentinels(String(result?.response ?? '')),
          streaming: false,
          // ASK-PARITY-1 P1 — the route's files and deliverable, no longer thrown away.
          downloads: normaliseDownloads(result?.downloads),
          deliverable: normaliseDeliverable(result?.deliverable),
          skill: (result?.tool_calls ?? [])[0]?.name ?? null,
          work: result && !result.incomplete ? { secs: (Date.now() - askedAt) / 1000, tools: result.tool_calls ?? [], council: Boolean(result.used_council), figures: 0 } : null,
          blocks: (result?.blocks as AskBlock[] | null | undefined) ?? null,
          usedCouncil: Boolean(result?.used_council),
          // S1 phase 1 — a stopped turn keeps its partial text and says it is partial.
          incomplete: Boolean(result?.incomplete ?? result?.stopped),
          // Deliberately NOT folded into `incomplete`: that one means "you pressed stop", and
          // conflating a user's own action with a council shortfall would make both unreadable.
          advisorsLost: Array.isArray(result?.advisors_lost) ? result.advisors_lost as string[] : undefined,
          // S1 phase 8 — the route already produced these; nothing new is generated for them.
          followups: (Array.isArray(result?.followups) ? result.followups : []).slice(0, 3),
          // S3 phase 1 — carried straight from the route. Never synthesised client-side: the
          // client cannot know what was queried, so a client-built anchor set would be a guess.
          provenance: (result?.provenance as ProvenanceInput | null | undefined) ?? undefined,
          // PARITY-FEAT-1 P1 — additive; an older server sends none and the answer has no thumbs.
          ...(typeof result?.message_ts === 'string' ? { messageTs: result.message_ts } : {}),
        }
      }
      return updated
    })
    if (result?.conversation_id) {
      // A draft typed before the thread existed belongs to the thread it produced.
      adoptDraft(result.conversation_id)
      setConversationId(result.conversation_id)
      // M11 phase 1 — the first answer is what creates the thread, so this is the moment the URL
      // becomes able to point at it. It also strips the `?q=` that may have started this
      // conversation, so reloading never re-asks the question.
      syncThreadUrl(result.conversation_id)
    }

    // Migrated: API-RESILIENCE-1/1B. Backup provider = amber, total outage = red. Only what the
    // route actually said — never inferred from a slow or empty answer.
    const r = result as {
      total_outage?: boolean; degraded_provider?: boolean | string; note?: string; provider?: string
    } | null
    if (r?.total_outage) {
      setDegraded({ outage: true, note: 'All AI providers are briefly offline. Your business data and POS are safe and working.' })
    } else if (r?.degraded_provider) {
      // S1 phase 7 — say WHICH provider answered. "Backup intelligence" alone tells the owner
      // nothing they can act on or report.
      const who = typeof r.degraded_provider === 'string' ? r.degraded_provider : (r.provider ?? null)
      setDegraded({
        outage: false,
        note: r.note ?? 'Aria is running on backup intelligence — answers use your latest saved data.',
        provider: who,
      })
    } else {
      setDegraded(null)
    }
  }, [attachedFiles, conversationId, isBusy, send, talkStyle, depth, privateMode, goalId, memoryOff, webMode, mentions])

  /**
   * PARITY-2A P2 — APPROVE / REJECT / EDIT A STAGED ACTION. The requests are classic's
   * (lib/aria/action-approval.ts); the server keeps every gate. Approve is an ordinary turn through
   * the same stream, so its result — done, refused, expired — arrives as Aria's own next answer.
   */
  const setProposal = useCallback((i: number, state: ApprovalState, note: string | null = null) => {
    setTurns(prev => prev.map((t, k) => (k === i && t.proposal ? { ...t, proposalState: state, proposalNote: note } : t)))
  }, [])
  const approveProposal = useCallback((i: number) => {
    if (isBusy) return
    if (!conversationId) {
      setProposal(i, 'error', 'This is not attached to a conversation yet, so it cannot be approved. Nothing has run.')
      return
    }
    // GAPS-1 (B3) — a drafted email or text: the tap itself sends, carrying this card's fingerprint.
    const planned = turns[i]?.proposal?.planned
    if (planned?.type === 'send_message') {
      setProposal(i, 'working')
      const send = sendMessageRequest(conversationId, planned)
      void fetch(send.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(send.body) })
        .then(async r => {
          const j = await r.json().catch(() => ({})) as { status?: string; response?: string; error?: string }
          if (r.ok && j.status === 'sent') setProposal(i, 'approved', j.response ?? 'Sent.')
          else setProposal(i, 'error', j.error ?? 'It was not sent. Try again.')
        })
        .catch(() => setProposal(i, 'error', 'I lost the connection, so I can’t tell whether it went. Check with them before sending again.'))
      return
    }
    setProposal(i, 'approved')
    const req = actionDecisionRequest('approve', conversationId, planned)
    void ask(String(req.body.message), undefined, undefined, 'Yes, go ahead.')
  }, [ask, conversationId, isBusy, setProposal, turns])
  const rejectProposal = useCallback(async (i: number) => {
    if (!conversationId) { setProposal(i, 'rejected'); return }
    setProposal(i, 'working')
    const req = actionDecisionRequest('reject', conversationId)
    try {
      const res = await fetch(req.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req.body) })
      const j = await res.json().catch(() => ({})) as { status?: string; error?: string }
      if (!res.ok || j.status !== 'cancelled') throw new Error(j.error ?? String(res.status))
      setProposal(i, 'rejected')
    } catch {
      // Not cleared server-side, so it is still staged: say so, and keep the buttons.
      setProposal(i, 'error', 'Could not cancel just now. It has NOT run — tap Reject again, or it expires on its own in 30 minutes.')
    }
  }, [conversationId, setProposal])
  const editProposal = useCallback((i: number) => {
    const t = turns[i]
    if (!t?.proposal) return
    setInput('Change it: ')
    setProposal(i, 'pending', 'Say what to change — Aria will draft a new version for you to approve.')
  }, [setProposal, turns])
  const saveProposalAsPlan = useCallback((i: number) => {
    setProposal(i, 'approved')
    void ask('[ARIA_SAVE_PLAN]', undefined, undefined, 'Save it as a plan.')
  }, [ask, setProposal])

  /**
   * ASK-PARITY-1 P3 — ATTACH, PASTE, DROP. All three go through one function, so the type check, the
   * five-file cap and the "why didn't it attach" note behave the same whichever way a file arrives.
   * Attaching opens the conversation so the chips are visible above the composer.
   */
  const addFiles = useCallback((incoming: File[]) => {
    if (incoming.length === 0) return
    setAttachedFiles(prev => {
      const r = mergeAttachments(prev, incoming)
      setAttachNote(r.rejected.length > 0 ? 'Not attached: ' + r.rejected.join('; ') : null)
      return r.files
    })
    setRoom('ask')
    setWorking(true)
  }, [])

  /**
   * PARITY-FEAT-1 P3 — `?attach=<file id>` (the Files page's "Ask about it") attaches that library
   * file to a fresh question. Read once; the parameter is then dropped so a reload does not attach
   * it twice. A file that cannot be fetched says so in the attach note — nothing is faked.
   */
  // PARITY-FEAT-1 P4 — `?goal=<id>` (the Goals page's "New chat in this goal") starts a fresh chat in it.
  const goalParamRef = useRef(false)
  useEffect(() => {
    if (goalParamRef.current || typeof window === 'undefined') return
    const p = new URLSearchParams(window.location.search)
    const id = p.get('goal')
    if (!id) return
    goalParamRef.current = true
    p.delete('goal')
    const qs = p.toString()
    window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash)
    setGoalId(id)
    setPrivateMode(false)
  }, [])

  const attachParamRef = useRef(false)
  useEffect(() => {
    if (attachParamRef.current || typeof window === 'undefined') return
    const p = new URLSearchParams(window.location.search)
    const id = p.get('attach')
    if (!id) return
    attachParamRef.current = true
    p.delete('attach')
    const qs = p.toString()
    window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash)
    // PARITY-14+15 P1 — a share from the phone can carry several files: `attach=id1,id2` (≤5).
    // One id is exactly the old behaviour.
    const ids = id.split(',').map(s => s.trim()).filter(Boolean).slice(0, 5)
    Promise.all(ids.map(one => libraryFileAsFile(one)))
      .then(fs => addFiles(fs))
      .catch(e => { setAttachNote((e as Error).message); setRoom('ask'); setWorking(true) })
  }, [addFiles])

  // PARITY-14+15 P1 — `?draft=` (shared words from the phone's share sheet) fills the composer and is
  // NOT sent: the owner did not type it. Never stomps a thread URL or a `?q=`. Fires once.
  const draftParamRef = useRef(false)
  useEffect(() => {
    if (draftParamRef.current || typeof window === 'undefined') return
    draftParamRef.current = true
    const p = new URLSearchParams(window.location.search)
    const d = (p.get('draft') ?? '').trim()
    if (!d || readThreadId(window.location.search) || (p.get('q') ?? '').trim()) return
    p.delete('draft')
    const qs = p.toString()
    window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash)
    setInput(d.slice(0, 1000))
  }, [])

  const onPasteFiles = useCallback((e: React.ClipboardEvent) => {
    const files = Array.from(e.clipboardData?.files ?? [])
    if (files.length === 0) return   // plain text paste is untouched
    e.preventDefault()
    addFiles(files)
  }, [addFiles])

  /**
   * M11B PHASE 1 — DELEGATE A JOB.
   *
   * An EXPLICIT gesture, never an inference. Deciding on every turn whether a message is a question
   * or a delegation would silently change every answer the owner gets; a button changes only the
   * turns they press it on.
   *
   * Writes nothing on its own — the route persists the plan and returns its id, and NOTHING runs
   * until the owner approves it.
   */
  const delegate = useCallback(async (prompt: string) => {
    const msg = prompt.trim()
    if (!msg || isBusy || planning) return
    setPlanning(true)
    setRoom('ask')
    setWorking(true)
    setInput('')
    setWelcomeInput('')
    clearDraft(conversationId)
    setTurns(prev => [...prev, { role: 'user', text: msg }])
    try {
      const res = await fetch('/api/aria/works/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request: msg, business_id: ctx?.businessId, conversation_id: conversationId }),
      })
      const j = await res.json() as {
        plan?: PlanResult | null; plan_id?: string | null
        stored?: { plan?: { status?: string } } | null; error?: string
      }
      if (!res.ok || !j.plan) {
        // The route says what went wrong; it is never smoothed into a plan that is not there.
        setTurns(prev => [...prev, {
          role: 'aria', streaming: false,
          text: j.error ?? 'Aria could not plan that just now. Nothing was attempted.',
        }])
        return
      }
      const built: PlanResult = j.plan
      setTurns(prev => [...prev, {
        role: 'aria', text: '', streaming: false,
        // The status comes from the STORED row, so the card shows the database's state rather than
        // an assumption about what the write did.
        plan: { planId: j.plan_id ?? null, result: built, status: j.stored?.plan?.status ?? null },
      }])
    } catch {
      setTurns(prev => [...prev, { role: 'aria', streaming: false, text: 'Aria could not reach the planner. Nothing was attempted.' }])
    } finally {
      setPlanning(false)
    }
  }, [conversationId, ctx, isBusy, planning])

  /**
   * M11B PHASE 2 — APPROVE A PLAN.
   *
   * Approving does not execute; it records that the owner said yes. The card's state is refreshed
   * from what the SERVER says the plan is now, never from an assumption that the click worked —
   * a second tab may have approved it already, and the route answers that honestly rather than
   * erroring.
   */
  const followCard = useCallback((planId: string) => {
    const businessId = ctx?.businessId
    if (!businessId) return
    void followPlan(planId, businessId, now => setTurns(prev => prev.map(t => (
      t.plan?.planId === planId ? { ...t, plan: { ...t.plan, status: now.status, outcomes: now.outcomes, report: now.report } } : t
    ))), () => aliveRef.current)
  }, [ctx?.businessId])

  const approvePlan = useCallback(async (planId: string, turnIndex: number) => {
    if (approvingId) return
    setApprovingId(planId)
    const seenPlan = turns[turnIndex]?.plan
    try {
      const res = await fetch('/api/aria/works/plan/' + encodeURIComponent(planId) + '/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business_id: ctx?.businessId, ...(seenPlan?.result.ok ? { shown: planPrint(seenPlan.result.steps) } : {}) }),
      })
      const j = await res.json() as {
        changed?: boolean; approved?: boolean; already?: boolean; note?: string; error?: string
        stored?: { plan?: Partial<StoredPlanRow>; steps?: StoredStepRow[] } | null
      }
      // S5-2 — the steps are not the ones on this card. The card shows them as they are now, with what differs in words, and can be pressed again.
      if (j.changed && j.stored?.plan && j.stored.steps) {
        const now = rehydratePlan(j.stored.plan as StoredPlanRow, j.stored.steps)
        const steps = (r: PlanResult | undefined) => (r?.ok ? Object.fromEntries(r.steps.map(s => ['step ' + s.index, { title: s.title, detail: s.detail, ...s.payload }])) : {})
        const diff = changesBetween(steps(seenPlan?.result), steps(now.result))
        setTurns(prev => [...prev.map((t, i) => (i === turnIndex && t.plan ? { ...t, plan: { ...t.plan, result: now.result, status: now.status } } : t)), { role: 'aria' as const, streaming: false, text: [j.note, ...diff.map(c => `${c.what}: you saw ${c.was}, now ${c.now}`)].join('\n\n') }])
        return
      }
      if (!res.ok) {
        setTurns(prev => [...prev, { role: 'aria', streaming: false, text: j.error ?? 'That approval did not go through. Nothing has run.' }])
        return
      }
      const status = j.stored?.plan?.status ?? null
      setTurns(prev => prev.map((t, i) => (
        i === turnIndex && t.plan ? { ...t, plan: { ...t.plan, status } } : t
      )))
      // An already-approved plan is a true answer, not an error, and the owner is told plainly.
      if (j.already && j.note) {
        setTurns(prev => [...prev, { role: 'aria', streaming: false, text: j.note as string }])
        return
      }
      if (!j.approved) return

      // M11B PHASE 3 — the button says "approve and run the safe steps", so it runs them. A
      // separate request against a separate route: the approval is a fact worth recording on its
      // own, and runPlan claims the plan atomically, so this cannot start a second run.
      const runRes = await fetch('/api/aria/works/plan/' + encodeURIComponent(planId) + '/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business_id: ctx?.businessId }),
      })
      const r = await runRes.json() as {
        ran?: boolean; note?: string; outcomes?: Array<{ step_index: number; title: string; result: 'ran' | 'skipped' | 'failed'; note: string }>
        report?: string | null; report_error?: string | null; running?: boolean
        stored?: { plan?: { status?: string; report?: string | null } } | null
      }
      if (!runRes.ok) {
        setTurns(prev => [...prev, { role: 'aria', streaming: false, text: 'The plan was approved, but running it did not start. Nothing was changed.' }])
        return
      }
      // "Already running" / "not approved yet" come back ran:false with a true sentence.
      if (!r.ran && r.note) {
        setTurns(prev => [...prev, { role: 'aria', streaming: false, text: r.note as string }])
      }
      setTurns(prev => prev.map((t, i) => (
        i === turnIndex && t.plan
          ? {
            ...t,
            plan: {
              ...t.plan,
              status: r.stored?.plan?.status ?? t.plan.status,
              outcomes: r.outcomes,
              // From the STORED row first — that is the copy the report was written into.
              report: r.stored?.plan?.report ?? r.report ?? null,
              carriesOn: r.running === true,
            },
          }
          : t
      )))
      // M24 — the engine is still on it. The card follows along for as long as somebody is looking.
      if (r.running) followCard(planId)
      // The steps ran but the report could not be written. Both facts, not one instead of the other.
      if (r.report_error) {
        setTurns(prev => [...prev, { role: 'aria', streaming: false, text: 'The steps ran, but I could not write the report: ' + r.report_error }])
      }
    } catch {
      setTurns(prev => [...prev, { role: 'aria', streaming: false, text: 'Could not reach the approval. Nothing has run.' }])
    } finally {
      setApprovingId(null)
    }
  }, [approvingId, ctx, followCard, turns])

  /**
   * Regenerate — migrated from the old surface (page.tsx:830). Drops the last Aria turn and re-asks
   * the last question. Same behaviour, same route.
   */
  /**
   * S1 PHASE 2 — REGENERATE. The previous answer is NOT overwritten.
   *
   * MS17 shipped a version of this that did `turns.slice(0, lastUser)` — it threw the old answer
   * away, which is exactly what this phase forbids. Server-side the old answer is superseded and
   * kept; client-side the question is not repeated, and the new answer replaces the old one in the
   * rendered path only.
   */
  /**
   * PARITY-2A P3 — REGENERATE ANY ANSWER, AND KEEP BOTH (‹ 1/2 ›).
   *
   * The last answer re-runs through the server's `regenerate` branch; an earlier one through the
   * `edit` branch with the same question (everything after it is superseded server-side — never
   * deleted — exactly as an edit does). Client-side the old answer and whatever followed it are kept
   * on the new answer as `alts`, so the owner can flip back and read them.
   *
   * It REPLACES the last-turn-only `regenerate()` (S1 phase 2), whose behaviour it keeps exactly for
   * the last answer: same `regenerate` branch, same route. ⚠️ And it fixes that version's display bug: that one kept the question (`slice(0, lastUser + 1)`)
   * and then `ask()` appended it again, so every "Ask again" showed the question twice.
   */
  const regenerateAt = useCallback((i: number) => {
    if (isBusy) return
    const plan = planRegenerate(turns, i)
    if (!plan) return
    pendingAltsRef.current = plan.alts
    setEditing(null)
    // the question is re-added by ask(); the stored rows are superseded, not deleted
    setTurns(plan.keep)
    void ask(plan.question, plan.branch)
  }, [ask, isBusy, turns])

  /** PARITY-2A P3 — flip which version of answer `i` is on screen (null = the latest). */
  const showVersion = useCallback((i: number, v: number | null) => {
    setTurns(prev => prev.map((t, k) => (k === i ? { ...t, showAlt: v } : t)))
  }, [])

  /**
   * What is ON SCREEN: the turns, except that an answer showing an older version shows that
   * version's own answer and the turns that followed it — read-only — instead of what follows now.
   */
  const displayTurns = useMemo(() => visibleTurns(turns), [turns])
  const viewingOlder = displayTurns.some(d => d.readOnly)

  /**
   * S1 PHASE 3 — EDIT AND RE-RUN. Everything after the edited question is superseded server-side,
   * never deleted. No branch-navigation UI: a café owner will never use one.
   */
  const submitEdit = useCallback((liveIndex: number, newText: string) => {
    const text = newText.trim()
    if (!text || isBusy) return
    setEditing(null)
    setTurns(prev => prev.slice(0, liveIndex))
    void ask(text, { editLiveIndex: liveIndex })
  }, [ask, isBusy])

  /** Copy an answer — the old surface's MessageActions (page.tsx:96). */
  /**
   * S1 PHASE 4 — copy the RAW MARKDOWN, never the rendered DOM text.
   *
   * `body` is the model's own output, so a table stays a table and a code block keeps its fence.
   * Reading innerText here would flatten all of it and the owner would paste mush into an email.
   */
  const copyAnswer = useCallback(async (i: number, body: string) => {
    try {
      await navigator.clipboard.writeText(toClipboardMarkdown(body))
      setCopied(i)
      // cleared on the next copy or the next turn; no timer, which the presence rail forbids
    } catch { setCopied(null) }
  }, [])

  /**
   * File upload — migrated from the old surface's `uploadFile` (page.tsx:842). Same route, same
   * FormData shape, same document summary. The behaviour moved; it was not rewritten.
   */
  const uploadFile = useCallback(async (file: File, kind: PhotoProposalKind = 'delivery', message = '') => {
    if (uploading) return
    setUploading(true)
    setRoom('ask')
    setWorking(true)
    setTurns(prev => [...prev,
      { role: 'user', text: (message ? message + '\n\n' : '') + '📎 ' + file.name },
      { role: 'aria', text: '', streaming: true },
    ])
    try {
      const fd = new FormData()
      fd.append('file', file)
      // PARITY-3 P1 (E4) — a docket/invoice PHOTO now goes to the photo-proposal route: the same
      // reader (readDocument) and the same summary below, PLUS a propose-only stock receipt card.
      // Anything else keeps the original reader route unchanged.
      const asProposal = file.type.startsWith('image/')
      if (asProposal) {
        fd.append('kind', kind)
        if (message) fd.append('message', message)
        if (conversationId) fd.append('conversation_id', conversationId)
      }
      const res = asProposal
        ? await fetch('/api/aria/ask/photo-proposal', { method: 'POST', body: fd })
        : await fetch('/api/aria/ask/upload', { method: 'POST', body: fd })
      const data = await res.json() as {
        document?: { type: string; supplier?: string; date?: string; line_items: unknown[]; suggested_action: string } | null
        response?: string
        conversation_id?: string | null
        action?: unknown
        error?: string
      }
      if (data.error) throw new Error(data.error)
      const doc = data.document ?? null
      const n = doc ? (Array.isArray(doc.line_items) ? doc.line_items.length : 0) : 0
      const summary = doc
        ? 'Document read: ' + doc.type + (doc.supplier ? ' from ' + doc.supplier : '')
          + (doc.date ? ' (' + doc.date + ')' : '') + '. Found ' + n + ' line item'
          + (n === 1 ? '' : 's') + '. ' + doc.suggested_action
        : ''
      const text = [summary, data.response ?? ''].filter(Boolean).join('\n\n')
      const proposal = proposalFrom(data.action)
      setTurns(prev => {
        const u = proposal
          ? prev.map(t => (t.proposal && t.proposalState === 'pending' ? { ...t, proposalState: 'replaced' as const } : t))
          : [...prev]
        const last = u[u.length - 1]
        if (last?.role === 'aria') u[u.length - 1] = { ...last, text, streaming: false, ...(proposal ? { proposal, proposalState: 'pending' as const, proposalNote: null } : {}) }
        return u
      })
      if (data.conversation_id) { setConversationId(data.conversation_id); syncThreadUrl(data.conversation_id) }
    } catch (e) {
      setTurns(prev => {
        const u = [...prev]
        const last = u[u.length - 1]
        if (last?.role === 'aria') u[u.length - 1] = { ...last, text: 'Upload failed: ' + (e as Error).message, streaming: false }
        return u
      })
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }, [uploading, conversationId])
  uploadFileRef.current = uploadFile

  /** Restore a past conversation — migrated from `loadConversation` (page.tsx:610). */
  const openThread = useCallback((id: string, messages: Array<{ role: string; content: string; ts?: unknown; provenance?: ProvenanceInput; downloads?: unknown; blocks?: unknown; followups?: unknown; earlier_versions?: unknown }>, incognito = false, threadGoalId: string | null = null, threadMemoryOff = false) => {
    setConversationId(id)
    setMemoryOff(threadMemoryOff)
    // PARITY-FEAT-1 P4 — the reopened thread's own goal (null when it has none).
    setGoalId(threadGoalId)
    // PARITY-FEAT-1 P2 — the history list never contains a private chat, so a listed thread is not
    // one; a private chat reopened from its own link says so.
    setPrivateMode(incognito)
    // M11 phase 1 — the address bar now carries the open thread, so a refresh comes back here.
    syncThreadUrl(id)
    setRoom('ask')
    setWorking(true)
    setTurns(messages.map(m => ({
      role: (m.role === 'user' ? 'user' : 'aria') as 'user' | 'aria',
      // ASK-PARITY-1 P1 — the stored text carries `[DELIVERABLE:<id>]` and storage links; the SAME
      // cleanup the classic page applies (lib/aria/turn-outputs.ts) runs here, and what it removes
      // is rendered instead of discarded: the files as downloads, the sentinel as its deliverable.
      text: m.role === 'user' ? String(m.content ?? '') : cleanStoredAssistantContent(String(m.content ?? '')),
      downloads: recoverStoredDownloads(m.role, String(m.content ?? ''), m.downloads),
      deliverableIds: m.role === 'user' ? [] : extractDeliverableIds(m.content),
      streaming: false,
      // S3 PHASE 1 — THIS is what makes provenance survive a reload. Dropping it here would undo
      // the persistence: the tier would exist in the database and vanish on the way to the screen,
      // which is indistinguishable from never having stored it.
      provenance: m.provenance,
      // PARITY-2A P1 — the charts and follow-up chips are now stored with the answer, so a reopened
      // thread shows them. Absent on answers stored before that (forward-only), which render as before.
      ...(m.role !== 'user' ? storedTurnExtras(m) : {}),
      // PARITY-2A P3 — a regenerated answer reopens with its ‹ 1/2 › switcher.
      ...(m.role !== 'user' && altsFromStored(m.earlier_versions) ? { alts: altsFromStored(m.earlier_versions), showAlt: null } : {}),
      // PARITY-FEAT-1 P1 — the stored stamp the thumbs are keyed on.
      ...(m.role !== 'user' && typeof m.ts === 'string' ? { messageTs: m.ts } : {}),
    })))
  }, [])

  /**
   * ASK-PARITY-1 P1 — A REOPENED THREAD GETS ITS DELIVERABLES BACK.
   *
   * The stored message only holds `[DELIVERABLE:<id>]`; the HTML lives on the aria_task_outputs row.
   * Each id is fetched once (the ref guards a re-render loop), scoped server-side to this business,
   * and patched onto the turn that referenced it. A failed read leaves the turn's text as it is —
   * never a fabricated card.
   */
  const fetchedDeliverablesRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    for (const t of turns) {
      if (t.deliverable || !t.deliverableIds || t.deliverableIds.length === 0) continue
      const id = t.deliverableIds[0]!
      if (fetchedDeliverablesRef.current.has(id)) continue
      fetchedDeliverablesRef.current.add(id)
      void fetch('/api/aria/deliverables?id=' + encodeURIComponent(id))
        .then(r => (r.ok ? r.json() : null))
        .then((j: { deliverable?: unknown } | null) => {
          const d = normaliseDeliverable(j?.deliverable)
          if (!d) return
          setTurns(prev => prev.map(x => (x.deliverableIds?.[0] === id && !x.deliverable ? { ...x, deliverable: d } : x)))
        })
        .catch(() => { /* the turn keeps its text; nothing is invented in place of the report */ })
    }
  }, [turns])

  /**
   * S5 PHASE 4 — `?q=` AUTO-SEND. THE ONE CAPABILITY THE SWAP COULD NOT SHIP WITHOUT.
   *
   * The old surface reads `?q=` and sends it on load (page.tsx:578). About eight places in the
   * product link here with a question already attached — all three of the daily briefing's "full
   * detailed briefing" actions, AriaSays, MorningCommandCentre's prompt list, ProWidgets, the
   * spotlight tour's Ask-Aria step and the POS coming-soon page.
   *
   * Without this, every one of those links would land on a BLANK COMPOSER and the owner's question
   * would vanish with no error — the quietest possible regression, and the exact class this sprint
   * series exists to stop shipping.
   *
   * Reads window.location.search rather than useSearchParams() deliberately: the hook requires a
   * Suspense boundary around this component, and adding one to satisfy a URL read would be a
   * structural change to the surface for no behavioural gain. The old page reads it the same way.
   *
   * Fires ONCE. The ref guard matters because `ask` is recreated whenever conversationId changes,
   * and re-running would re-send the owner's question a second time.
   */
  const autoSentRef = useRef(false)
  useEffect(() => {
    if (autoSentRef.current) return
    if (typeof window === 'undefined') return
    // M11 PHASE 1 — a thread URL asks nothing. `?c=` means "put me back where I was"; auto-sending
    // on top of that would append a question the owner never typed to a conversation they were only
    // returning to. `threadSearch` strips `q` when it writes `c`, so the two should never co-occur;
    // this is the second lock, for a hand-assembled or bookmarked URL carrying both.
    if (readThreadId(window.location.search)) return
    const q = new URLSearchParams(window.location.search).get('q')
    if (!q || !q.trim()) return
    autoSentRef.current = true
    void ask(q)
  }, [ask])

  /**
   * FIX-SWEEP-A PHASE 2 — `?topic=` (every AriaSays "Ask more"). Fills the composer with a starting
   * question about that page; it is NOT sent — the owner did not type it (see lib/aria/ask-topic).
   * Declared after the draft-restore effect so it runs after it, and it never stomps a real draft,
   * a thread URL, or a `?q=` that is already being asked. Fires once.
   */
  const topicAppliedRef = useRef(false)
  useEffect(() => {
    if (topicAppliedRef.current) return
    if (typeof window === 'undefined') return
    topicAppliedRef.current = true
    const params = new URLSearchParams(window.location.search)
    if (readThreadId(window.location.search) || (params.get('q') ?? '').trim()) return
    const prompt = topicPrompt(params.get('topic'))
    if (!prompt || readDraft(null).trim()) return
    setInput(prompt)
  }, [])

  /**
   * PARITY-10 (L4) — `?about=<type>:<id>&label=<name>` (AskAboutLink on a record page): the record becomes an
   * @-mention chip and the box gets "Tell me about @<name> " — NOT sent; the owner finishes the question.
   * The id is only a pointer: the server re-reads it by id AND business id when the question is sent.
   */
  const aboutAppliedRef = useRef(false)
  useEffect(() => {
    if (aboutAppliedRef.current || typeof window === 'undefined') return
    aboutAppliedRef.current = true
    const about = readAbout(window.location.search)
    if (!about || readThreadId(window.location.search) || (new URLSearchParams(window.location.search).get('q') ?? '').trim()) return
    if (about.pick) setMentions([about.pick])
    setInput(about.text)
  }, [])

  /**
   * M11 PHASE 1 — A REFRESH MUST NOT LOSE THE CONVERSATION.
   *
   * Before this, the open thread lived only in `useState`, so F5 returned the owner to the welcome
   * screen with their work still in the database and no sign of it on screen. Nothing new is stored
   * to fix that: the thread's identity rides in the URL, and this effect hands it to the SAME route
   * and the SAME `openThread` the Threads panel uses, so a URL restore and a click restore cannot
   * produce different screens.
   *
   * WORKING IS ENTERED IMMEDIATELY, before the fetch resolves. Waiting would show the welcome
   * screen for as long as the round trip takes and then snap away — a flash of the exact wrong
   * state. If the thread turns out to be gone (deleted, another business's, a mangled link) the
   * screen falls back to welcome and the stale id is dropped from the URL.
   *
   * Fires ONCE, guarded by a ref for the same reason the `?q=` effect is: `openThread` is stable
   * but a re-run would re-fetch and stamp over whatever the owner had since typed.
   */
  /**
   * M11B PHASE 5 — HISTORY.
   *
   * Reopen the jobs that belong to a conversation. `rehydratePlan` rebuilds a renderable plan from
   * the stored rows PURELY, so a job reopened from history renders through exactly the same
   * `PlanCard` and the same `markFor` as one just created — two renderers for "a plan" is how a
   * history view and a live view start disagreeing about what a step is.
   *
   * No parallel store: the link is `aria_plans.conversation_id` and the `?c=` thread URL.
   */
  const loadPlansFor = useCallback(async (conversationId: string) => {
    if (!ctx?.businessId) return
    try {
      const res = await fetch('/api/aria/works/plans?business_id=' + encodeURIComponent(ctx.businessId)
        + '&conversation_id=' + encodeURIComponent(conversationId))
      if (!res.ok) return
      const j = await res.json() as { plans?: Array<{ plan: StoredPlanRow; steps: StoredStepRow[] }> }
      const rows = j.plans ?? []
      if (rows.length === 0) return
      // Oldest first, so they read in the order they happened.
      const revived = [...rows].reverse().map(r => rehydratePlan(r.plan, r.steps))
      setTurns(prev => [...prev, ...revived.map(p => ({
        role: 'aria' as const, text: '', streaming: false,
        plan: { planId: p.planId, result: p.result, status: p.status, outcomes: p.outcomes, report: p.report },
      }))])
      for (const p of revived) if (p.status === 'running') followCard(p.planId)
    } catch {
      // History is additive: a conversation that cannot load its jobs still shows its messages.
    }
  }, [ctx, followCard])

  const restoredRef = useRef(false)
  const [plansFor, setPlansFor] = useState<string | null>(null)
  const aliveRef = useRef(true)
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false } }, [])
  useEffect(() => {
    if (restoredRef.current) return
    if (typeof window === 'undefined') return
    // Only a link that was in the address bar when the page opened. The id of a chat started HERE is put there too, and
    // was then "reopened" over itself once the shop's details loaded: the chat jumped back to the welcome screen.
    restoredRef.current = true
    const id = readThreadId(window.location.search)
    if (!id) return
    setRoom('ask')
    setWorking(true)
    void (async () => {
      const restored = await restoreThread(id, (u) => fetch(u))
      if (!aliveRef.current) return
      if (!restored) {
        // The link no longer resolves for this owner. Say nothing alarming — a stale thread link is
        // an ordinary thing to click — but do not leave the id in the URL pretending otherwise.
        setWorking(false)
        syncThreadUrl(null)
        return
      }
      // Where they had scrolled to, if this tab remembers. Read BEFORE openThread so the scroll
      // effect that fires on the new turns finds it already waiting.
      pendingScrollRef.current = recallScroll(restored.id)
      openThread(restored.id, restored.messages, restored.isIncognito === true, restored.goalId ?? null, restored.memoryOff === true)
      // M11B PHASE 5 — the jobs delegated in this conversation come back with it. Appended after
      // the messages, so a reload lands the owner on the same thread WITH its plans, their step
      // outcomes and their reports intact.
      setPlansFor(restored.id)
    })()
  }, [openThread])
  // The jobs need the shop's id, which can arrive before or after the chat itself.
  useEffect(() => { if (!plansFor || !ctx?.businessId) return; setPlansFor(null); void loadPlansFor(plansFor) }, [plansFor, ctx?.businessId, loadPlansFor])

  const home = useCallback(() => setWorking(false), [])

  /**
   * PARITY-FEAT-1 P2 — the Private switch. Flipping it always starts a fresh chat: a thread is
   * private from its first word or not at all, so an existing conversation is never converted.
   */
  const togglePrivate = useCallback(() => {
    setPrivateMode(p => !p)
    setPrivateNote(null)
    setGoalId(null)   // P4 — a private chat never sits in a goal
    setMemoryOff(false)
    setTurns([])
    setConversationId(null)
    syncThreadUrl(null)
    setRoom('ask')
  }, [])

  const newChat = useCallback(() => {
    setTurns([])
    setMemoryOff(false)
    setConversationId(null)
    // M11 phase 1 — leaving a thread must clear it from the URL too, or the next refresh would
    // reopen the conversation the owner just stepped out of.
    syncThreadUrl(null)
    setRoom('ask')
    setWorking(false)
  }, [])

  // The last SETTLED Aria reply — the avatar's only text input. Never `text` (the live stream),
  // because that would change on every token.
  const settledReply = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i--) {
      const t = turns[i]
      if (t && t.role === 'aria' && !t.streaming && t.text) return t.text
    }
    return ''
  }, [turns])

  // ASK-PARITY-1 P5 — restore the device's choice after mount (localStorage is not readable on the server).
  useEffect(() => { setMuted(readAvatarMuted()) }, [])
  useEffect(() => { if (muted) setSilenced(settledReply) }, [muted, settledReply])
  const toggleMute = useCallback(() => {
    setMuted(prev => {
      const next = !prev
      writeAvatarMuted(next)
      // Muting stops a sentence already being spoken, not just the next one. Lazy, so the voice
      // bridge stays out of this surface's first bundle.
      if (next) void import('@/lib/aria/headTTSBridge').then(m => m.stopAriaSpeech()).catch(() => { /* nothing playing */ })
      return next
    })
  }, [])
  // VOICE-1 P3 — while hands-busy mode is on it owns speech, so the avatar is handed '' and a reply
  // is never spoken twice. Off (the default, and always without a voice provider) → unchanged.
  const [handsBusy, setHandsBusy] = useState(false)
  const settledTurn = useMemo<SettledTurn | null>(() => {
    for (let i = turns.length - 1; i >= 0; i--) {
      const t = turns[i]
      if (t.role !== 'aria') continue
      if (t.streaming || !t.text) return null
      return { index: i, text: t.text, proposal: t.proposal, proposalState: t.proposalState }
    }
    return null
  }, [turns])
  const avatarText = handsBusy ? '' : avatarSpeechText(settledReply, muted, silenced)

  /**
   * ASK-PARITY-1 P6 — EXPORT THE THREAD that is on screen (the rendered path; superseded answers
   * are not in it). Plans are not exported yet — they are cards, not text — and are counted in the
   * note rather than silently dropped.
   */
  /**
   * PARITY-FEAT-1 P4 (H7) — "forget this". Removes every memory Aria took from this chat (the same
   * soft Forget the memory page uses). Asks first; the answer says how many were forgotten — 0 is
   * said as "nothing to forget", never as success that did nothing.
   */
  const forgetThisChat = useCallback(async () => {
    setExportOpen(false)
    if (!conversationId) return
    if (!confirm('Forget everything Aria learned from this chat? The chat itself stays.')) return
    try {
      const r = await fetch('/api/aria/memory/forget', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversation_id: conversationId }) })
      const j = await r.json().catch(() => ({})) as { forgotten?: number; error?: string }
      if (!r.ok) throw new Error(j.error ?? 'Aria could not forget this chat’s memories.')
      const n = Number(j.forgotten) || 0
      setExportNote(n === 0 ? 'Aria hadn’t kept anything from this chat — nothing to forget.' : 'Forgotten: ' + n + ' thing' + (n === 1 ? '' : 's') + ' Aria learned here.')
    } catch (e) { setExportNote((e as Error).message) }
  }, [conversationId])

  const exportThread = useCallback((kind: 'md' | 'html' | 'docx' | 'print') => {
    setExportOpen(false)
    const first = turns.find(t => t.role === 'user')?.text
    const title = first ? fallbackTitle(first) : 'Ask Aria conversation'
    const input: ThreadExportInput = {
      title,
      businessName: ctx?.businessName ?? null,
      exportedAt: new Date(),
      turns: turns.filter(t => !t.streaming && !t.plan).map(t => ({
        role: t.role, text: t.text, downloads: t.downloads,
        deliverableTitle: t.deliverable?.title ?? null, incomplete: t.incomplete,
      })),
    }
    const plans = turns.filter(t => t.plan).length
    const planNote = plans > 0 ? ' ' + plans + (plans === 1 ? ' plan isn’t' : ' plans aren’t') + ' included yet.' : ''
    if (kind === 'md') { saveTextFile(exportFilename(title, 'md'), 'text/markdown;charset=utf-8', threadToMarkdown(input)); setExportNote('Saved as Markdown.' + planNote); return }
    // GAPS-1 (A17) — a real Word file; the library is loaded only when it is asked for.
    if (kind === 'docx') {
      void import('@/lib/aria/thread-export-docx').then(async m => {
        const { doc, Packer } = await m.threadToDocx(input)
        saveBlobFile(exportFilename(title, 'docx'), await Packer.toBlob(doc))
        setExportNote('Saved as a Word file.' + planNote)
      }).catch(() => setExportNote('The Word file could not be made. Try the document or Markdown option.'))
      return
    }
    const html = threadToHtml(input)
    if (kind === 'html') { saveTextFile(exportFilename(title, 'html'), 'text/html;charset=utf-8', html); setExportNote('Saved as a document.' + planNote); return }
    setExportNote(printHtmlDocument(html)
      ? 'Opened for printing — choose “Save as PDF” to keep a PDF.' + planNote
      : 'Your browser blocked the print window. Allow pop-ups for this site, or save it as a document instead.')
  }, [ctx?.businessName, turns])

  // ── what the status pill says. Real state, never a timer. ───────────────────────────────────
  const doing = isBusy
    ? (stage === 'streaming' ? 'Writing' : (stageLabel ?? 'Reading your till'))
    // S6 PHASE 5 — was 'Watching your till', which sat directly above "Takings today A$0.00".
    // Aria does not watch anything continuously: it reads the business on load and when asked.
    // 'Connected' is the true version of that and claims no surveillance it isn't doing. The till's
    // actual state belongs in the tagline below, where it can be stated as a fact.
    // FIX-HONESTY-1 — 'Connected' was shown to a business with nothing connected (setup stage).
    : (ctxLoading ? 'Looking at your day' : welcomeCopy(ctx?.stage, null).pill)

  // ── the headline: what Aria actually noticed ────────────────────────────────────────────────
  const noticed = ctx?.noticed ?? []
  const headline = useMemo(() => {
    // "Evening, Chahat." — the contract greets by name. A missing name drops the clause entirely
    // rather than substituting "there": a wrong or generic name reads worse than none.
    const name = ctx?.ownerName?.trim()
    // BRAIN-QUALITY-3 P4 — the venue's greeting from the server (computed in the business's zone).
    // The browser clock is only the fallback for an older payload: it said "Morning." at 18:45 in
    // Sydney because the browser ran UTC.
    const lead = (ctx?.greeting ? GREETING_WORD[ctx.greeting] : greeting(new Date())) + (name ? ', ' + name + '.' : '.')
    if (ctxUnreadable) return { lead: 'I can’t see your business right now.', em: '' }
    if (ctxLoading) return { lead, em: 'Having a look…' }
    // FIX-HONESTY-1 — in the setup stage the only "notice" is the next setup step; "One thing stood
    // out" presented it as a finding about trade that has not happened yet.
    const setupEm = welcomeCopy(ctx?.stage, null).headlineEm
    if (setupEm) return { lead, em: setupEm }
    if (noticed.length === 0) {
      // GAPS-1 (K11) — "Nothing needs you" sat beside a badge that said otherwise.
      const w = ctx?.approvalsTotal ?? 0
      return { lead, em: w === 0 ? 'Nothing needs you.' : w === 1 ? 'One decision is waiting.' : w + ' decisions are waiting.' }
    }
    // S3 PHASE 5 — the TRUE total, not the length of the capped render list. `noticed` holds at
    // most 6 decisions because that is the panel's page size; counting it told the owner "8 things
    // stood out" while the tab beside it said 55. Falls back to the list length only if the route
    // is an older deploy that does not send noticedTotal.
    const n = ctx?.noticedTotal ?? noticed.length
    // S6 PHASE 4 — SAY WHY THE TWO NUMBERS DIFFER, because both are right.
    //
    // The headline counts everything Aria noticed; the "Awaiting you" tab counts DECISIONS
    // waiting. On this business that is 54 and 52 — 52 pending decisions plus a zero-till notice
    // and a low-stock notice. Verified against the database, not assumed. S3 already removed the
    // real defect here (the headline was counting a capped list); what was left was two true
    // numbers sitting side by side with nothing explaining the gap, which reads as a bug.
    //
    // The clause only appears when they actually differ — an owner with 0 extra notices should
    // not be shown "52 things stood out — 52 need a decision."
    const decisions = ctx?.approvalsTotal ?? ctx?.awaitingTotal ?? 0
    const head = n === 1 ? 'One thing stood out.' : n + ' things stood out.'
    // GAPS-1 (K11) — decisions now come from both queues, so they can outnumber what stood out: say them apart.
    const em = decisions > n ? head + ' ' + decisions + ' decisions are waiting.' : decisions > 0 && decisions !== n
      ? head.replace(/\.$/, '') + ' — ' + decisions + ' need a decision.'
      : head
    return { lead, em }
  }, [ctx?.ownerName, ctx?.greeting, ctx?.noticedTotal, ctx?.awaitingTotal, ctx?.approvalsTotal, ctx?.stage, ctxLoading, ctxUnreadable, noticed.length])

  const revenue = ctx?.today.find(f => f.label === 'Revenue today')
  /**
   * The TRUE number of pending decisions, counted server-side — not the length of the capped list.
   * Using the list length showed "6" while 55 were pending.
   */
  const awaitingCount = ctx?.awaitingTotal ?? 0
  // GAPS-1 (K11) — the badge counts both queues, the same total the room lists; the old count if that read failed.
  const waitingBadge = ctx?.approvalsTotal ?? awaitingCount

  // ASK-LOOK-1/2 — dark mode, this device's choice. Read again when the app comes back to the front.
  const [appearance, setAppearance] = useState<AskAppearance>('light')
  useEffect(() => {
    const sync = () => { const v = readAskAppearance(); setAppearance(v); applyAskAppearance(v) }
    const seen = () => { if (document.visibilityState === 'visible') sync() }
    sync()
    window.addEventListener('pageshow', sync)
    window.addEventListener('storage', sync)
    document.addEventListener('visibilitychange', seen)
    return () => {
      window.removeEventListener('pageshow', sync)
      window.removeEventListener('storage', sync)
      document.removeEventListener('visibilitychange', seen)
    }
  }, [])
  const toggleAppearance = useCallback(() => {
    const next: AskAppearance = appearance === 'dark' ? 'light' : 'dark'
    setAppearance(next)
    writeAskAppearance(next)
    applyAskAppearance(next)
  }, [appearance])

  const enterRoom = useCallback((id: Room) => {
    setRoom(id)
    if (id !== 'ask') setWorking(true)
  }, [])

  return (
    // THE SURFACE OWNS EVERYTHING. `work` lives here, not on <body>, and isolation:isolate in the
    // lifted sheet stops decoration escaping into the dashboard shell around it.
    <div
      className={(working ? 'ax-surface work' : 'ax-surface') + (dragging ? ' ax-dragging' : '')}
      // ASK-PARITY-1 P3 — drop files anywhere on the surface. Only file drags are claimed; a text
      // drag into the composer behaves as it always did.
      onDragOver={e => { if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) { e.preventDefault(); if (!dragging) setDragging(true) } }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDragging(false) }}
      onDrop={e => {
        if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return
        e.preventDefault()
        setDragging(false)
        addFiles(Array.from(e.dataTransfer.files ?? []))
      }}
    >
      {/* ── decoration — position:absolute in the contract, so it cannot leave this box ── */}
      <div className="deco">
        <div className="streaks"><i /><i /></div>
        <div className="moire" />
        <div className="hill" />
        <div className="blob one"><span /></div>
        <div className="blob two"><span /></div>
        <div className="blob three"><span /></div>
      </div>

      {/* No brand mark: the dashboard sidebar already carries one, and two collided on screen.
          The pill below is ARIA'S OWN ROOMS, not app navigation — the sidebar still owns that.
          Every tab switches a real room. "Routines" is gone; see RUN-MS17.md. */}
      <nav className="nav" ref={roomPill}>
        {ROOMS.map(r => (
          <a
            key={r.id}
            className={room === r.id ? 'on' : undefined}
            aria-current={room === r.id ? 'page' : undefined}
            role="button"
            tabIndex={0}
            onClick={() => enterRoom(r.id)}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); enterRoom(r.id) }
            }}
          >
            {r.label}
            {r.id === 'awaiting' && waitingBadge > 0 && <span className="badge">{waitingBadge}</span>}
          </a>
        ))}
      </nav>
      <div className="ax-topright">
        <button
          className="ax-look"
          onClick={toggleAppearance}
          aria-pressed={appearance === 'dark'}
          aria-label={appearance === 'dark' ? 'Switch Ask to light mode' : 'Switch Ask to dark mode'}
          title={appearance === 'dark' ? 'Light mode' : 'Dark mode'}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {appearance === 'dark'
              ? <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></>
              : <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />}
          </svg>
        </button>
        <button className="newbtn" onClick={newChat} data-shortcut="new-chat" aria-label="New chat">
          <span className="nc-t">New chat</span>
          <svg className="nc-i" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" /><path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4Z" />
          </svg>
        </button>
      </div>

      {/* Migrated: the provider-degraded / outage notice. Red for a total outage, amber for
          backup intelligence. Shown only when the route said so. */}
      {degraded && (
        <div className={degraded.outage ? 'ax-degraded out' : 'ax-degraded'} role="status">
          {degraded.note}
          {degraded.provider && (
            <span className="ax-degraded-who"> Answered by {degraded.provider}.</span>
          )}
        </div>
      )}

      <div className="stage">
        <div className="hero">
          {/* #ax-avatar is the mount point the contract names, and the REAL Aria mounts into it:
              the VRM at public/models/Aria.glb via AriaTalkingHead. The contract's drawn
              .hair/.head/.fringe/.eye/.smile/.torso/.lapel children are deliberately absent in
              every state — that face is a mockup placeholder, not Aria.

              `settledReply` is deliberately NOT the streaming buffer. Feeding the avatar in-flight
              text would change its props on every token and re-render a WebGL canvas per token. */}
          <div className="orbit">
            <div className="corona" />
            <div className="figure" id="ax-avatar">
              <AriaAvatarMount replyText={avatarText} speaking={isBusy} />
            </div>
          </div>

          <div className="headline">
            {headline.lead} <em>{headline.em}</em>
          </div>
          <div className="tagline">
            {/* S6 PHASE 5 — "I've been watching your stock, your money and your people ALL DAY" is
                the strongest unsupported claim on the surface: Aria reads the business on load, not
                continuously. Note what was NOT wrong — the domains are real (95 products, 1,802
                completed sales, 4 active staff, 51 customers), so this is not corrected into "I
                have no data", which would be its own untruth. Only the continuity claim goes.
                When the till is empty today, that fact leads, because it is the thing the owner
                can act on. */}
            {/* FIX-HONESTY-1 — the setup stage no longer claims a connection; see ax-welcome-copy.ts. */}
            {welcomeCopy(ctx?.stage, revenue ? formatAxFigure(revenue) : null).tagline}
          </div>

          <div className="live">
            <span className="wave"><i /><i /><i /><i /></span>
            <span>{doing}</span>
          </div>

          {/* ── WELCOME-ONLY: what Aria noticed, ranked. Always in the DOM; CSS collapses it. ── */}
          <div className="noticed">
            {/* OTHER-AI-45 P6 — Aria speaks first, on the venue's shift clock (one item, one tap). */}
            <ShiftOpener onAsk={p => void ask(p)} disabled={isBusy} />
            {ctxLoading && <div className="quiet">Having a look at your day…</div>}

            {!ctxLoading && ctxUnreadable && (
              <div className="quiet">
                Your data couldn’t be read, so I’m not going to guess at what’s happening.
                That’s a problem at our end, not a quiet day.
              </div>
            )}

            {!ctxLoading && !ctxUnreadable && noticed.length === 0 && (
              <div className="quiet">
                I’ve been through today’s takings, what’s waiting on a decision, and what’s running
                low. There’s nothing I’d put in front of you. Ask me anything.
              </div>
            )}

            {/* S8 PHASE 3 — `n.id` was already on the next line as the React key and went no
                further, while the council got `Tell me about "<title>"` and asked the owner where
                they had seen it. A 'computed' notice has no row to look up, so it passes no
                reference rather than a fabricated one. */}
            {!ctxLoading && !ctxUnreadable && noticed.slice(0, 3).map((n, i) => (
              <button
                className="nt"
                key={n.id}
                onClick={() => void ask(n.prompt, undefined,
                  n.source === 'aria_action' ? { id: n.id, source: 'aria_action' } : undefined)}
              >
                <span className={DOT_CLASS[i] ?? 'p'} />
                <span>
                  <span className="h">{n.title}</span>
                  <span className="s">{n.subtitle}</span>
                </span>
                <span className="arrow">→</span>
              </button>
            ))}

            {/* Migrated from the old surface: real suggestions from /api/aria/ask/suggestions. */}
            <ChatSuggestions onSelect={ask} disabled={isBusy} />
          </div>

          {/* ── the autonomy control (appended styles; the real agent_settings.mode) ── */}
          <div className="rope">
            <div className="l">HOW MUCH ROPE</div>
            <div className="track" role="group" aria-label="How much autonomy Aria has">
              {MODES.map(m => (
                <button
                  key={m.id}
                  className={autonomy?.mode === m.id ? 'on' : undefined}
                  aria-pressed={autonomy?.mode === m.id}
                  disabled={savingMode || !autonomy}
                  onClick={() => chooseMode(m.id)}
                >{m.label}</button>
              ))}
            </div>
            {!autonomy && <div className="ex">Reading your current setting…</div>}
            {autonomy?.mode && autonomy.explanations?.[autonomy.mode] && (
              <div className="ex">{autonomy.explanations[autonomy.mode]}</div>
            )}
            {autonomyNote && <div className="ex warn">{autonomyNote}</div>}
          </div>

          <div className="bigask">
            <input
              placeholder="Ask Aria anything, or tell her to do it…"
              aria-label="Ask Aria anything, or tell her to do it"
              data-shortcut="composer"
              value={welcomeInput}
              onChange={e => setWelcomeInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void ask(welcomeInput) } }}
              onPaste={onPasteFiles}
            />
            {/* Real voice, migrated from the old surface's VoiceInput. */}
            <VoiceInput onTranscript={t => setWelcomeInput(t)} disabled={isBusy} />

            {/* M12 PHASE 6 — DELEGATE, ON THE SCREEN THE OWNER ACTUALLY STARTS FROM.
                M11B built plan → approve → execute → report and put the Delegate control in the
                WORKING composer only — the one you see after you have already sent a message. The
                welcome screen, which is where a fresh conversation begins and where the placeholder
                literally says "or tell her to do it", had no way to reach it. aria_plans has 0 rows.
                This is the /ax shape again: four sprints of work behind a door nobody opens.
                Same callback, same route, same guarantees — nothing runs until the owner approves. */}
            <button
              className="cb"
              aria-label="Delegate this as a job"
              title="Describe an outcome and Aria will plan it. Nothing runs until you approve."
              disabled={planning || isBusy || !welcomeInput.trim()}
              onClick={() => void delegate(welcomeInput)}
              style={{ opacity: (planning || isBusy || !welcomeInput.trim()) ? 0.4 : 1 }}
            >{planning ? '⏳' : '🗂'}</button>

            {isBusy ? (
              <button className="send stop" onClick={cancel} aria-label="Stop generating"><LineIcon name="stop" size={18} /></button>
            ) : (
              <button className="send" ref={magnetic} onClick={() => void ask(welcomeInput)} aria-label="Send"><LineIcon name="send" size={20} /></button>
            )}
          </div>

          {/* the collapsed column repeats the control compactly */}
          <div className="ropemini">
            <div className="track">
              {MODES.map(m => (
                <button
                  key={m.id}
                  className={autonomy?.mode === m.id ? 'on' : undefined}
                  disabled={savingMode || !autonomy}
                  onClick={() => chooseMode(m.id)}
                >{m.label}</button>
              ))}
            </div>
          </div>
        </div>

        {/* ── WORKING: the conversation card. Always in the DOM; CSS fades it in. ── */}
        <div className="talk">
          <div className="th">
            <div className="av">A</div>
            <div>
              <b>{
                room === 'awaiting' ? 'Awaiting you'
                  : room === 'made' ? 'Made for you'
                    : (() => {
                  // S3 PHASE 6 — was `.slice(0, 42)`, a raw cut with no ellipsis and no quote
                  // balancing, which rendered `Tell me about "Revenue below weekly target` with
                  // the closing quote lopped off. fallbackTitle applies the SAME rule the thread
                  // list uses — strip the stock opener, strip wrapping quotes, truncate on a word
                  // boundary, close any quote the cut left hanging — so the header and the list
                  // name a thread identically instead of two truncations disagreeing.
                  const first = turns.find(t => t.role === 'user')?.text
                  return first ? fallbackTitle(first) : 'Ask Aria'
                })()
              }</b>
              {/* S6 PHASE 5 — "Always on" is the same continuity claim in miniature. The honest
                  half of this line was always the second half. */}
              <span>Connected records only</span>
            </div>
            <div className="r">
              {/* The share button is GONE. There is no thread-share route — only
                  /api/aria/task-outputs/[id]/share, which shares an OUTPUT, not a conversation.
                  A button that cannot share is worse than no button. */}
              {/* PARITY-9 P1 (O1) — the share button is BACK, now that a real thread-share exists
                  (aria_shares + /share/v/[token]): view-only, expiring, revocable, never a private chat. */}
              {conversationId && !privateMode && <SharePanel kind="conversation" id={conversationId} compact label="Share" />}
              {/* PARITY-9 P3 (C15) — Aria-made starter recipes: one tap fills the box; the owner sends. */}
              <RecipesSheet onPick={p => setInput(p)} />
              {/* ASK-PARITY-1 P5 — read-aloud on/off, remembered on this device. */}
              <button
                aria-label={muted ? 'Turn read-aloud on' : 'Mute read-aloud'}
                aria-pressed={muted}
                title={muted ? 'Aria won’t read answers aloud on this device' : 'Aria reads answers aloud — click to mute'}
                onClick={toggleMute}
              ><LineIcon name={muted ? 'muted' : 'sound'} /></button>
              {/* VOICE-1 P2 — voice · speed · dictation language. Renders nothing until a speech
                  provider is connected (Settings → Connect voice). */}
              <VoiceSettings />
              {/* VOICE-1 P3 — hands-busy: talk, hear the answer, approve by a clear spoken yes. */}
              <HandsBusyVoice
                muted={muted}
                isBusy={isBusy}
                settled={settledTurn}
                // PARITY-13 P4 — a spoken request is cleaned of filler so "make a poster…" reaches the
                // artifact maker as the typed request would; the bubble shows what was actually said.
                onAsk={t => { const req = spokenToRequest(t) || t; void ask(req, undefined, undefined, req === t ? undefined : t) }}
                onApprove={approveProposal}
                onReject={i => void rejectProposal(i)}
                onActiveChange={setHandsBusy}
                // PARITY-13 P3 — money confirmed by voice is only ARMED: the card says so; the tap sends it.
                onArmMoney={i => setTurns(prev => prev.map((t, k) => (k === i && t.proposal && t.proposalState === 'pending' ? { ...t, proposalNote: 'Confirmed by voice — tap Approve to finish. Nothing has run.' } : t)))}
              />
              {/* ASK-PARITY-1 P6 — export this conversation. Real files, built from what is on screen. */}
              <button
                aria-label="Export this conversation"
                aria-expanded={exportOpen}
                title="Export this conversation"
                disabled={!turns.some(t => t.role === 'aria' && !t.streaming)}
                onClick={() => setExportOpen(v => !v)}
              ><LineIcon name="save" /></button>
              <button aria-label="Your threads" title="Your chats" onClick={() => setThreadsOpen(v => !v)}><LineIcon name="chats" /></button>
              {exportOpen && (
                <AskSheet title="Save this conversation" onClose={() => setExportOpen(false)}>
                <div className="ax-export" role="menu" ref={originPop}>
                  <button role="menuitem" onClick={() => exportThread('docx')}>Word (.docx)</button>
                  <button role="menuitem" onClick={() => exportThread('md')}>Markdown (.md)</button>
                  <button role="menuitem" onClick={() => exportThread('html')}>Document (.html)</button>
                  <button role="menuitem" onClick={() => exportThread('print')}>Print or save as PDF</button>
                  {/* PARITY-FEAT-1 P4 (H7) — forget what Aria learned from this chat. Asks first. */}
                  {conversationId && !privateMode && (
                    <button role="menuitem" onClick={() => void forgetThisChat()}>Forget what Aria learned here</button>
                  )}
                </div>
                </AskSheet>
              )}
            </div>
          </div>

          {exportNote && (
            <div className="ax-export-note" role="status">
              {exportNote}
              <button aria-label="Dismiss" onClick={() => setExportNote(null)}>✕</button>
            </div>
          )}

          {room === 'awaiting' && (
            // ONE .ax-room. The audit log goes INSIDE the room as a child rather than beside it in
            // a second wrapper — nesting two `.ax-room`s gave two competing scroll containers and
            // collapsed the content to a sliver.
            <AwaitingRoom ctx={ctx} loading={ctxLoading} unreadable={ctxUnreadable}
              onPrompt={(p, ref) => void ask(p, undefined, ref)}>
              {/* Migrated: what Aria has already done, and the rollback path. Real component,
                  real route (/api/aria/ask/audit, /rollback) over aria_action_log. */}
              <AuditLogCard />
            </AwaitingRoom>
          )}
          {room === 'made' && <MadeForYouRoom openId={madeId} onPrompt={(p, ref) => void ask(p, undefined, ref)} />}

          {room === 'ask' && (
            <div
              className="flow"
              ref={flowRef}
              role="log"
              aria-live="polite"
              aria-relevant="additions"
              aria-busy={isBusy}
              aria-label="Conversation with Aria"
              /**
               * M11 phase 1 — remember where in the thread the owner is reading, so a refresh
               * returns them to it rather than to the bottom. Per thread, this tab only, and never
               * while a reply is streaming: the view is being pulled to the newest token then, and
               * recording that would remember the machine's position instead of the owner's.
               */
              onScroll={e => { if (!isBusy) rememberScroll(conversationId, (e.target as HTMLDivElement).scrollTop) }}
            >
              {displayTurns.map(({ t, i, readOnly }, di) => {
                // PARITY-2A P3 — a read-only row (an older version's branch) gets its own key and id.
                const ci = readOnly ? -1 - di : i
                const live = t.streaming ? text : t.text
                if (t.role === 'user') {
                  const isEditing = editing?.index === i
                  return (
                    <div className="m me" key={readOnly ? 'ro' + di : i}>
                      <div className="a" style={{ background: 'var(--tan)', color: '#4a3719' }}>You</div>
                      <div>
                        <div className="who">You</div>
                        {isEditing ? (
                          <div className="ax-edit">
                            <textarea
                              value={editing!.text}
                              autoFocus
                              onChange={e => setEditing({ index: i, text: e.target.value })}
                              onKeyDown={e => {
                                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitEdit(i, editing!.text) }
                                if (e.key === 'Escape') setEditing(null)
                              }}
                            />
                            <div className="ax-msgacts">
                              <button className="go" onClick={() => submitEdit(i, editing!.text)}>Ask again</button>
                              <button className="gh" onClick={() => setEditing(null)}>Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="bub">{t.text}</div>
                            <div className="ax-msgacts">
                              {!readOnly && <button className="gh" onClick={() => setEditing({ index: i, text: t.text })}>Edit</button>}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )
                }
                // M11B PHASE 1 — a plan turn. Rendered in the flow like any other turn, so it
                // scrolls, restores and sits in the conversation it belongs to.
                if (t.plan) {
                  return (
                    <div key={readOnly ? 'ro' + di : i}>
                      <div className="skill"><i>✦</i> <b>A plan</b> · nothing has run</div>
                      <div className="m">
                        <div className="a aria">A</div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="who">Aria</div>
                          {/* M11B phase 2 — the approve button is live. PlanCard renders it only
                              for a plan that has a row AND is still 'proposed', so an approved or
                              abandoned plan shows its state rather than a button that would no-op. */}
                          <PlanCard
                            result={t.plan.result}
                            planId={t.plan.planId}
                            status={t.plan.status}
                            outcomes={t.plan.outcomes}
                            report={t.plan.report}
                            carriesOn={t.plan.carriesOn}
                            approving={approvingId !== null && approvingId === t.plan.planId}
                            onApprove={id => void approvePlan(id, i)}
                          />
                        </div>
                      </div>
                    </div>
                  )
                }
                // ASK-LOOK-1 — a turn that failed before a single word has nothing to show: the error card below
                // says what happened, without an empty bubble above it.
                if (error && !readOnly && i === turns.length - 1 && !t.streaming && !live && !t.blocks?.length) return null
                const waiting = !!t.streaming && !live
                return (
                  <div key={readOnly ? 'ro' + di : i}>
                    {t.skill && (
                      <div className="skill"><i>✦</i> <b>{t.skill}</b> · checked your records</div>
                    )}
                    {t.usedCouncil && (
                      <div className="skill"><i>✦</i> <b>The council</b> · several advisors weighed in</div>
                    )}
                    <div className={t.disagrees ? 'm disagree' : 'm'}>
                      <div className={waiting ? 'a aria ax-orbiting' : 'a aria'}>A</div>
                      <div style={{ minWidth: 0 }}>
                        <div className="who">Aria</div>
                        <div className={waiting ? 'bub is-waiting' : t.streaming ? 'bub is-writing' : 'bub'}>
                          {/* S1 PHASE 8 — real markdown. Provenance is wrapped INSIDE the rendered
                              elements (table cells included), so a number in a table keeps its
                              truth tier and click-to-source exactly as one in a paragraph does. */}
                          {/* MICRO-10 05 — the first words fade in where the waiting line was, no jump.
                              ASK-LOOK-1 — the waiting line is words with light moving through them. */}
                          <SkeletonHandoff loading={waiting} skeleton={<ThinkingLine label={stage === 'thinking' ? stageLabel : null} />}>
                          <AnswerMarkdown
                            text={live}
                            streaming={t.streaming}
                            provenance={t.provenance}
                            idPrefix={String(ci)}
                            openSrc={openSrc}
                            onToggleSrc={setOpenSrc}
                          />
                          </SkeletonHandoff>
                        </div>
                        {/* Migrated: charts, tables and KPI blocks render through the existing
                            BlockRenderer rather than a second implementation.
                            ASK-SETUP-FIX — a lead/text block that only repeats the answer above is
                            not drawn: it printed the whole answer a second time, unformatted. */}
                        {dropBlocksEchoingAnswer(t.blocks, live).map((b, k) => (
                          <div key={'blk' + k} style={{ marginTop: 12 }}>
                            <BlockRenderer block={b} onChoice={ask} theme="light" />
                          </div>
                        ))}
                        {/* ASK-PARITY-1 P1 — the deliverable this turn built, through the SAME
                            toolbar the classic page uses (view, PDF, email, Save to Files,
                            schedule), and the files it produced: reports download, posters show. */}
                        {/* BRAIN-8 — an artifact gets its card (live status, versions, Change this, all
                            formats) ABOVE the same toolbar, which keeps email/schedule/Save/PDF. */}
                        {!t.streaming && t.deliverable?.artifact && (
                          <ArtifactCard id={t.deliverable.id} initialTitle={t.deliverable.title} />
                        )}
                        {/* PARITY-RESEARCH P3 — a research task's real steps, Cancel, and its report when done. */}
                        {t.researchTaskId && (
                          <ResearchJobCard taskId={t.researchTaskId} onDocument={d => setTurns(prev => prev.map(x => (x.researchTaskId === t.researchTaskId ? { ...x, deliverable: d } : x)))} />
                        )}
                        {!t.streaming && t.deliverable && (
                          <DeliverableToolbar deliverable={t.deliverable} summaryText={t.text || undefined} tone="light" hidePreview={!!t.deliverable.artifact} />
                        )}
                        {!t.streaming && t.downloads && t.downloads.length > 0 && (
                          <TurnDownloads downloads={t.downloads} tone="light" />
                        )}
                        {/* S1 PHASE 8 — up to three suggested next questions. These come from the
                            route's existing payload; nothing is invented client-side, and they are
                            absent when the route had none. */}
                        {!t.streaming && (t.followups ?? []).length > 0 && (
                          <div className="ax-followups">
                            {(t.followups ?? []).slice(0, 3).map(f => (
                              <button key={f} className="ax-followup" onClick={() => void ask(f)}>{f}</button>
                            ))}
                          </div>
                        )}
                        {!t.streaming && !readOnly && t.proposal && (
                          <ActionApprovalCard
                            proposal={t.proposal}
                            state={t.proposalState ?? 'pending'}
                            note={t.proposalNote}
                            onApprove={() => approveProposal(i)}
                            onReject={() => void rejectProposal(i)}
                            onEdit={() => editProposal(i)}
                            onSavePlan={() => saveProposalAsPlan(i)}
                          />
                        )}
                        {t.incomplete && (
                          <div className="ax-incomplete">
                            Stopped — this answer is unfinished.
                          </div>
                        )}
                        {/* S8 PHASE 2 — a narrower answer says so. No percentage and no quality
                            score: the owner cannot act on either, and GROUNDING-TEETH forbids a
                            number that is not measured. It says what happened and nothing more. */}
                        {!t.streaming && t.advisorsLost && t.advisorsLost.length > 0 && (
                          <div className="ax-incomplete">
                            {advisorShortfallNote(t.advisorsLost.length)}
                          </div>
                        )}
                        {!t.streaming && t.text && <HowWorked work={t.work} />}
                        {/* Migrated from the old surface's MessageActions: copy, and re-ask. */}
                        {!t.streaming && t.text && (
                          <div className="ax-msgacts">
                            <button className="gh" onClick={() => void copyAnswer(ci, t.text)}>
                              {copied === ci ? 'Copied' : 'Copy'}
                            </button>
                            {/* PARITY-2A P3 — any answer that directly answers a question can be asked
                                again, not just the last; older versions stay one tap away. */}
                            {!readOnly && i > 0 && turns[i - 1]?.role === 'user' && (
                              <button className="gh" onClick={() => regenerateAt(i)} disabled={isBusy}>
                                Ask again
                              </button>
                            )}
                            {/* PARITY-FEAT-1 P1 — thumbs, on a stored answer in a stored thread only. */}
                            {!readOnly && conversationId && t.messageTs && (
                              <AnswerFeedback
                                key={conversationId + t.messageTs}
                                conversationId={conversationId}
                                messageTs={t.messageTs}
                                initial={ratings[String(Date.parse(t.messageTs))] ?? null}
                                onSaved={r => { setRatings(prev => ({ ...prev, [String(Date.parse(t.messageTs!))]: r })); if (r.rating === 'down') setDownTick(n => n + 1) }}
                                // FEEDBACK-LEARN-1 P4 — the LATEST answer only: a regenerate replaces exactly the
                                // answer the 👎 is on, so the server's previous-answer read carries the fact.
                                onRetry={i === turns.length - 1 && i > 0 && turns[i - 1]?.role === 'user' ? () => regenerateAt(i) : undefined}
                                retryDisabled={isBusy}
                              />
                            )}
                            {i >= 0 && versionPosition(t) && (() => {
                              const { pos, n } = versionPosition(t)!
                              const go = (p: number) => showVersion(i, p === n ? null : p - 1)
                              return (
                                <span className="ax-versions" role="group" aria-label="Answer versions">
                                  <button className="gh" aria-label="Previous version" disabled={pos <= 1 || isBusy} onClick={() => go(pos - 1)}>‹</button>
                                  <span aria-live="polite">{pos}/{n}</span>
                                  <button className="gh" aria-label="Next version" disabled={pos >= n || isBusy} onClick={() => go(pos + 1)}>›</button>
                                </span>
                              )
                            })()}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}

              {/* PARITY-2A P3 — say plainly what an older version is, and how to get back. */}
              {viewingOlder && (
                <div className="ax-incomplete ax-older" role="status">
                  You’re reading an earlier answer. New questions continue from the latest one.{' '}
                  <button className="gh" onClick={() => setTurns(prev => prev.map(x => (x.showAlt != null ? { ...x, showAlt: null } : x)))}>Back to latest</button>
                </div>
              )}

              {/* S1 PHASE 7 — A FAILURE THAT ENDS SOMEWHERE. Retry appears only when retrying can
                  actually help: offering it on an exhausted credit balance or a bad key would cost
                  the owner a second wait to reach the same wall. */}
              {error && (
                <div className="ax-error">
                  <div className="ax-error-msg">{error.message}</div>
                  {error.retryable ? (
                    <button className="go" onClick={() => void retry()} disabled={isBusy}>
                      Try again
                    </button>
                  ) : (
                    <div className="ax-error-note">Retrying won’t change this one.</div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="write">
            {/* FEEDBACK-LEARN-1 P2 — one house-rule suggestion from repeated 👎s, never in a private chat.
                Re-read after a 👎 and after each answer (the proposal is written just after the rating). */}
            {!privateMode && <RuleSuggestions compact max={1} refreshKey={turns.length + ':' + downTick} />}
            {/* PARITY-FEAT-1 P2 — say plainly what a private chat is, every time it is on. */}
            {(privateMode || privateNote) && (
              <div className="ax-private" role="status">
                {privateMode && <span><b>🔒 Private chat.</b> Not in your history or search, never remembered, and deleted after 30 days.</span>}
                {privateNote && <span className="ax-private-err">{privateNote}</span>}
              </div>
            )}
            {/* PARITY-12 P5 — what Aria is doing in the background right now: stop it or change it. */}
            <JobStrip businessId={ctx?.businessId} refreshKey={turns.length} />
            {/* ASK-PARITY-1 P3 — what rides on the next question, removable one by one. */}
            {(attachedFiles.length > 0 || attachNote) && (
              <div className="ax-attach">
                {attachedFiles.map((f, i) => (
                  <span className="ax-chip" key={f.name + i}>
                    <span aria-hidden>{attachmentIcon(f)}</span>
                    <span className="n">{f.name}</span>
                    <button aria-label={'Remove ' + f.name} onClick={() => setAttachedFiles(prev => prev.filter((_, k) => k !== i))}>✕</button>
                  </span>
                ))}
                {attachNote && <span className="ax-attach-note" role="status">{attachNote}</span>}
              </div>
            )}
            <div className="box" style={{ position: 'relative' }}>
              {/* PARITY-10 P3 — `/` lists skills, `@` finds a product, staff member, supplier or customer. */}
              <ComposerAssist value={input} onChange={v => { setInput(v); writeDraft(conversationId, v) }} mentions={mentions} onMentionsChange={setMentions} />
              <textarea
                rows={1}
                placeholder="Ask Aria anything… ( / for skills, @ for a record )"
                aria-label="Message Aria"
                data-shortcut="composer"
                value={input}
                onChange={e => { setInput(e.target.value); writeDraft(conversationId, e.target.value) }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(input) }
                }}
                onPaste={onPasteFiles}
              />
              {/* ASK-DECLUTTER-1 — the Tools sheet. Same controls, same handlers, one place. */}
              {toolsOpen && (
                <div className="ax-tools-sheet" role="dialog" aria-label="Tools">
                <div className="ax-tools-g">This answer</div>
                {/* PARITY-2A P5 — one switch, no model names. Think opens the council and the thinking path
                    that already exist; it takes longer and costs more, so it is never the default. */}
                <span className="ax-seg" role="group" aria-label="How hard Aria thinks" ref={depthPill}>
                  <button className={depth === 'quick' ? 'on' : ''} aria-pressed={depth === 'quick'}
                    title="Quick — Aria’s usual answer" onClick={() => chooseDepth('quick')}>Quick</button>
                  <button className={depth === 'think' ? 'on' : ''} aria-pressed={depth === 'think'}
                    title="Think it through — Aria weighs it from several angles before answering. Slower."
                    onClick={() => chooseDepth('think')}>Think it through</button>
                </span>

                {/* PARITY-RESEARCH P2 — "Search the web": Aria searches before answering and cites every
                    web fact as a source chip. Off by default; Aria still searches on its own for
                    questions about prices elsewhere, competitors, rules, weather and news. */}
                <span className="ax-seg" role="group" aria-label="Web search">
                  <button className={webMode ? 'on' : ''} aria-pressed={webMode}
                    title={webMode ? 'Search the web is on — Aria searches before answering and links every source' : 'Search the web — Aria searches before answering and links every source'}
                    onClick={toggleWebMode}>Search the web</button>
                  {/* PARITY-RESEARCH P3 — a deeper, multi-step look: several searches, pages read, a
                      cited report saved to Made for you. Runs in the background; can be cancelled. */}
                  <button disabled={!input.trim() || researchStarting}
                    title="Research — Aria searches several ways, reads the best pages and writes a cited report (takes a few minutes; you can cancel)"
                    onClick={() => void startResearch(input)}>{researchStarting ? 'Starting…' : 'Research'}</button>
                </span>

                {/* PARITY-2A P4 — "How Aria talks to me". Saved on this device; Normal changes nothing. */}
                <span className="ax-seg" role="group" aria-label="How Aria talks to you">
                  {TALK_STYLES.map(s => (
                    <button
                      key={s.id}
                      className={talkStyle === s.id ? 'on' : ''}
                      aria-pressed={talkStyle === s.id}
                      title={s.id === 'short' ? 'Short answers — the headline and the one number' : s.id === 'detailed' ? 'Detailed answers — the working and the figures behind it' : 'Aria’s usual length'}
                      onClick={() => chooseTalkStyle(s.id)}
                    >{s.label}</button>
                  ))}
                </span>

                <div className="ax-tools-g">This chat</div>
                {/* PARITY-FEAT-1 P2 — Private chat. Starts a fresh chat either way. */}
                <button
                  className={'mode ax-private-btn' + (privateMode ? ' on' : '')}
                  aria-pressed={privateMode}
                  disabled={isBusy}
                  title={privateMode ? 'Leave private chat — start an ordinary one' : 'Private chat — not saved to history, not remembered, deleted after 30 days'}
                  onClick={togglePrivate}
                >{privateMode ? '🔒 Private on' : '🔒 Private'}</button>

                {/* PARITY-FEAT-1 P4 — the chat's goal (not for private chats). */}
                {!privateMode && (
                  <GoalChip conversationId={conversationId} goalId={goalId} onChange={setGoalId} disabled={isBusy} />
                )}
                {/* FEAT-186 — this chat's memory switch and the owner's tags (a private chat has neither). */}
                {!privateMode && <ChatMarksControls conversationId={conversationId} memoryOff={memoryOff} onMemoryOff={setMemoryOff} disabled={isBusy} />}

                <div className="ax-tools-g">Get something done</div>
                {/* Was a <span> dressed as a dropdown that did nothing. It now opens the skill
                    picker — the real one from the old surface, backed by /api/aria/skills. */}
                <button className="mode" onClick={() => { setSkillsOpen(v => !v); setToolsOpen(false) }}>💬 Skills ⌄</button>

                {/* M11B PHASE 1 — DELEGATE. An explicit gesture: this is how the owner says "do
                    this" rather than "tell me about this". Nothing is inferred from the wording of
                    a message, because that guess would change every turn rather than this one. */}
                <button
                  className="mode"
                  disabled={planning || isBusy || !input.trim()}
                  title="Describe an outcome and Aria will plan it. Nothing runs until you approve."
                  onClick={() => void delegate(input)}
                  style={{ opacity: (planning || isBusy || !input.trim()) ? 0.4 : 1 }}
                >{planning ? '⏳ Planning…' : '🗂 Delegate'}</button>

                {/* PARITY-FEAT-1 P3 — attach a file you've attached before, from your library. */}
                <button
                  className="cb"
                  aria-label="Attach from your files"
                  title="Attach a file from your library"
                  disabled={isBusy}
                  onClick={() => { setSkillsOpen(false); setToolsOpen(false); setLibraryOpen(o => !o) }}
                >📁 Your files</button>

                <button
                  className="cb"
                  aria-label="Read a receipt or invoice"
                  title="Read a receipt or invoice photo"
                  disabled={uploading}
                  onClick={() => { setToolsOpen(false); fileInputRef.current?.click() }}
                >🧾 Read a receipt</button>

                {/* GAPS-1 — places that had no way in from Ask: the owner app, approvals, memory. */}
                <div className="ax-tools-g">Go to</div>
                <a className="mode ax-tools-link" href="/dashboard/approvals">✅ Approvals</a>
                <a className="mode ax-tools-link" href="/owner">📱 Aria on your phone</a>
                <a className="mode ax-tools-link" href="/dashboard/aria/memory">🧠 What Aria remembers</a>
                {/* FEAT-186 — two pages that only the old Ask page, or nothing, linked to. */}
                <a className="mode ax-tools-link" href="/dashboard/ask-aria/intelligence">👀 What Aria watches</a>
                <a className="mode ax-tools-link" href="/dashboard/aria/make">🧰 Boards, live numbers, tools</a>
                </div>
              )}
              <div className="brow">
                {/* ASK-DECLUTTER-1 — one ＋ opens every tool; what is switched on shows as a small badge. */}
                <button className={'mode ax-tools-btn' + (toolsOpen ? ' on' : '')} aria-expanded={toolsOpen}
                  aria-label="Tools" title="Skills, thinking, web search, answer length, private chat, goals, delegate, files and receipts"
                  onClick={() => { setToolsOpen(v => !v); setSkillsOpen(false) }}><LineIcon name="plus" size={20} /></button>
                {(depth === 'think' || webMode || talkStyle !== 'normal' || privateMode || memoryOff) && (
                  <span className="ax-tools-on" aria-live="polite">
                    {depth === 'think' && <button onClick={() => chooseDepth('quick')} title="Turn off">Think ✕</button>}
                    {webMode && <button onClick={toggleWebMode} title="Turn off">Web ✕</button>}
                    {talkStyle !== 'normal' && <button onClick={() => chooseTalkStyle('normal' as typeof talkStyle)} title="Back to normal length">{talkStyle === 'short' ? 'Short' : 'Detailed'} ✕</button>}
                    {privateMode && <span className="pv">🔒 Private</span>}
                    {memoryOff && !privateMode && <span className="pv">🧠 Memory off</span>}
                  </span>
                )}
                <span style={{ flex: 1 }} />
                {/* ASK-PARITY-1 P3 — the CHAT attachment: images, PDFs, spreadsheets, text, up to five,
                    sent with the next question to /api/aria/ask as multipart — the classic page's path. */}
                <CatchInput primary label="Ask Aria attachment" onSuggest={setInput}
                  ref={chatFileInputRef}
                  multiple
                  hidden
                  accept={ATTACH_ACCEPT}
                  onChange={e => { addFiles(Array.from(e.target.files ?? [])); e.target.value = '' }}
                />
                <button
                  className="cb"
                  aria-label="Attach files"
                  title="Attach images, PDFs, spreadsheets or text files — or paste or drop them here"
                  disabled={isBusy}
                  onClick={() => chatFileInputRef.current?.click()}
                ><LineIcon name="attach" size={20} /></button>

                {/* The receipt/invoice reader the 📎 used to be — kept (RULE 0), now named for what
                    it does: same route (/api/aria/ask/upload), same FormData shape, same summary. */}
                <CatchInput label="Receipt or invoice photo" busy={uploading}
                  ref={fileInputRef}
                  hidden
                  accept="image/jpeg,image/png,image/webp"
                  onChange={e => { const f = e.target.files?.[0]; if (f) void uploadFile(f) }}
                />
                <VoiceInput onTranscript={t => setInput(t)} disabled={isBusy} />
                {/* S1 PHASE 1 — STOP GENERATING. While a turn is in flight the send button becomes
                    Stop, because a streaming answer you cannot interrupt is worse than no streaming:
                    the owner watches a wrong answer arrive and can do nothing. */}
                {isBusy ? (
                  <button className="send2 stop" onClick={cancel} aria-label="Stop generating"><LineIcon name="stop" size={18} /></button>
                ) : (
                  <button className={input.trim() || attachedFiles.length > 0 ? 'send2 ready' : 'send2'} ref={magnetic} onClick={() => void ask(input)} aria-label="Send"><LineIcon name="send" size={20} /></button>
                )}
              </div>
            </div>
            <div className="oath">Connected records only — she won’t invent missing data</div>
          </div>

          {libraryOpen && (
            <div className="ax-skills">
              <div className="ax-skills-h">
                Your files
                <button className="cb" onClick={() => setLibraryOpen(false)} aria-label="Close">✕</button>
              </div>
              <FileLibraryPicker onPick={f => { addFiles([f]); setLibraryOpen(false) }} />
            </div>
          )}

          {skillsOpen && (
            <div className="ax-skills">
              <div className="ax-skills-h">
                Your skills
                <button className="cb" onClick={() => setSkillsOpen(false)} aria-label="Close">✕</button>
              </div>
              <SkillPicker onRun={slash => { setInput('/' + slash + ' '); setSkillsOpen(false) }} />
            </div>
          )}
        </div>
      </div>

      <ThreadsPanel
        open={threadsOpen}
        onClose={() => setThreadsOpen(false)}
        // M11B phase 5 — clicking a thread brings its jobs back too, the same way a reload does.
        // Composed here rather than in a wrapper callback: `loadPlansFor` is declared after
        // `openThread`, and a hook that referenced it earlier would be used before it exists.
        onOpenThread={(id, messages, gid, memOff) => { openThread(id, messages, false, gid ?? null, memOff === true); void loadPlansFor(id) }}
        activeId={conversationId}
      />

      <button className="back" onClick={home}>← Back to welcome</button>
    </div>
  )
}
