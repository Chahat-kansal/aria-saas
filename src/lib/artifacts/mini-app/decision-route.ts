// SIM-1 — words or a tool? Pure, no I/O, so an ordinary question pays nothing for it.
//
// Words stay the default. A tool is offered only when the owner is WEIGHING a choice (the frame) whose
// result turns on MONEY OR VOLUME they can move (the lever). A lookup ("which products should I drop?"),
// a stock check ("should I order more milk?"), a how-to, a legal or allergen question, or a request for a
// quick answer keeps the path it has today. A decision with no lever these words recognise is 'maybe':
// one small cheap-tier check settles it, and if that is slow or fails the answer is in words.

import { callModel } from '@/lib/ai/gateway'

export type DecisionRoute = 'tool' | 'maybe' | null

const FRAME_RE = new RegExp([
  String.raw`\b(should|shall)\s+(i|we)\b`,
  String.raw`\b(can|could)\s+(i|we|the (shop|store|business|caf[eé]))\s+(really\s+|actually\s+)?afford\b`,
  String.raw`\b(is|are|would|will|was)\s+(it|that|this|they|there)\b[^.?!]{0,30}\b(worth|pay(ing)? for (itself|themselves)|pay off|better|cheaper|make sense|a good idea|viable|profitable)\b`,
  String.raw`\bworth\s+(it|my|our|the|while|\w+ing)\b`,
  String.raw`\b(better|cheaper)\s+(off|to)\b`,
  String.raw`\bdoes\s+it\s+make\s+sense\b|\bmake\s+sense\s+to\b`,
  String.raw`\bwhat\s+(if|happens\s+if|would\s+happen\s+if)\s+(i|we)\b`,
  String.raw`\bwhat\s+(price\s+)?(should|could)\s+(i|we)\s+(charge|sell|price)\b`,
  String.raw`\bhow\s+(much|many)\b[^.?!]{0,40}\b(would|do|will)\s+(i|we)\s+(need|have)\s+to\b`,
  String.raw`\b(thinking|considering|tossing up|deciding|weighing up|torn between)\b`,
  String.raw`\bwould\s+(i|we)\s+(make|lose|save|be)\b`,
].join('|'), 'i')

/** Something whose size the owner chooses and whose effect is money or volume. */
const LEVER_RE = new RegExp([
  String.raw`\b(prices?|pricing|charge|charging|surcharges?|minimum (spend|order)|mark-?up|margins?)\b`,
  String.raw`\b(hir(e|ing)|employ(ee|ees|ing)?|staff(ing)?|(another|extra|second|more) (person|people|barista|cook|chef|waiter|cashier|casual|pair of hands)|apprentice|trainee|manager|contractor|outsourc\w+)\b`,
  String.raw`\b(open(ing|ed)?|closed?|closing|clos(e|ed|ing) (early|late)|trad(e|ing)|extend(ing)?)\b[^.?!]{0,40}\b(earlier|later|longer|early|late|hours?|day|days|night|nights|mornings?|afternoons?|breakfast|lunch|dinner|(sun|mon|tues|wednes|thurs|fri|satur)days?|weekends?|boxing day|public holidays?|christmas|easter|new year\S*|anzac day|australia day|24)\b`,
  String.raw`\b(another|second|new|bigger|smaller) (shop|store|site|location|venue|branch|premises|outlet)\b`,
  String.raw`\b(discount|\d+\s*%\s*off|promo\w*|specials?|bundle|multi-?buy|loyalty|happy hour|giveaway|free (delivery|coffee|shipping))\b`,
  String.raw`\b(leas(e|ing)|rent(ing)?|loan|borrow\w*|financ(e|ing)|overdraft|refinanc\w+|pay off|repay|invest\w*|buy(ing)?|purchas(e|ing)|replac(e|ing)|upgrad(e|ing)|renovat\w*|refurb\w*|fit-?out|solar|install\w*)\b`,
  String.raw`\b(deliver(y|ies|ing)|commission|uber ?eats|doordash|menulog|wholesale|cater(ing)?|subscriptions?|online (store|ordering|shop)|click and collect)\b`,
  String.raw`\b(switch(ing)?|chang(e|ing)|mov(e|ing))\b[^.?!]{0,30}\b(suppliers?|providers?|banks?|eftpos|terminals?|merchant|brands?|packaging|cups?)\b`,
  String.raw`\b(in-?house|make (our|my) own|bulk|pallets?|cartons?|cases?|minimum order|consignment)\b`,
  String.raw`\b(stop|drop|add|start|cut|keep)\s+(selling|stocking|serving|offering|doing|the|a|an|our|my)\b`,
].join('|'), 'i')

/** Two courses of action set against each other: "transfer some across or order more". */
const EITHER_RE = /\b(transfer|move|shift|order|buy|lease|rent|hire|repair|fix|replace|keep|sell|make|open|close|raise|cut|pay|stay|outsource|discount|clear)\b[^.?!]{2,90}\bor\b\s+(just\s+|should\s+(i|we)\s+)?(transfer|move|shift|order|buy|lease|rent|hire|repair|fix|replace|keep|sell|make|open|close|raise|cut|pay|stay|outsource|discount|clear|do|get|leave|take|go)\b/i

