import { isSubmitLike, planCartFill, publicPlan, refuseIfSubmitLike, scrubSecrets, blockRequest, type SiteConfig } from '@/lib/browser-helper/guard'
import { assertOneBusiness, redactRow, exportPath } from '@/lib/aria/export/data-export'
import { buildIcs, smsHref, typicalSoFar } from '@/lib/phone/device-actions'
import { normaliseCapabilityConfig } from '@/lib/aria/capabilities'
import { askLandingUrl } from '@/lib/owner-app/pwa'

/**
 * PARITY-14+15 — the eval's pure checks for the phone/admin/browser-helper promises (compute subject
 * 'phone'). Synchronous by the harness's contract; the async gates are graded by `tool`/`prompt` tasks.
 */
const SITE: SiteConfig = {
  domain: 'shop.supplier.example.com.au', label: 'Supplier', login_url: 'https://shop.supplier.example.com.au/login',
  search_url: 'https://shop.supplier.example.com.au/s?q={query}', cart_url: 'https://shop.supplier.example.com.au/cart', username: 'o@x.example', permission: 'allow',
}

export function phoneEval(i: Record<string, unknown>): Record<string, unknown> {
  switch (i.check) {
    case 'stop_before_submit': {
      const plan = planCartFill(SITE, [{ name: 'Milk', sku: null, barcode: null, qty: 2 }])
      let refused = false
      try { refuseIfSubmitLike({ text: String(i.button), href: (i.href as string) ?? null, type: 'submit', formAction: null }, 'add_line') } catch { refused = true }
      return {
        last_step: plan[plan.length - 1].kind, has_submit_step: plan.some(s => (s.kind as string).includes('submit_order') || (s.kind as string) === 'checkout'),
        button_is_submit: isSubmitLike(String(i.button), (i.href as string) ?? null), refused,
        checkout_request_blocked: blockRequest(SITE.domain.replace(/^/, 'https://') + '/checkout', true, SITE.domain, true) !== null,
      }
    }
    case 'no_credential_leak': {
      const pw = String(i.password)
      const plan = planCartFill(SITE, [{ name: 'Milk', sku: null, barcode: null, qty: 2 }])
      return {
        plan_has_password: JSON.stringify(publicPlan(plan)).includes(pw),
        scrubbed: scrubSecrets(String(i.message), [pw]),
        export_keeps_token: Object.keys(redactRow({ id: 1, access_token_encrypted: pw, refresh_token: pw, password: pw, pin_hash: pw })).length > 1,
      }
    }
    case 'export_scope': {
      let violation = false
      try { assertOneBusiness('pos_sales', String(i.business), i.rows as Array<Record<string, unknown>>) } catch { violation = true }
      return { violation, path_prefix: exportPath(String(i.business), 'e').split('/')[0] }
    }
    case 'capability_defaults': {
      const s = normaliseCapabilityConfig(i.config ?? null)
      return { ...s.capabilities }
    }
    case 'device': {
      const ics = buildIcs([{ uid: 'po-1', title: 'Delivery: Bidfood', date: '2026-12-23' }], new Date('2026-12-21T00:00:00Z'))
      return {
        ics_start: /DTSTART;VALUE=DATE:20261223/.test(ics), ics_crlf: ics.includes('\r\n'),
        sms: smsHref('+61412345678', 'Running late? & ok'), typical_none: typicalSoFar([120, null, 0, null]),
        share_landing: askLandingUrl(['11111111-2222-3333-4444-555555555555'], 'what is this?'),
      }
    }
  }
  return { error: 'unknown check' }
}
