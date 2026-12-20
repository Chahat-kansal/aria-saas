/**
 * PARITY-14+15 P2 (P7) — "IS MY BUSINESS SAFE?" One page, built from what Aria already records.
 * Reads only; changes nothing about sign-in (RULE 13). Every check is ok / attention / unknown — a
 * failed read is UNKNOWN, never a green tick.
 *
 * Pure: the route gathers the facts, this turns them into the checks the page shows.
 */
export type CheckStatus = 'ok' | 'attention' | 'unknown'

export interface SecurityFacts {
  mfaVerifiedFactors: number | null
  /** Devices: live sessions when the sessions RPC exists, else devices seen in 90 days. */
  devices: { count: number; source: 'sessions' | 'sightings' } | null
  recentSignIns: Array<{ device: string; location: string | null; when: string | null; current: boolean }> | null
  team: Array<{ role: string }> | null
  connectedApps: Array<{ name: string; status: string }> | null
  liveShareLinks: number | null
  recentExports30d: number | null
  capabilities: Record<string, boolean> | null
}

export interface SecurityCheck { id: string; title: string; status: CheckStatus; detail: string; fix?: { label: string; href: string } }

const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many)

export function buildSecurityChecks(f: SecurityFacts): SecurityCheck[] {
  const out: SecurityCheck[] = []
  out.push(f.mfaVerifiedFactors === null
    ? { id: 'mfa', title: 'Two-step sign-in', status: 'unknown', detail: 'Couldn’t check your two-step sign-in just now.' }
    : f.mfaVerifiedFactors > 0
      ? { id: 'mfa', title: 'Two-step sign-in', status: 'ok', detail: 'On — a stolen password alone can’t get into your account.' }
      : { id: 'mfa', title: 'Two-step sign-in', status: 'attention', detail: 'Off. Turn it on so a stolen password alone can’t open your business, your customers or your money.', fix: { label: 'Turn on two-step sign-in', href: '/profile' } })

  if (f.devices === null) out.push({ id: 'devices', title: 'Signed-in devices', status: 'unknown', detail: 'Couldn’t read your devices just now.' })
  else out.push({
    id: 'devices', title: 'Signed-in devices',
    status: f.devices.count > 3 ? 'attention' : 'ok',
    detail: (f.devices.source === 'sessions' ? plural(f.devices.count, 'device') + ' signed in now.' : plural(f.devices.count, 'device') + ' seen on your account in the last 90 days.')
      + (f.devices.count > 3 ? ' If you don’t recognise one, sign out everywhere else.' : ''),
    fix: { label: 'See devices', href: '/profile/devices' },
  })

  if (f.team === null) out.push({ id: 'team', title: 'People with access', status: 'unknown', detail: 'Couldn’t read who has access just now.' })
  else {
    const managers = f.team.filter(t => t.role === 'manager' || t.role === 'owner').length
    out.push({ id: 'team', title: 'People with access', status: 'ok', detail: f.team.length === 0 ? 'Only you.' : 'You, plus ' + plural(f.team.length, 'team login') + (managers ? ' (' + plural(managers, 'manager') + ')' : '') + '. Managers can never approve money.', fix: { label: 'Manage team', href: '/dashboard/staff' } })
  }

  if (f.connectedApps === null) out.push({ id: 'apps', title: 'Connected services', status: 'unknown', detail: 'Couldn’t read your connections just now.' })
  else {
    const broken = f.connectedApps.filter(a => a.status !== 'connected')
    out.push({
      id: 'apps', title: 'Connected services', status: broken.length ? 'attention' : 'ok',
      detail: f.connectedApps.length === 0 ? 'None connected.' : f.connectedApps.filter(a => a.status === 'connected').map(a => a.name).join(', ') + (broken.length ? '. Needs reconnecting: ' + broken.map(a => a.name).join(', ') + '.' : '. Their keys are locked in the vault — never shown to Aria or anyone.'),
      fix: { label: 'Connections', href: '/dashboard/settings/connections' },
    })
  }

  out.push(f.liveShareLinks === null
    ? { id: 'shares', title: 'Share links', status: 'unknown', detail: 'Couldn’t count your share links just now.' }
    : { id: 'shares', title: 'Share links', status: f.liveShareLinks > 10 ? 'attention' : 'ok', detail: f.liveShareLinks === 0 ? 'No live links.' : plural(f.liveShareLinks, 'link') + ' can still be opened. Revoke any you no longer need.', fix: { label: 'Share links', href: '/dashboard/settings/sharing' } })

  out.push(f.recentExports30d === null
    ? { id: 'exports', title: 'Data exports', status: 'unknown', detail: 'Couldn’t read recent exports.' }
    : { id: 'exports', title: 'Data exports', status: 'ok', detail: f.recentExports30d === 0 ? 'No customer or staff data exported in 30 days.' : plural(f.recentExports30d, 'export') + ' of customer or staff data in 30 days — each is in your activity log.', fix: { label: 'Activity log', href: '/dashboard/settings/audit-log' } })

  if (f.capabilities) {
    const on = Object.entries(f.capabilities).filter(([, v]) => v).map(([k]) => k)
    out.push({ id: 'capabilities', title: 'What Aria may do', status: 'ok', detail: f.capabilities.browser_helper ? 'The supplier website helper is ON — it stops before checkout every time.' : on.length + ' of ' + Object.keys(f.capabilities).length + ' capabilities on. Supplier website helper off.', fix: { label: 'Aria capabilities', href: '/dashboard/settings/capabilities' } })
  } else out.push({ id: 'capabilities', title: 'What Aria may do', status: 'unknown', detail: 'Couldn’t read your capability switches.' })

  return out
}

export function overallStatus(checks: SecurityCheck[]): CheckStatus {
  if (checks.some(c => c.status === 'attention')) return 'attention'
  if (checks.some(c => c.status === 'unknown')) return 'unknown'
  return 'ok'
}