/** "Which/who/when/why…" asks for a fact or a ranking; the answer is words or a list. */
const LOOKUP_RE = /^\s*(hey aria,?\s+|aria,?\s+|ok(ay)?,?\s+|so,?\s+)*(which|who|whom|when|where|why|how (do|should|can|did|is|are|was)|list|show me|what (are|is|was|were|did|do|does|should (i|we) (do|focus|say|set|prepare|reorder|order|stock|know|check|post|wear|cook)))\b/i
/** Answered from the law, safety, people skills or the inbox, not from a model of the numbers. */
const NOT_NUMBERS_RE = /\b(allerg\w*|gluten|dairy[- ]?free|nut[- ]?free|vegan|halal|kosher|coeliac|legal(ly)?|law|lawyer|allowed to|licen[cs]e|permit|fire (him|her|them|someone)|sack|warning letter|sick|unwell|complain\w*|apologi[sz]e|refund (him|her|them|a customer|this)|reply|respond|email|text (him|her|them)|call (him|her|them|back)|scam|phishing|worr(y|ied)|investigate|password|log ?in|set ?up first)\b/i
const WANTS_WORDS_RE = /\b(just (tell|give) me|in words|in a (word|sentence|line)|quick(ly| answer| question)?|short answer|brief(ly)?|yes or no|tl;?dr|gut feel|no (tool|calculator)|don'?t (build|make) (me )?(a|anything))\b/i

const TOOL_NOUN_RE = /\b(what[- ]?if (tool|model|calculator|simulator|page)|simulat(or|ion)|scenario (planner|planning|tool|model|calculator)|break[- ]?even (calculator|tool|model|point tool)|decision (tool|calculator|helper)|(feasibility|profitability|cash[- ]?flow|staffing|pricing) (model|calculator|simulator|tool)|interactive (model|simulator|calculator))\b/i
const MAKE_RE = /\b(make|create|build|design|generate|prepare|put together|give|get|need|want|use|show)\b/i
const HOWTO_RE = /^\s*(how\s+(do|can)\s+(i|we)|how\s+to|what\s+is)\b/i

/** Should this message be answered with an interactive tool? Pure. */
export function detectDecisionTool(message: string): DecisionRoute {
  const m = String(message ?? '').replace(/\s+/g, ' ').trim()
  if (m.length < 12 || m.length > 1500 || WANTS_WORDS_RE.test(m)) return null
  if (TOOL_NOUN_RE.test(m) && MAKE_RE.test(m) && !HOWTO_RE.test(m)) return 'tool'
  if (NOT_NUMBERS_RE.test(m) || LOOKUP_RE.test(m) || !FRAME_RE.test(m)) return null
  if (LEVER_RE.test(m) || EITHER_RE.test(m)) return 'tool'
  // A decision with no lever these words know. Short ones ("should I be worried?") are never modelled.
  return m.split(' ').length >= 7 ? 'maybe' : null
}

const CHECK_SYSTEM = `An Australian small business owner asked a question. Decide the most useful form of answer.
"tool": whether to go ahead turns on several uncertain amounts (dollars, hours, volumes) that the owner would want to change and see the result of.
"words": anything else, including advice about people, style, wording, rules or priorities, and anything one fact settles.
Return ONLY JSON: {"form": "tool"} or {"form": "words"}`

/** The small check for a 'maybe'. Slow, failed or unsure → words. */
export async function confirmDecisionTool(businessId: string, message: string): Promise<boolean> {
  try {
    const r = await callModel<{ form?: string }>({
      businessId, agentKey: 'artifact_mini_app', role: 'document', model: 'haiku',
      systemPrompt: CHECK_SYSTEM, userPrompt: message.slice(0, 800), maxTokens: 30, timeoutMs: 3000, requestSummary: 'artifact/decision/form',
    }, {})
    return r.ok && r.data?.form === 'tool'
  } catch (e) { console.error('[artifacts/decision] form check:', (e as Error).message); return false }
}

/* ── "add a weekend penalty rate": changing the tool that was just made ───────────────────────── */

const CHANGE_RE = /^\s*(?:(?:please|now|and|also|ok(?:ay)?|then|great|thanks|yes|aria|can you|could you|would you)[\s,]+)*(add|include|remove|take out|leave out|drop|change|make|use|set|swap|rename|show|split|assume|allow for|account for|factor in|put|compare|what (?:if|about)|do (?:it|that) (?:for|with|over|per))\b/i
const NAMES_TOOL_RE = /\b(tool|calculator|model|simulator|slider|scenario|preset|chart|input|box|page|verdict|break-?even)\b/i

/** A short instruction that could only be about the tool on screen. The lane still checks one is there. Pure. */
export function looksLikeToolChange(message: string, planTrigger: boolean): boolean {
  const m = String(message ?? '').trim()
  if (m.length < 5 || m.length > 400 || !CHANGE_RE.test(m) || /\b(make|do) (me|us) (a|an|another|one)\b/i.test(m)) return false
  return !planTrigger || NAMES_TOOL_RE.test(m)
}

/** The tool in Aria's LAST reply of a stored conversation, or null. Pure. */
export function lastToolId(messages: unknown): string | null {
  if (!Array.isArray(messages)) return null
  for (let i = messages.length - 1; i >= 0; i--) {
    const x = messages[i] as { role?: unknown; content?: unknown } | null
    if (!x || x.role === 'user') continue
    return /\[DELIVERABLE:([0-9a-f-]{36})\]/i.exec(String(x.content ?? ''))?.[1] ?? null
  }
  return null
}
