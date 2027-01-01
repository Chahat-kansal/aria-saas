/**
 * M23 — "something was saved". Every write helper calls dataChanged() after the server said yes, and every screen that
 * shows data reads again. There is no list of which write touches which screen: a list like that is wrong the day a
 * screen is added, and a missed line in it is exactly the fault this replaces (hours changed, the roster did not know).
 * On its own, with no imports, so save-fetch.ts can use it on public pages without pulling the cache in.
 *
 * The cache hears first and marks what it holds as old; only then do the screens read. The other way round a screen
 * would be handed the answer from before the save.
 */
type Fn = () => void | Promise<void>
const cache = new Set<Fn>(), screens = new Set<Fn>()
const add = (to: Set<Fn>, fn: Fn) => { to.add(fn); return () => { to.delete(fn) } }
export const onDataChangedCache = (fn: Fn) => add(cache, fn)
export const onDataChanged = (fn: Fn) => add(screens, fn)
/** ARIA-LIVE-1: Aria on the Canopy desk saves from outside the app windows; she tells each window with this event so it reads again too. */
export const SAVED_ELSEWHERE = 'aria:saved-elsewhere'
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener(SAVED_ELSEWHERE, () => void dataChanged())
export async function dataChanged(): Promise<void> {
  for (const fn of [...cache]) { try { await fn() } catch (e) { console.error('[query] the kept answers could not be marked old', e) } }
  for (const fn of [...screens]) { try { void fn() } catch (e) { console.error('[query] a screen could not read again', e) } }
}
