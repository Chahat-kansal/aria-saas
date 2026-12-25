// NEW LOOK — uses the menu, the bar, "Everything", the business switcher, Home and the phone menu the way an owner does. Needs the app on scripts/phone-pass/fake-supabase.mjs.
//   node scripts/ui/look-use.mjs
import { open, signIn } from './look-parity.mjs'
const BASE = process.env.BASE ?? 'http://127.0.0.1:3199'; const R = '.aria-shell > div:not(#aria-mobile-nav) > .nx-rail'; let bad = 0
const check = (what, ok, saw = '') => { if (!ok) bad++; console.log(`${ok ? '✓' : '✗'} ${what}${ok ? '' : `  saw: ${String(saw).slice(0, 200)}`}`) }
{
  const { b, ctx } = await open(1440); await signIn(ctx); const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message))
  const go = async u => { await p.goto(BASE + u); await p.waitForSelector('main', { timeout: 60000 }); await p.waitForTimeout(2500) }, look = () => p.evaluate(() => document.documentElement.dataset.look ?? 'now')
  await go('/dashboard'); check('today\'s look is what you get without asking', (await look()) === 'now' && (await p.locator('.nx-rail').count()) === 0)
  const old = await p.evaluate(() => [...document.querySelectorAll('aside a[href]')].map(a => a.getAttribute('href')))
  await go('/dashboard?look=next'); check('?look=next turns it on', (await look()) === 'next')
  await go('/dashboard'); check('and it stays on for this device', (await look()) === 'next')
  const seen = new Set(await p.evaluate(() => [...document.querySelectorAll('.aria-shell > div:not(#aria-mobile-nav) > .nx-rail a[href]')].map(a => a.getAttribute('href'))))
  for (const area of await p.locator(R + ' nav > div > button').all()) { if ((await area.getAttribute('aria-expanded')) !== 'true') await area.click(); for (const h of await p.evaluate(() => [...document.querySelectorAll('.aria-shell > div:not(#aria-mobile-nav) > .nx-rail a[href]')].map(a => a.getAttribute('href')))) seen.add(h) }
  const gone = [...new Set(old)].filter(h => !seen.has(h)); check(`all ${new Set(old).size} links of today's menu are in the new menu`, gone.length === 0, gone)
  await p.locator(R + ' .nx-foot button', { hasText: 'Everything' }).click(); await p.waitForSelector('.nx-all'); const n = await p.locator('.nx-all .nx-sub').count(); check(`Everything opens and lists more than the menu (${n})`, n > new Set(old).size)
  check('and has Stocktake, which a café\'s menu does not', (await p.locator('.nx-all .nx-sub', { hasText: /^Stocktake$/ }).count()) === 1)
  await p.getByLabel('Find a page').fill('payroll'); check('Everything finds Payroll', (await p.locator('.nx-all .nx-sub').allInnerTexts()).some(t => /payroll/i.test(t)))
  await p.locator('.nx-all .nx-sub', { hasText: /^Payroll$/ }).click(); await p.waitForURL('**/dashboard/staff/payroll'); await p.waitForTimeout(1500); check('and opens it, closing itself', (await p.locator('.nx-all').count()) === 0)
  check('one menu item is lit, and its area is open', (await p.locator(R + ' nav [aria-current=page]').count()) <= 1 && (await p.locator(R + ' [data-here]').innerText()).startsWith('Team'))
  await go('/dashboard/inbox/conversations'); check('on Messages only Messages is lit', (await p.locator(R + ' nav [aria-current=page]').allInnerTexts()).join() === 'Messages', await p.locator(R + ' nav [aria-current=page]').allInnerTexts())
  await go('/dashboard'); await p.locator('.nx-find').click(); await p.waitForTimeout(600); check('Search or ask opens the search', (await p.evaluate(() => document.activeElement?.tagName)) === 'INPUT'); await p.keyboard.press('Escape')
  await p.locator('.nx-bar button[aria-label="Schedule PDF report"]').click(); await p.waitForTimeout(400); check('Schedule PDF opens its form', (await p.locator('text=/recipient|frequency/i').count()) > 0); await go('/dashboard')
  await p.locator('.nx-bar button[aria-label="Daily briefing"]').click(); await p.waitForTimeout(1500); check('Briefing opens', (await p.locator('text=/briefing/i').count()) > 1); await go('/dashboard')
  await p.locator(R + ' .nx-biz').click(); check('the business list opens', (await p.locator(R + ' .nx-pop a[href="/businesses"]').count()) === 1); await p.locator(R + ' .nx-biz').click()
  await p.waitForSelector('.nx-sum', { timeout: 20000 }); const total = await p.locator('.nx-sum strong').innerText()
  const real = await p.evaluate(async () => { const r = await (await fetch('/api/pos/reports?days=30')).json(); return r.daily.reduce((a, d) => a + d.revenue, 0) }); check('Home shows the same total the reports give', total === '$' + real.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), `${total} against ${real}`)
  await p.locator('.nx-seg button', { hasText: 'Week' }).click(); await p.waitForFunction(() => /last 7 days/.test(document.querySelector('.nx-sum')?.textContent ?? ''), null, { timeout: 15000 }); check('Week changes the period', true)
  const box = await p.locator('.nx-chart svg').boundingBox(); await p.mouse.move(box.x + 80, box.y + 60); const a = await p.locator('.nx-tip').innerText(); await p.mouse.move(box.x + box.width - 40, box.y + 60); check('pointing at a day tells its figures', a !== (await p.locator('.nx-tip').innerText()))
  await p.keyboard.press('Escape'); await p.locator('main').click({ position: { x: 5, y: 5 } }); await p.keyboard.press('['); await p.waitForTimeout(300); check('[ folds the menu', (await p.locator(R + '[data-small]').count()) === 1); await p.keyboard.press('['); await p.waitForTimeout(200)
  await p.goto(BASE + '/pos'); await p.waitForTimeout(2500); check('the till side of the app is untouched', (await look()) === 'now', await look())
  await go('/dashboard'); await p.locator(R + ' .nx-back').click(); await p.waitForTimeout(800); check('"Current look" goes back, leaving nothing behind', (await look()) === 'now' && (await p.locator('.nx-rail,[data-nx]').count()) === 0, await p.locator('[data-nx]').count())
  check('the phone menu button stays off a computer', !(await p.locator('.nx-menu').isVisible()))
  check('no errors on the way', errs.length === 0, errs); await b.close()
}
{
  const { b, ctx } = await open(390); await signIn(ctx); const p = await ctx.newPage(); await p.goto(BASE + '/dashboard?look=next'); await p.waitForSelector('.nx-tabs', { timeout: 60000 }); await p.waitForTimeout(2500)
  check('phone: five tabs, each at least 44 high', await p.evaluate(() => { const t = [...document.querySelectorAll('.nx-tabs > *')]; return t.length === 5 && t.every(e => e.getBoundingClientRect().height >= 44) }))
  check('phone: nothing covers the tabs', await p.evaluate(() => [...document.querySelectorAll('.nx-tabs > *')].every(e => { const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e.contains(x) })))
  check('phone: the menu button is at the top left, whole', await p.evaluate(() => { const r = document.querySelector('.nx-menu').getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.width >= 44 && r.height >= 44 && r.right < 80 }))
  check('phone: the page does not scroll sideways', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await p.locator('.nx-menu').tap(); await p.waitForTimeout(700); check('phone: the top button opens the menu', (await p.locator('#aria-mobile-nav .nx-rail').boundingBox()).x >= 0); await p.keyboard.press('Escape'); await p.waitForTimeout(700)
  await p.getByRole('button', { name: 'Open navigation' }).tap(); await p.waitForTimeout(700); check('phone: More opens the menu', (await p.locator('#aria-mobile-nav .nx-rail').boundingBox()).x >= 0)
  await p.locator('#aria-mobile-nav button', { hasText: 'Stock' }).tap(); await p.locator('#aria-mobile-nav a', { hasText: /^Inventory$/ }).tap(); await p.waitForURL('**/dashboard/inventory'); await p.waitForTimeout(800); check('phone: a link goes there and closes the menu', (await p.locator('#aria-mobile-nav').boundingBox()).x < 0)
  await p.getByRole('button', { name: 'Open navigation' }).tap(); await p.waitForTimeout(500); await p.locator('#aria-mobile-nav button', { hasText: 'Everything' }).tap(); await p.waitForTimeout(500); check('phone: Everything opens', await p.locator('.nx-all').isVisible()); await b.close()
}
console.log(bad ? `${bad} failed` : 'all good'); process.exit(bad ? 1 : 0)
