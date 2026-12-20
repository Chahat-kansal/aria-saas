import type { ConnectorTool } from './catalog'

/**
 * PARITY-11 P2 — PER-TOOL PERMISSIONS (I3's connector slice).
 *
 *   always — "Always allow": Aria may use it without asking. READS ONLY.
 *   ask    — "Ask each time": every use becomes a proposal the owner approves first.
 *   never  — "Never": refused, nothing reaches the service.
 *
 * A WRITE can never be "always": anything that sends, posts, files or changes something outside Aria
 * is always a proposal (common brief: "Main Aria never acts on its own"; G4 TRUST-LADDER). A request
 * to set a write to "always" is stored as "ask". Defaults: reads of a verified connector → always;
 * everything from an external-unverified (custom MCP) server → ask, reads included.
 *
 * Stored per connection in pos_oauth_integrations.config.tool_permissions (no new schema).
 */

export type PermissionMode = 'always' | 'ask' | 'never'
export const PERMISSION_MODES: PermissionMode[] = ['always', 'ask', 'never']

export const MODE_LABEL: Record<PermissionMode, string> = {
  always: 'Always allow',
  ask: 'Ask each time',
  never: 'Never',
}

export function isPermissionMode(v: unknown): v is PermissionMode {
  return v === 'always' || v === 'ask' || v === 'never'
}

export function defaultMode(tool: Pick<ConnectorTool, 'access'>, trust: 'verified' | 'external_unverified'): PermissionMode {
  if (tool.access === 'write') return 'ask'
  return trust === 'verified' ? 'always' : 'ask'
}

/** What may actually be stored: a write is clamped to at most "ask". */
export function clampMode(tool: Pick<ConnectorTool, 'access'>, requested: PermissionMode): PermissionMode {
  if (tool.access === 'write' && requested === 'always') return 'ask'
  return requested
}

export function effectiveMode(
  tool: Pick<ConnectorTool, 'name' | 'access'>,
  trust: 'verified' | 'external_unverified',
  config: Record<string, unknown> | null | undefined,
): PermissionMode {
  const stored = (config?.tool_permissions as Record<string, unknown> | undefined)?.[tool.name]
  const mode = isPermissionMode(stored) ? stored : defaultMode(tool, trust)
  return clampMode(tool, mode)
}
