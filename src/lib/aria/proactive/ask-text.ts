import { supabaseAdmin } from '@/lib/supabase-admin'
import { runTurn, type ParsedTurn } from '@/lib/aria/ask/pipeline/run-turn'
import { STRATEGIES } from '@/lib/aria/ask/strategies'
import { admitBeforeParse, admitBadRequest, admitSpend } from '@/lib/aria/ask/pipeline/admission'
import { runInTurnScope } from '@/lib/aria/privacy/turn-scope'

/**
 * PARITY-12 P4 — ASK ARIA, TEXT-ONLY LANE, for a message that arrived by SMS / email / WhatsApp from the
 * VERIFIED owner (inbound.ts decides that first; nothing reaches here otherwise).
 *
 * It is the SAME turn the app runs — runTurn() with the real registry, the owner's per-user rate limit, the
 * spend gates (cost guard, per-minute, daily ceiling) and every guard (allergen, grounding, propose-only) —
 * with the answer flattened to plain text. Blocks, charts and buttons are dropped: a text message cannot
 * carry them, so the reply says "open Aria" when the answer had more than words.
 *
 * Proposed changes are NEVER confirmed from here by a bare "yes": inbound.ts intercepts confirmations, and
 * an Ask proposal made by text is answered with "open Aria to approve it". Decisions use the one-time code.
 */
export interface TextAnswer { text: string; conversationId: string | null; hadExtras: boolean; proposedAction: boolean; status: number }

export function toPlainText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function askAriaText(args: { businessId: string; userId: string; message: string; conversationId: string | null }): Promise<TextAnswer> {
  const body = JSON.stringify({ message: args.message, conversation_id: args.conversationId })
  const req = new Request('https://internal.ariaos.site/api/aria/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
  const parse = async (): Promise<ParsedTurn> => ({
    message: args.message.trim().slice(0, 2_000),
    conversationId: args.conversationId,
    attachments: [],
    clientMessages: [],
    noticeRef: null,
    branchIntent: { mode: 'append' },
    talkStyle: 'short',
  })
  const res = await runInTurnScope(() => runTurn(
    { req, bid: args.businessId, userId: args.userId, supabase: supabaseAdmin },
    {
      registry: STRATEGIES,
      beforeParse: admitBeforeParse,
      parse,
      afterParse: p => admitBadRequest(p.message, 0),
      spendGates: admitSpend,
    },
  ))
  const json = await res.json().catch(() => ({})) as Record<string, unknown>
  const raw = typeof json.response === 'string' ? json.response : typeof json.error === 'string' ? json.error : ''
  const blocks = Array.isArray(json.blocks) ? json.blocks : []
  const action = json.action ?? json.pending_action ?? null
  return {
    text: toPlainText(raw) || 'Sorry — I could not answer that by text. Open Aria to ask again.',
    conversationId: typeof json.conversation_id === 'string' ? json.conversation_id : args.conversationId,
    hadExtras: blocks.length > 0,
    proposedAction: !!action,
    status: res.status,
  }
}
