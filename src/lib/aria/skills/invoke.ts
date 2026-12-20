/**
 * PARITY-10 — does this message invoke a skill? Pure and import-light (run-turn's decide() calls it on
 * every turn). A `/word` at the start of the message offers the `skill` lane, which DECLINES any word it
 * does not know — so an unknown slash costs one regex and changes nothing downstream.
 */
export const SKILL_SLASH_RE = /^\s*\/([a-z][a-z0-9-]{1,40})(?=\s|$)/i

/** PARITY-10 P2 — "save this as a skill", "turn that into a skill called Monday order", "teach Aria this". */
export const TEACH_RE = /\b(save|turn|make|keep)\s+(this|that|it|these steps)(\s+(as|into)\s+(an?\s+)?|\s+an?\s+)(skill|job)\b|\bteach\s+(aria|yourself)\s+(this|that)\b/i

/**
 * OTHER-AI-45 P1 — two job skills an owner asks for in plain words, not only by slash. Strict on purpose:
 * "how much has Aria saved me" is a proof question (Money Found, /saved); "who usually comes in on Fridays"
 * is the walk-in regulars brief (/regulars). "Which regulars stopped coming in?" is a lapsed-customer question
 * and is NOT matched (it stays with the main lane, PARITY-10 P5).
 */
export const MONEY_FOUND_RE = /\b(how much (money )?(has|did|have) aria (saved?|made|make|earned?|found|find)( me| us)?|what (has|did) aria (saved?|made|earned?|found)|money found|is aria (worth it|paying for itself)|aria'?s (roi|results))\b/i
export const REGULARS_RE = /\b(who (usually|normally|tends to) comes? in|who('s| is| are)? (my |our )?regulars? (today|tomorrow|on \w+days?)|regulars (brief|today|tomorrow)|pre-?shift (brief|regulars))\b/i

/** The built-in skill a plain-words message asks for, or null. */
export function naturalSkillSlug(message: string): string | null {
  if (MONEY_FOUND_RE.test(message)) return 'saved'
  if (REGULARS_RE.test(message)) return 'regulars'
  return null
}

export function isSkillInvocation(message: string): boolean {
  return SKILL_SLASH_RE.test(message) || TEACH_RE.test(message) || naturalSkillSlug(message) !== null
}
