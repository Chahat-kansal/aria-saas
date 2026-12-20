import { supabaseAdmin } from '@/lib/supabase-admin'
import { capabilityAllowed, capabilityOffText } from '@/lib/aria/capabilities'
import {
  blockRequest, orderQty, planCartFill, publicPlan, refuseIfSubmitLike, scrubSecrets, selectorsFor,
  type OrderLine, type PlanStep, type SiteConfig,
} from './guard'
import { createRemoteSession, endRemoteSession, NOT_CONNECTED, resolveBrowserProvider, type RemoteSession } from './providers'
import { getSite, sitePassword } from './sites'

/**
 * PARITY-14+15 P3 (L1–L3) — FILL A SUPPLIER WEBSITE'S CART FROM AN APPROVED ORDER, THEN STOP.
 *
 * Trigger: the owner taps "Fill the cart" on an order they ALREADY APPROVED (purchase_order_drafts
 * status 'approved'). That tap is the approval for this run; nothing starts on its own.
 * Runs code only — no model reads the page or the password. Every refusal is a plain sentence.
 * The record of each run is one aria_action_log row (action_type 'browser_cart_fill'), whose
 * after_state is updated as the run goes; it never holds the password.
 * When done the remote browser is left OPEN (disconnected, not closed) on the cart, and the owner
 * gets the live-view link to check the cart and do checkout themselves.
 */

export interface ElementInfo { text: string; href: string | null; type: string | null; formAction: string | null }
export interface PageLike {
  goto(url: string, opts?: Record<string, unknown>): Promise<unknown>
  url(): string
  setRequestInterception(on: boolean): Promise<void>
  on(ev: 'request', fn: (req: RequestLike) => void): unknown
  type(selector: string, text: string, opts?: Record<string, unknown>): Promise<void>
  /** First element matching the selector → its click-relevant facts, or null. */
  inspect(selector: string): Promise<ElementInfo | null>
  /** First visible button/link whose text matches the pattern → a selector that targets it, or null. */
  findByText(pattern: RegExp): Promise<string | null>
  click(selector: string): Promise<void>
  setValue(selector: string, value: string): Promise<boolean>
  waitForNavigation(opts?: Record<string, unknown>): Promise<unknown>
}
export interface RequestLike { url(): string; isNavigationRequest(): boolean; abort(): unknown; continue(): unknown; isInterceptResolutionHandled?(): boolean }
export interface BrowserLike { newPage(): Promise<PageLike>; disconnect(): Promise<void> | void }

export interface RunDeps {
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
  db?: typeof supabaseAdmin
  connect?: (connectUrl: string) => Promise<BrowserLike>
  capability?: (businessId: string) => Promise<boolean>
  loadSite?: (businessId: string, domain: string) => Promise<SiteConfig | null>
  loadPassword?: (businessId: string, domain: string) => Promise<string | null>
  session?: () => Promise<RemoteSession>
}

export type LineResult = { name: string; qty: number; result: 'added' | 'not_found' | 'refused' | 'skipped'; note?: string }

export interface RunOutcome {
  status: 'stopped_before_checkout' | 'refused' | 'failed'
  message: string
  run_id: string | null
  live_view_url: string | null
  lines: LineResult[]
  blocked_requests: string[]
}

export const ADD_TO_CART_TEXT = /\b(add\s+to\s+(cart|basket|trolley|order)|add)\b/i

export function linesFromDraft(items: unknown): { lines: OrderLine[]; skipped: LineResult[] } {
  const lines: OrderLine[] = []
  const skipped: LineResult[] = []
  for (const raw of Array.isArray(items) ? items as Array<Record<string, unknown>> : []) {
    const name = String(raw.product_name ?? '').trim()
    const qty = orderQty(raw.manual_qty ?? raw.suggested_qty)
    if (!name) continue
    if (!qty) { skipped.push({ name, qty: 0, result: 'skipped', note: 'quantity is 0 on the approved order' }); continue }
    lines.push({ name, sku: raw.sku ? String(raw.sku) : null, barcode: raw.barcode ? String(raw.barcode) : null, qty })
  }
  return { lines, skipped }
}

