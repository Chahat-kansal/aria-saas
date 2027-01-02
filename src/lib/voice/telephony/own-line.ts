import { randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * MB13 — how the website-chat brain knows a turn came from OUR phone line (phone-brain.ts calls it inside the
 * same process) and not from a browser claiming to be one. The pass is made when the server starts, is never
 * sent anywhere, and dies with the process.
 */
export const OWN_LINE_HEADER = 'x-aria-own-line'
const PASS = randomBytes(24).toString('hex')
export const ownLinePass = (): string => PASS
export function isOwnPhoneLine(req: Request): boolean {
  const got = Buffer.from(req.headers.get(OWN_LINE_HEADER) ?? ''), want = Buffer.from(PASS)
  return got.length === want.length && timingSafeEqual(got, want)
}
