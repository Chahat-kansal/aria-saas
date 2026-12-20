import { CONNECTORS, missingEnv, type ConnectorDef, type ToolAccess } from './catalog'
import { effectiveMode, MODE_LABEL, type PermissionMode } from './permissions'
import { customToolsOf } from './custom-tools'
import type { ConnectionRow } from './vault'

/**
 * PARITY-11 P1 — what the Settings › Connections page shows, built from the catalog + this business's
 * connection rows (safe columns only) + which env NAMES are set. Pure, so the page's honesty rules are
 * unit-tested: a connector with missing app credentials says "needs setup", a partner-only API says
 * so, nothing secret is ever in a card.
 */

export type CardState = 'connected' | 'not_connected' | 'needs_setup' | 'partner_only' | 'expired' | 'error'

export interface CardTool { name: string; label: string; access: ToolAccess; mode: PermissionMode; mode_label: string; can_always: boolean; description: string }

export interface ConnectorCard {
  key: string
  integration_key: string
  name: string
  category: ConnectorDef['category']
  blurb: string
  trust: ConnectorDef['trust']
  state: CardState
  state_text: string
  reads: string[]
  does: string[]
  account: string | null
  connected_since: string | null
  /** For connectors whose connect/disconnect flow already lives elsewhere. */
  manage_href: string | null
  can_connect: boolean
  tools: CardTool[]
}

function toolsFor(def: ConnectorDef, row: ConnectionRow | undefined): CardTool[] {
  const list = def.connect.kind === 'custom_mcp' && row ? customToolsOf(row) : def.tools
  const trust = def.trust
  return list.map(t => {
    const mode = effectiveMode(t, trust, row?.config)
    return { name: t.name, label: t.label, access: t.access, mode, mode_label: MODE_LABEL[mode], can_always: t.access === 'read', description: t.description }
  })
}

export function buildCards(rows: ConnectionRow[], extra: { shopifyConnected?: boolean; shopifyStore?: string | null } = {}, env: Record<string, string | undefined> = process.env): ConnectorCard[] {
  const cards: ConnectorCard[] = []
  for (const def of CONNECTORS) {
    if (def.connect.kind === 'custom_mcp') {
      const customs = rows.filter(r => r.integration_key.startsWith('mcp_custom_') && r.status === 'connected')
      for (const row of customs) cards.push(card(def, row, env, extra))
      // The "add one" card is always present.
      cards.push({ ...card(def, undefined, env, extra), state: 'not_connected', state_text: 'Add a server by URL' })
      continue
    }
    cards.push(card(def, rows.find(r => r.integration_key === def.integrationKey), env, extra))
  }
  return cards
}

function card(def: ConnectorDef, row: ConnectionRow | undefined, env: Record<string, string | undefined>, extra: { shopifyConnected?: boolean; shopifyStore?: string | null }): ConnectorCard {
  const missing = missingEnv(def, env)
  const connected = def.key === 'shopify' ? !!extra.shopifyConnected : row?.status === 'connected'
  let state: CardState
  let state_text: string
  if (def.connect.kind === 'partner') { state = 'partner_only'; state_text = 'Partner access required' }
  else if (connected) { state = 'connected'; state_text = 'Connected' }
  else if (row?.status === 'token_expired') { state = 'expired'; state_text = 'Sign-in expired — reconnect' }
  else if (row?.status === 'error') { state = 'error'; state_text = 'Needs attention — reconnect' }
  else if (missing.length > 0) { state = 'needs_setup'; state_text = 'Needs setup' }
  else { state = 'not_connected'; state_text = 'Not connected' }
  const isCustomRow = def.connect.kind === 'custom_mcp' && !!row
  return {
    key: def.key,
    integration_key: isCustomRow ? row!.integration_key : def.integrationKey,
    name: isCustomRow ? String(row!.config?.label ?? row!.external_account_name ?? def.name) : def.name,
    category: def.category, blurb: isCustomRow ? `${String(row!.config?.url ?? '')} — external, not checked by Aria` : def.blurb,
    trust: def.trust, state, state_text,
    reads: def.reads, does: def.does,
    account: def.key === 'shopify' ? (extra.shopifyStore ?? null) : (row?.external_account_name ?? null),
    connected_since: connected ? (row?.vault_saved_at ?? row?.last_sync_at ?? null) : null,
    manage_href: def.connect.kind === 'existing' ? def.connect.href : null,
    can_connect: state !== 'partner_only' && state !== 'needs_setup' && def.connect.kind !== 'existing',
    tools: connected ? toolsFor(def, row) : def.connect.kind === 'custom_mcp' ? [] : toolsFor(def, undefined),
  }
}