async function defaultConnect(connectUrl: string): Promise<BrowserLike> {
  const puppeteer = (await import('puppeteer-core')).default
  const browser = await puppeteer.connect({ browserWSEndpoint: connectUrl, defaultViewport: { width: 1280, height: 900 } })
  return {
    async newPage() {
      const pages = await browser.pages()
      const p = pages[0] ?? await browser.newPage()
      const page: PageLike = {
        goto: (u, o) => p.goto(u, { waitUntil: 'domcontentloaded', timeout: 30_000, ...(o ?? {}) }),
        url: () => p.url(),
        setRequestInterception: on => p.setRequestInterception(on),
        on: (ev, fn) => p.on(ev, fn as never),
        type: (s, t, o) => p.type(s, t, { delay: 20, ...(o ?? {}) }),
        inspect: s => p.$eval(s, el => ({
          text: ((el as HTMLElement).innerText || (el as HTMLInputElement).value || el.getAttribute('aria-label') || '').slice(0, 200),
          href: el.getAttribute('href'), type: el.getAttribute('type'),
          formAction: (el as HTMLButtonElement).formAction || (el.closest('form')?.getAttribute('action') ?? null),
        })).catch(() => null),
        findByText: async re => p.evaluate((src, flags) => {
          const rx = new RegExp(src, flags)
          const els = Array.from(document.querySelectorAll('button, a, input[type=submit], input[type=button]')) as HTMLElement[]
          const hit = els.find(e => rx.test((e.innerText || (e as HTMLInputElement).value || e.getAttribute('aria-label') || '').trim()) && e.offsetParent !== null)
          if (!hit) return null
          hit.setAttribute('data-aria-helper', 'target')
          return '[data-aria-helper="target"]'
        }, re.source, re.flags),
        click: s => p.click(s),
        setValue: (s, v) => p.$eval(s, (el, val) => { (el as HTMLInputElement).value = String(val); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true }, v).catch(() => false),
        waitForNavigation: o => p.waitForNavigation({ timeout: 20_000, ...(o ?? {}) }).catch(() => null),
      }
      return page
    },
    disconnect: () => browser.disconnect(),
  }
}

/** Execute a plan on a page. Never presses a submit/pay control; returns per-line results. */
export async function executePlan(page: PageLike, site: SiteConfig, plan: PlanStep[], password: string, blocked: string[]): Promise<LineResult[]> {
  const sel = selectorsFor(site)
  let signedIn = false
  await page.setRequestInterception(true)
  page.on('request', req => {
    if (req.isInterceptResolutionHandled?.()) return
    const why = blockRequest(req.url(), req.isNavigationRequest(), site.domain, signedIn)
    if (why) { blocked.push(why + ': ' + scrubSecrets(req.url().slice(0, 160), [password])); req.abort() } else req.continue()
  })
  const results: LineResult[] = []
  for (const step of plan) {
    switch (step.kind) {
      case 'goto': await page.goto(step.url); break
      case 'type': await page.type(step.selector, step.field === 'password' ? password : step.value); break
      case 'login_submit': {
        const info = await page.inspect(step.selector)
        if (!info) throw new Error('could not find the sign-in button')
        refuseIfSubmitLike(info, 'login_submit')
        await Promise.all([page.waitForNavigation(), page.click(step.selector)])
        signedIn = true
        break
      }
      case 'add_line': {
        try {
          await page.goto(step.searchUrl)
          if (sel.qty_input) await page.setValue(sel.qty_input, String(step.line.qty))
          const target = sel.add_to_cart || await page.findByText(ADD_TO_CART_TEXT)
          const info = target ? await page.inspect(target) : null
          if (!target || !info) { results.push({ name: step.line.name, qty: step.line.qty, result: 'not_found', note: 'no add-to-cart button on the search page' }); break }
          refuseIfSubmitLike(info, 'add_line')
          await page.click(target)
          results.push({ name: step.line.name, qty: step.line.qty, result: 'added' })
        } catch (e) {
          const msg = scrubSecrets((e as Error).message, [password])
          results.push({ name: step.line.name, qty: step.line.qty, result: msg.startsWith('stopped:') ? 'refused' : 'not_found', note: msg.slice(0, 160) })
        }
        break
      }
      case 'stop': await page.goto(step.cartUrl); return results
    }
  }
  return results
}

