/**
 * TEAM-8 — the very first open of Home on a phone that has nothing of the app yet. next.config.mjs answers that one request for /staff/portal from FIRST_PATH, where the
 * server has already put the person's next shift in the page. Everything else (moving about in the app, the worker's kept copy, a phone the worker looks after) gets the plain page.
 */
export const HOME_PATH = '/staff/portal', FIRST_PATH = '/staff-first-answer'
/** Who hands it over: app/staff-first-answer/send says on it that no worker may keep it. PLAIN in the address = the first page could not be had: give the plain one, and do not try again. */
export const SEND_PATH = FIRST_PATH + '/send', PLAIN = 'plain'
/** Set once the app's worker is in charge of this phone: from then on the plain page is asked for, so nobody's shifts are ever in a page the worker keeps. */
export const WORKER_COOKIE = 'aria-staff-app'
/** The language this phone is set to, said to the server. The choice itself is in the phone's own storage. */
export const LANG_COOKIE = 'aria-staff-lang'
/** On the first answer's page, and looked for by public/staff-sw.js, which never keeps a page that has it. */
export const FIRST_MARK = 'data-first-answer'
/** The address as the person sees it, on the server too. */
export const seenPath = (path: string | null | undefined) => (path === FIRST_PATH ? HOME_PATH : path ?? '')
export const remember = (name: string, value: string) => { try { document.cookie = `${name}=${value}; path=/staff; max-age=31536000; samesite=lax` } catch { /* cookies off: the plain page, in English until the words come */ } }
