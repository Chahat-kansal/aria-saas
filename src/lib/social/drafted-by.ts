/** M180c — who drafted a post, kept in the post's own request field. PURE and client-safe. */
export const draftedWords = (name: string, staffId: string): string => `Drafted by ${name.replace(/[()]/g, '')} (staff ${staffId})`
export function draftedBy(ownerRequest: string | null | undefined): { name: string; id: string } | null {
  const m = /^Drafted by (.+) \(staff ([0-9a-f-]{36})\)$/i.exec(ownerRequest ?? '')
  return m ? { name: m[1], id: m[2] } : null
}
