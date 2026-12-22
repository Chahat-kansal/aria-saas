/** TEAM-1 — what publishing did, in the owner's words: who was told, who had nothing new, who could not be reached, who lost a shift. */
export function publishedWords(d: { notified?: number; unchanged?: number; unreached?: string[]; removed?: Array<{ name: string; day: string }> }): string {
  const n = d.notified ?? 0, out = [`Published. ${n} ${n === 1 ? 'person' : 'people'} told${d.unchanged ? `, ${d.unchanged} had no changes` : ''}.`]
  if (d.unreached?.length) out.push(`Could not reach ${d.unreached.join(', ')}: add a mobile or email.`)
  if (d.removed?.length) out.push(`Tell ${d.removed.slice(0, 4).map(r => `${r.name} (${r.day})`).join(', ')}: their shift is gone and only the app says so.`)
  return out.join(' ')
}
