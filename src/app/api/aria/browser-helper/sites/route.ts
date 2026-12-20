export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { resolveMembership } from '@/lib/access/membership'
import { hasValidStepUp, stepUpRequired } from '@/lib/auth/step-up'
import { logAuditEvent } from '@/lib/audit'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readCapabilitySettings } from '@/lib/aria/capabilities'
import { resolveBrowserProvider } from '@/lib/browser-helper/providers'
import { listSites, removeSite, saveSite } from '@/lib/browser-helper/sites'
import { normaliseSiteDomain, siteKey, type SiteConfig } from '@/lib/browser-helper/guard'
import { patchConnectionConfig } from '@/lib/connectors/vault'

/**
 * PARITY-14+15 P3 (L3, L4) — supplier websites for the cart-fill helper.
 *   GET    → { provider, enabled, sites[] } (no username in full, never a password)
 *   POST   { domain, label, login_url, search_url, cart_url, username, password?, selectors?, permission }
 *          OWNER-ONLY. Saving a password needs step-up; the password goes straight into the vault.
 *   DELETE ?domain= — removes the site's password from the vault (row kept as revoked). Owner-only.
 * The password is never echoed, logged or stored in a column (L3 secure credential form).
 */
const NO_STORE = { 'Cache-Control': 'private, no-store' }
// WALL 11 — schema first; validateSiteConfig then checks every address against the site's own domain.
const SiteBody = z.object({
  domain: z.string().max(253),
  label: z.string().max(200).optional(),
  login_url: z.string().max(2000).optional(),
  search_url: z.string().max(2000).optional(),
  cart_url: z.string().max(2000).optional(),
  username: z.string().max(200).optional(),
  password: z.string().max(500).optional(),
  permission: z.enum(['allow', 'never']).optional(),
  permission_only: z.boolean().optional(),
  selectors: z.record(z.string(), z.string()).optional(),
}).passthrough()

async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  try {
    const [sites, caps] = await Promise.all([listSites(businessId), readCapabilitySettings(businessId)])
    return NextResponse.json({ provider: resolveBrowserProvider(), enabled: caps.capabilities.browser_helper, sites }, { headers: NO_STORE })
  } catch (e) {
    console.error('[browser-helper/sites]', (e as Error).message)
    return NextResponse.json({ error: 'Supplier websites could not be read.' }, { status: 503, headers: NO_STORE })
  }
}

async function _POST(req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const m = await resolveMembership(userId, businessId)
  if (!m?.is_owner) return NextResponse.json({ error: 'Only the business owner can set up supplier websites.' }, { status: 403, headers: NO_STORE })
  const parsed = await validateBody(req, SiteBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data as unknown as Partial<SiteConfig> & { password?: unknown; permission_only?: unknown }
  // L4 — change only a site's permission (Allow / Never). Nothing else about the site changes.
  if (body.permission_only === true) {
    const domain = normaliseSiteDomain(String(body.domain ?? ''))
    if (!domain || (body.permission !== 'allow' && body.permission !== 'never')) return NextResponse.json({ error: 'domain and permission (allow|never) required' }, { status: 400, headers: NO_STORE })
    try {
      await patchConnectionConfig(businessId, siteKey(domain), { permission: body.permission })
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message === 'not connected' ? 'That website is not set up.' : 'Not saved. Try again.' }, { status: 400, headers: NO_STORE })
    }
    const { error } = await logAuditEvent(supabaseAdmin, { businessId, userId, action: 'settings.supplier_site_permission', resourceType: 'supplier_site', resourceId: domain, request: req, metadata: { permission: body.permission } })
    if (error) console.error('[browser-helper/sites] audit failed:', error)
    return NextResponse.json({ ok: true, domain, permission: body.permission }, { headers: NO_STORE })
  }
  const password = typeof body.password === 'string' && body.password.length > 0 ? body.password.slice(0, 500) : null
  if (password && !hasValidStepUp(req, userId)) return stepUpRequired()
  delete body.password
  try {
    const site = await saveSite(businessId, body, password)
    const { error } = await logAuditEvent(supabaseAdmin, {
      businessId, userId, action: 'settings.supplier_site_saved', resourceType: 'supplier_site', resourceId: site.domain, request: req,
      metadata: { domain: site.domain, permission: site.permission, password_changed: !!password },
    })
    if (error) console.error('[browser-helper/sites] audit failed:', error)
    return NextResponse.json({ ok: true, domain: site.domain, permission: site.permission }, { headers: NO_STORE })
  } catch (e) {
    // validateSiteConfig's messages are owner-readable; a vault error is not echoed in detail.
    const msg = (e as Error).message
    return NextResponse.json({ error: /vault/i.test(msg) ? 'The password could not be saved securely. Try again.' : msg }, { status: 400, headers: NO_STORE })
  }
}

async function _DELETE(req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const m = await resolveMembership(userId, businessId)
  if (!m?.is_owner) return NextResponse.json({ error: 'Only the business owner can remove supplier websites.' }, { status: 403, headers: NO_STORE })
  const domain = normaliseSiteDomain(new URL(req.url).searchParams.get('domain') ?? '')
  if (!domain) return NextResponse.json({ error: 'domain required' }, { status: 400, headers: NO_STORE })
  try {
    await removeSite(businessId, domain)
    return NextResponse.json({ ok: true }, { headers: NO_STORE })
  } catch (e) {
    console.error('[browser-helper/sites] remove failed:', (e as Error).message)
    return NextResponse.json({ error: 'Could not remove it. Try again.' }, { status: 500, headers: NO_STORE })
  }
}

export const GET = withBusinessContext('aria/browser-helper/sites', _GET)
export const POST = withBusinessContext('aria/browser-helper/sites', _POST)
export const DELETE = withBusinessContext('aria/browser-helper/sites', _DELETE)
