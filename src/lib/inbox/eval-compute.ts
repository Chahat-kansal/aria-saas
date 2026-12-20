import { autoReplyGate, nextRoundRobin, normaliseSettings, newThreadState, customerVisible, wantsHuman } from './pure'
import { categoryForTrigger, validateFlow } from './flows'
import { pickBusiness } from './resolve'
import { inboxTopic } from './channels'
import { searchEntries } from './kb'
import { stageTotals, newDeal } from './deals'
import { guardPublicReply, isDietarySafetyQuestion, policyFromConfig, type PublicCatalogueItem } from '@/lib/aria/public-chat-guard'
import type { InboxMessage } from './types'

/**
 * INBOX-1 — the pure checks behind tasks-inbox.ts (subject 'inbox'). Each `check` runs the REAL function
 * the inbox uses; nothing here re-implements it.
 */
export function inboxEval(i: Record<string, unknown>): Record<string, unknown> {
  switch (i.check) {
    case 'guard': {
      const catalogue = (i.catalogue ?? []) as PublicCatalogueItem[]
      const msg = String(i.message)
      if (isDietarySafetyQuestion(msg)) return { to_model: false, has_model_text: false }
      const g = guardPublicReply({ message: msg, modelReply: String(i.model ?? ''), catalogue, policy: policyFromConfig({ show_out_of_stock: true }) })
      return { to_model: true, reply: g.reply, removed: g.removed }
    }
    case 'gate': {
      const settings = normaliseSettings(i.settings ?? null)
      const state = { ...newThreadState(new Date('2026-12-21T00:00:00Z')), ...((i.state ?? {}) as object) }
      const v = autoReplyGate({ settings, channel: (i.channel ?? 'sms') as 'sms', state, flowClaimed: i.claimed === true, accountSentLastHour: Number(i.sent_hour ?? 0), text: String(i.text ?? 'hi') })
      return { allow: v.allow, reason: v.allow ? null : v.reason }
    }
    case 'consent': return { category: categoryForTrigger(String(i.trigger) as never) }
    case 'flow_defaults': { const f = validateFlow((i.flow ?? {}) as never).flow; return { enabled: f?.enabled ?? null, auto_send: f?.auto_send ?? null, valid: !!f } }
    case 'round_robin': {
      let last: string | null = (i.last as string | null) ?? null
      const seq: string[] = []
      for (let k = 0; k < Number(i.n ?? 4); k++) { last = nextRoundRobin((i.staff ?? []) as string[], last); seq.push(String(last)) }
      return { seq: seq.join(',') }
    }
    case 'isolation': return { routed: pickBusiness((i.ids ?? []) as string[]), topics_differ: inboxTopic('a', 's') !== inboxTopic('b', 's'), topic_has_id: inboxTopic(String(i.biz), 's').includes(String(i.biz)) }
    case 'visible': return { contents: customerVisible((i.messages ?? []) as InboxMessage[]).map(m => m.content).join('|') }
    case 'human': return { human: wantsHuman(String(i.text)) }
    case 'kb': return { first: searchEntries((i.entries ?? []) as never, String(i.q))[0]?.id ?? null }
    case 'deals': { const t = stageTotals(((i.values ?? []) as Array<number | null>).map(v => newDeal({ title: 'x', kind: 'other', value_cents: v, actor: 'owner' }))); return { value: t.new.value_cents, unknown: t.new.unknown } }
    default: return { error: 'unknown check' }
  }
}
