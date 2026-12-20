import type { ConnectorTool } from './catalog'
import type { McpToolInfo } from './mcp-client'
import type { ConnectionRow } from './vault'

/**
 * PARITY-11 P1 — a custom MCP server's tools, as connector tools. Listed from the server at connect
 * time (stored in config.tools). A tool the server did not mark readOnlyHint:true is a WRITE, so it
 * can only ever be proposed, never run unasked.
 */
/** Custom MCP tool names: mcp__<slug>__<remote tool>. */
export function customToolName(slug: string, remote: string): string { return `mcp__${slug}__${remote}` }

export function customToolsOf(conn: ConnectionRow): ConnectorTool[] {
  const slug = conn.integration_key.replace(/^mcp_custom_/, '')
  const tools = (conn.config?.tools as McpToolInfo[] | undefined) ?? []
  return tools.map(t => ({
    name: customToolName(slug, t.name), connector: 'custom_mcp', access: t.read_only ? 'read' : 'write',
    label: t.name, description: t.description, domain: 'growth',
    input_schema: { type: 'object', properties: ((t.input_schema as { properties?: Record<string, unknown> }).properties ?? {}), required: (t.input_schema as { required?: string[] }).required },
  }))
}

