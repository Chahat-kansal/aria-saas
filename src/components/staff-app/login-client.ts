/**
 * TEAM-8 — the sign-in client, which is the biggest single piece of code on a staff page. The ordinary staff pages bring it with them (WithLogin.tsx), as they always have, so the worker
 * keeps it with the page and the app opens with no signal. Only the very first open of Home leaves it out, and fetches it here once the page is shown.
 */
type Client = typeof import('@/lib/supabase')['supabase']
let here: Promise<Client> | null = null
export const bringLogin = (c: Client) => { here = Promise.resolve(c) }
/** Fails when it cannot be fetched; the next call tries again. */
export const loginClient = (): Promise<Client> => (here ??= import('@/lib/supabase').then(m => m.supabase).catch(e => { here = null; throw e }))
