/** V8 — marks a chat request as one the phone line made, with the caller's number. Held beside the request in memory, so nothing a browser sends can claim it. Server only. */
const calls = new WeakMap<Request, { from: string | null }>()
export const markPhoneCall = (req: Request, from: string | null): Request => { calls.set(req, { from }); return req }
export const phoneCall = (req: Request): { from: string | null } | null => calls.get(req) ?? null
