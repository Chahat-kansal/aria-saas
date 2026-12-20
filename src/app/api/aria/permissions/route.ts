export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { TOOL_CATALOGUE, allowedModes, defaultRoleMatrix, loadToolPermissions, permissionFrom, setToolPermission } from '@/lib/aria/permissions'
import { JOB_SKILLS } from '@/lib/aria/skills/registry'
import type { PermissionFlag } from '@/lib/pos/check-permission'

/**
 * PARITY-10 P4 — Aria's toolkit: each tool's state (Read freely / Ask me / Never), the roles that may have
 * Aria use it, and the job skills with the role each needs. OWNER ONLY: withBusinessContext resolves the
 * owner's own business server-side; no business id is accepted from the client.
 */
const PutBody = z.object({ tool: z.string(), mode: z.enum(['read', 'ask', 'never']) })

async function _GET(_req: Request, _context: unknown, { businessId }: BusinessContext) {
  let set
  try { set = await loadToolPermissions(businessId) } catch (e) {
    console.error('[aria/permissions] read failed:', (e as Error).message)
    return NextResponse.json({ error: 'Could not load your tool settings' }, { status: 500 })
  }
  const flags = [...new Set([...TOOL_CATALOGUE.map(t => t.roleFlag), ...JOB_SKILLS.map(s => s.roleFlag)].filter((f): f is PermissionFlag => !!f))]
  return NextResponse.json({
    saving_enabled: set.stored,
    tools: TOOL_CATALOGUE.map(t => {
      const p = permissionFrom(set, t.name)
      return { name: t.name, label: t.label, risk: t.risk, role_flag: t.roleFlag, mode: p.mode, source: p.source, default_mode: t.defaultMode, allowed: allowedModes(t.name) }
    }),
    skills: JOB_SKILLS.map(s => ({ id: s.id, slash: s.slash, name: s.name, icon: s.icon, role_flag: s.roleFlag, cost_tier: s.costTier })),
    roles: defaultRoleMatrix(flags),
  })
}

async function _PUT(req: Request, _context: unknown, { businessId, userId }: BusinessContext) {
  const parsed = await validateBody(req, PutBody)
  if ('error' in parsed) return parsed.error
  if (!TOOL_CATALOGUE.some(t => t.name === parsed.data.tool)) return NextResponse.json({ error: 'Unknown tool' }, { status: 400 })
  try {
    const r = await setToolPermission(businessId, userId, parsed.data.tool, parsed.data.mode)
    if (!r.ok) return NextResponse.json({ error: r.reason }, { status: r.status })
    return NextResponse.json({ ok: true, mode: r.mode })
  } catch (e) {
    console.error('[aria/permissions] write failed:', (e as Error).message)
    return NextResponse.json({ error: 'Could not save that setting' }, { status: 500 })
  }
}

export const GET = withBusinessContext('aria/permissions', _GET)
export const PUT = withBusinessContext('aria/permissions', _PUT)
