/** CX-APP-2 — reads and saves of the customer-app document (app-doc.ts). One agent_settings row per shop; no new schema. */
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { businessToday } from '@/lib/date-au'
import { EMPTY_APP, normaliseApp, type CxApp } from './app-doc'

/** For customer pages: a failed read shows the plain page, and says so in the log. */
export async function loadApp(businessId: string): Promise<CxApp> {
  try { return normaliseApp((await loadDoc(businessId, 'cx_app')).config) } catch (e) { console.error('[cx-app] settings unread:', (e as Error).message); return EMPTY_APP }
}
/** For the owner's screen: throws, so a failed read is never saved over as "everything off". */
export const loadAppOrThrow = async (businessId: string): Promise<CxApp> => normaliseApp((await loadDoc(businessId, 'cx_app')).config)

export async function saveApp(businessId: string, change: (cur: CxApp) => CxApp): Promise<CxApp> {
  return (await mutateDoc(businessId, 'cx_app', normaliseApp, cur => ({ doc: normaliseApp(change(cur)) }))).doc
}
export const outOn = (app: CxApp, today: string): Set<string> => new Set(Object.keys(app.out).filter(k => app.out[k] === today))
export async function outToday(businessId: string, tz?: string | null): Promise<Set<string>> { return outOn(await loadApp(businessId), businessToday(tz ?? undefined)) }
