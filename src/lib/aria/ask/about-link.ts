import { MENTION_TYPES, type MentionRef, type MentionType } from '@/lib/aria/mention-types'

/**
 * MS-BRAND (M55) — what an "Ask Aria about this" link puts in the box, and what the turn then carries. Pure.
 * Only a type and an id leave the page: the server reads the record itself. Nothing is sent by opening the link.
 */
export type AboutType = MentionType | 'crm_customer' | 'sale'
export interface AboutPick { type: AboutType; id: string; label: string }

export function askAboutHref(type: AboutType, id: string, label: string): string {
  return '/dashboard/ask-aria?about=' + encodeURIComponent(type + ':' + id) + '&label=' + encodeURIComponent(label.slice(0, 60))
}
export function askAboutLineHref(report: string, line: string): string {
  return '/dashboard/ask-aria?about=report&label=' + encodeURIComponent('“' + line.slice(0, 80) + '” in my ' + report.slice(0, 80))
}

export function readAbout(search: string): { pick: AboutPick | null; text: string } | null {
  const params = new URLSearchParams(search), about = params.get('about') ?? '', label = (params.get('label') ?? '').replace(/\s+/g, ' ').trim()
  if (about === 'report') return label ? { pick: null, text: 'Tell me about ' + label.slice(0, 180) + '. ' } : null
  const m = /^(product|staff|supplier|customer|crm_customer|sale):([0-9a-f-]{36})$/i.exec(about)
  if (!m) return null
  const name = label.slice(0, 60) || 'this'
  return { pick: { type: m[1].toLowerCase() as AboutType, id: m[2], label: name }, text: 'Tell me about @' + name + ' ' }
}

/** Four kinds travel as mentions. A sale or a marketing customer travels as the open record, which the server already reads (ask/page-block.ts). */
export function turnRecords(picks: ReadonlyArray<{ type: AboutType; id: string }>): { mentions?: MentionRef[]; page_context?: { record: { type: AboutType; id: string } } } {
  const isMention = (p: { type: AboutType; id: string }): p is MentionRef => (MENTION_TYPES as readonly string[]).includes(p.type)
  const mentions = picks.filter(isMention).map(p => ({ type: p.type, id: p.id })), other = picks.find(p => !isMention(p))
  return { ...(mentions.length ? { mentions } : {}), ...(other ? { page_context: { record: { type: other.type, id: other.id } } } : {}) }
}
