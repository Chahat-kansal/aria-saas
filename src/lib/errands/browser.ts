/** ARIA-PHONE-7 — the remote browser as an errand sees it: read the page as numbered controls, and make one move. Nothing here decides anything. */
import { FINAL_TEXT, webAddress, type Snapshot } from './guard'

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

/** Runs inside the page. Everything that can be pressed or filled in, near where the page is now, with a number on it. */
/** Kept as text and not as a function: whatever packs this file for the server may add helpers of its own, and those do not exist inside a web page. */
const LOOK = String.raw`(function look() {
    const clean = (t, n) => (t ?? '').replace(/\s+/g, ' ').trim().slice(0, n), H = window.innerHeight;
    document.querySelectorAll('[data-aria-n]').forEach(e => e.removeAttribute('data-aria-n'));
    const items = [];
    for (const e of Array.from(document.querySelectorAll('a[href],button,input,select,textarea,[role=button],[role=link],[role=option],[role=combobox],[role=tab],[role=checkbox],[role=radio],[role=menuitem],[role=gridcell]'))) {
        if (items.length >= 90)
            break;
        const r = e.getBoundingClientRect(), i = e;
        if (r.width < 4 || r.height < 4 || r.bottom < -40 || r.top > H * 1.6 || i.type === 'hidden' || i.disabled || getComputedStyle(e).visibility === 'hidden')
            continue;
        const label = i.labels?.[0]?.textContent ?? (e.getAttribute('aria-labelledby') ? document.getElementById(e.getAttribute('aria-labelledby').split(' ')[0])?.textContent : ''), form = e.closest('form');
        const name = clean([e.getAttribute('aria-label'), label, i.placeholder, i.name, e.id, e.getAttribute('autocomplete')].filter(Boolean).join(' '), 140);
        const text = clean(e.innerText || (i.type === 'submit' || i.type === 'button' ? i.value : '') || e.getAttribute('aria-label') || e.getAttribute('title'), 160);
        if (!text && !name)
            continue;
        // a link that opens a new window would leave the page being watched
        if (e.tagName === 'A')
            e.removeAttribute('target');
        const n = items.length;
        e.setAttribute('data-aria-n', String(n));
        const field = /^(INPUT|TEXTAREA)$/.test(e.tagName) && !/^(submit|button|checkbox|radio|image|reset)$/.test(i.type);
        items.push({ n, tag: e.tagName.toLowerCase(), type: e.tagName === 'BUTTON' ? e.type : i.type ?? '', text, href: e.tagName === 'A' ? e.href : '', name, value: field && i.type !== 'password' ? clean(i.value, 80) : '', form: form?.action && typeof form.action === 'string' ? form.action : '', search: field && !form?.querySelector('input[type=password],input[autocomplete^=cc-]') && (i.type === 'search' || form?.getAttribute('role') === 'search' || e.getAttribute('role') === 'combobox' || /search|\bq\b|query|destination|where to|suburb|location/i.test(name)) });
    }
    const from = Math.max(0, window.scrollY), all = document.body?.innerText ?? '', share = document.documentElement.scrollHeight > 0 ? from / document.documentElement.scrollHeight : 0;
    return { title: clean(document.title, 160), text: all.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').slice(Math.floor(all.length * share * 0.92), Math.floor(all.length * share * 0.92) + 6500), items };
})()`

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
