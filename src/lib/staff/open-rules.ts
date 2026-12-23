/**
 * TEAM-2 — who may ask for an open shift, and when the first person who asks can simply have it.
 *
 * The owner sets this per shift: a skill, a certificate, and whether they pick or the first who fits gets it.
 *   blockers   the person cannot ask: the skill is not recorded, or no certificate that is current on the day.
 *   cautions   they can ask, but a person decides: over the weekly hours, under 18 or age not on file, a certificate nobody has
 *              checked, or a cost that is unknown or over what the owner allowed.
 * "First who fits" only ever fires with no cautions. Pure and client-safe. Not a statement about child-employment law, which
 * differs by state: someone under 18 always goes to the owner.
 */
import { DOC_TYPES } from './doc-types'

export interface OpenRule { skill_id: string | null; skill: string | null; cert: string | null; auto: boolean; max_cost_cents: number | null }
export const NO_RULE: OpenRule = { skill_id: null, skill: null, cert: null, auto: false, max_cost_cents: null }
export interface Standing { skills: string[]; docs: Array<{ type: string; expiry: string | null; checked: boolean }>; born: string | null; hours_week: number; on_call: boolean }
export const WEEK_HOURS = 38
export const certName = (t: string) => DOC_TYPES[t as keyof typeof DOC_TYPES] ?? t

export function normaliseRule(raw: unknown): OpenRule {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, cost = Number(r.max_cost_cents)
  return { skill_id: r.skill_id ? String(r.skill_id) : null, skill: r.skill ? String(r.skill).slice(0, 80) : null, cert: r.cert && String(r.cert) in DOC_TYPES ? String(r.cert) : null, auto: r.auto === true, max_cost_cents: r.max_cost_cents != null && Number.isFinite(cost) && cost > 0 ? Math.round(cost) : null }
}
export function ageOn(born: string, day: string): number {
  const y = Number(day.slice(0, 4)) - Number(born.slice(0, 4))
  return day.slice(5, 10) < born.slice(5, 10) ? y - 1 : y
}
export function blockers(rule: OpenRule, p: Standing, day: string): string[] {
  const out: string[] = []
  if (rule.skill_id && !p.skills.includes(rule.skill_id)) out.push(`it needs ${rule.skill ?? 'a skill'}, and that is not on your record`)
  if (rule.cert && !p.docs.some(d => d.type === rule.cert && (!d.expiry || d.expiry.slice(0, 10) >= day))) out.push(`it needs a current ${certName(rule.cert)} certificate`)
  return out
}
export function cautions(rule: OpenRule, p: Standing, shift: { day: string; hours: number }, cost: number | null): string[] {
  const out: string[] = []
  if (p.hours_week + shift.hours > WEEK_HOURS) out.push(`would be ${+(p.hours_week + shift.hours).toFixed(1)} h that week`)
  if (!p.born) out.push('age is not on file')
  else if (ageOn(p.born, shift.day) < 18) out.push('under 18: check the hours rules in your state')
  if (rule.cert && !p.docs.some(d => d.type === rule.cert && d.checked && (!d.expiry || d.expiry.slice(0, 10) >= shift.day))) out.push(`${certName(rule.cert)} certificate not checked by you yet`)
  if (cost === null) out.push('cost unknown: no pay rate on file')
  else if (rule.max_cost_cents !== null && cost > rule.max_cost_cents) out.push(`costs $${(cost / 100).toFixed(0)}, over your $${(rule.max_cost_cents / 100).toFixed(0)} limit`)
  return out
}
