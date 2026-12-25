/**
 * TEAM-7 — what it means for the roster when a paper on someone's file has run out. One rule for the build, the roster check, the stops an
 * owner can switch on, and who is free. Pure and client-safe.
 *   work      a certificate for doing the work: first aid, RSA, food safety, forklift and the like. Out of date, Aria leaves them off.
 *   right_to_work  a visa or a work-rights check. Out of date, they may not be allowed to work at all, so Aria leaves them off.
 *   not_work  who someone is, whether they may drive, or whether they are vaccinated. Said on the check, never a reason to leave them off.
 *   unknown   anything Aria does not recognise. Said on the check for a person to judge, never a reason to leave them off.
 */
import type { DocType } from './doc-types'

export type PaperKind = 'work' | 'right_to_work' | 'not_work' | 'unknown'
const TYPE: Record<DocType, PaperKind | null> = { rsa: 'work', food_safety: 'work', first_aid: 'work', working_with_children: 'work', drivers_licence: 'not_work', other: null }
// Read in this order: "forklift driver's licence" is a work certificate, a plain driver's licence is not.
const WORK = /fork\s?-?lift|high[- ]risk work|first[- ]aid|\bcpr\b|\brsa\b|responsible serv|service of alcohol|\brsg\b|\brcg\b|responsible (?:conduct|gam)|food[- ](?:safety|handl|hygiene)|white card|working at heights?|working with children|\bwwcc?\b|traffic control/i
const RIGHT_TO_WORK = /\bvisas?\b|work(?:ing)? rights?|rights? to work|work permit|working holiday|\bvevo\b|immigration/i
const NOT_WORK = /driv|licen[cs]e to drive|passport|citizen|birth cert|proof of (?:id|age|identity)|\bid\b|identity|identification|medicare|vaccin|immuni[sz]|covid|student card/i

export function paperKind(d: { type: string; name: string }): PaperKind {
  const known = TYPE[d.type as DocType]
  if (known) return known
  return WORK.test(d.name) ? 'work' : RIGHT_TO_WORK.test(d.name) ? 'right_to_work' : NOT_WORK.test(d.name) ? 'not_work' : 'unknown'
}
/** Out of date, does it keep them off the roster Aria builds? */
export const keepsOff = (d: { type: string; name: string }) => { const k = paperKind(d); return k === 'work' || k === 'right_to_work' }
