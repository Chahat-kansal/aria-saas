/** Waiting items that only tell the owner something. They never nudge (proactive-tick), and the phone lets him clear them from view. One list, so the two can never disagree. */
export const INFORMATIONAL_KINDS: ReadonlySet<string> = new Set(['brain_observation', 'aeo_profile_gaps'])
