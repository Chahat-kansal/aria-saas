/** REACH-1 — how many texts one message is charged as. Pure and client-safe. */
const GSM = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà')
const TWO = new Set('^{}\\[~]|€')
/** What sendSMS adds to a marketing text that does not already say it. Kept the same by reach-1.test.ts. */
export const withStop = (body: string) => (/reply\s+stop/i.test(body) ? body : body.trimEnd() + '\n\nReply STOP to opt out.')
/** 160 plain letters to one text, 153 each when joined. One emoji or curly quote makes it 70, or 67 when joined. */
export function smsParts(text: string): number {
  let n = 0
  for (const ch of text) { if (GSM.has(ch)) n += 1; else if (TWO.has(ch)) n += 2; else { n = -1; break } }
  if (n < 0) return text.length <= 70 ? 1 : Math.ceil(text.length / 67)
  return n <= 160 ? 1 : Math.ceil(n / 153)
}