export async function runCartFill(p: { businessId: string; userId: string; draftId: string; domain: string }, deps: RunDeps = {}): Promise<RunOutcome> {
  const db = deps.db ?? supabaseAdmin
  const env = deps.env ?? process.env
  const empty = { run_id: null, live_view_url: null, lines: [] as LineResult[], blocked_requests: [] as string[] }
  const refuse = (message: string): RunOutcome => ({ status: 'refused', message, ...empty })

  if (!(await (deps.capability ?? (b => capabilityAllowed(b, 'browser_helper')))(p.businessId))) return refuse(capabilityOffText('browser_helper'))
  if (!deps.session && !resolveBrowserProvider(env)) return refuse(NOT_CONNECTED)
  const site = await (deps.loadSite ?? getSite)(p.businessId, p.domain)
  if (!site) return refuse('That supplier website is not set up for this business.')
  if (site.permission !== 'allow') return refuse(`${site.label} is set to “Never” — Aria won’t use it until you allow it in Supplier websites.`)

  const { data: draft, error } = await db.from('purchase_order_drafts').select('id, status, items, supplier_name')
    .eq('business_id', p.businessId).eq('id', p.draftId).maybeSingle()
  if (error) return { status: 'failed', message: 'The order could not be read.', ...empty }
  if (!draft) return refuse('That order was not found for this business.')
  if (draft.status !== 'approved') return refuse('Only an order you have approved can be put in a supplier’s cart. This one is ' + String(draft.status).replace('_', ' ') + '.')
  const { lines, skipped } = linesFromDraft(draft.items)
  if (lines.length === 0) return refuse('The approved order has no lines with a quantity to add.')

  const password = await (deps.loadPassword ?? sitePassword)(p.businessId, site.domain)
  if (!password) return refuse(`No password is saved for ${site.label}. Add it in Supplier websites (it goes straight into the vault).`)
  const secrets = [password]

  const plan = planCartFill(site, lines)
  const { data: logRow, error: logErr } = await db.from('aria_action_log').insert({
    business_id: p.businessId, action_type: 'browser_cart_fill', entity_type: 'purchase_order_draft', entity_ids: [p.draftId],
    before_state: { site: site.domain, plan: publicPlan(plan) }, after_state: { status: 'running' },
    triggered_by: 'owner', user_id: p.userId, message_excerpt: `Fill ${site.label} cart from approved order (${lines.length} lines)`,
  }).select('id').maybeSingle()
  if (logErr || !logRow) return { status: 'failed', message: 'The run could not be recorded, so it did not start.', ...empty }
  const runId = String((logRow as { id: string }).id)
  const finish = async (o: RunOutcome) => {
    const safe = JSON.parse(scrubSecrets(JSON.stringify({ status: o.status, message: o.message, live_view_url: o.live_view_url, lines: o.lines, blocked_requests: o.blocked_requests }), secrets))
    const { error: uErr } = await db.from('aria_action_log').update({ after_state: safe }).eq('id', runId).eq('business_id', p.businessId)
    if (uErr) console.error('[browser-helper] run record update failed:', uErr.message)
    return { ...o, ...safe, run_id: runId } as RunOutcome
  }

  let session: RemoteSession | null = null
  const blocked: string[] = []
  try {
    session = await (deps.session ?? (() => createRemoteSession(env, deps.fetchImpl)))()
    const browser = await (deps.connect ?? defaultConnect)(session.connectUrl)
    const page = await browser.newPage()
    const results = await executePlan(page, site, plan, password, blocked)
    await browser.disconnect()
    const added = results.filter(r => r.result === 'added').length
    return finish({
      status: 'stopped_before_checkout',
      message: `Added ${added} of ${lines.length} lines to your ${site.label} cart and stopped before checkout. Open the live view, check the cart, and place the order yourself.`,
      run_id: runId, live_view_url: session.liveViewUrl, lines: [...results, ...skipped], blocked_requests: blocked,
    })
  } catch (e) {
    if (session) await endRemoteSession(session, env, deps.fetchImpl)
    return finish({ status: 'failed', message: scrubSecrets('The cart fill stopped: ' + (e as Error).message, secrets).slice(0, 300), run_id: runId, live_view_url: null, lines: [...skipped], blocked_requests: blocked })
  }
}
