/** ARIA-PHONE-7 — the remote browser as an errand sees it: read the page as numbered controls, and make one move. Nothing here decides anything. */
import { FINAL_TEXT, webAddress, type Snapshot } from './guard'
import { LOOK } from './look'

export interface ErrandPage {
  read(): Promise<Snapshot>
  goto(url: string): Promise<void>
  click(n: number): Promise<void>
  type(n: number, text: string, enter: boolean): Promise<void>
  select(n: number, text: string): Promise<boolean>
  scroll(): Promise<void>
  back(): Promise<void>
  wait(): Promise<void>
}
export interface ErrandBrowser { page: ErrandPage; leave(): Promise<void> }

export async function connectErrand(connectUrl: string, allow: (u: string) => boolean = u => !!webAddress(u)): Promise<ErrandBrowser> {
  const puppeteer = (await import('puppeteer-core')).default
  const browser = await puppeteer.connect({ browserWSEndpoint: connectUrl, defaultViewport: { width: 1180, height: 860 } })
  const p = (await browser.pages())[0] ?? await browser.newPage()
  p.setDefaultTimeout(15_000)
  await p.setRequestInterception(true)
  p.on('request', r => {
    if (r.isInterceptResolutionHandled()) return
    if (r.isNavigationRequest() && r.frame() === p.mainFrame() && !r.url().startsWith('about:') && !allow(r.url())) void r.abort(); else void r.continue()
  })
  // a page that asks "are you sure?" is answered no
  p.on('dialog', d => { void d.dismiss().catch(() => undefined) })
  const at = (n: number) => '[data-aria-n="' + Number(n) + '"]', calm = () => p.waitForNetworkIdle({ idleTime: 500, timeout: 6000 }).catch(() => undefined)
  const page: ErrandPage = {
    read: async () => {
      // a page in the middle of changing throws once; it is asked again
      for (let k = 0; ; k++) try { return { url: p.url(), ...(await p.evaluate(LOOK) as Omit<Snapshot, 'url'>) } } catch (e) { if (k > 3) throw e; await new Promise(r => setTimeout(r, 900)) }
    },
    goto: async u => { await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 30_000 }); await calm() },
    click: async n => {
      // the words are read again at the moment of pressing: a page can change a button after it was looked at
      const words = await p.$eval(at(n), e => ((e as HTMLElement).innerText || (e as HTMLInputElement).value || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim())
      const tag = await p.$eval(at(n), e => e.tagName)
      if (FINAL_TEXT.test(words) && (tag !== 'A' || words.length <= 60)) throw new Error('the button changed to “' + words.slice(0, 60) + '”')
      await p.click(at(n)); await calm()
    },
    type: async (n, t, enter) => { await p.click(at(n), { count: 3 }); await p.keyboard.press('Backspace'); await p.type(at(n), t, { delay: 18 }); if (enter) await p.keyboard.press('Enter'); await calm() },
    select: async (n, t) => p.$eval(at(n), (e, want) => {
      const s = e as HTMLSelectElement, o = Array.from(s.options ?? []).find(x => x.text.trim().toLowerCase() === want.toLowerCase()) ?? Array.from(s.options ?? []).find(x => x.text.toLowerCase().includes(want.toLowerCase()))
      if (!o) return false
      s.value = o.value; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return true
    }, t),
    scroll: async () => { await p.evaluate(() => window.scrollBy(0, window.innerHeight * 0.85)); await calm() },
    back: async () => { await p.goBack({ waitUntil: 'domcontentloaded' }).catch(() => undefined); await calm() },
    wait: async () => { await new Promise(r => setTimeout(r, 2500)) },
  }
  return { page, leave: async () => { await browser.disconnect() } }
}
