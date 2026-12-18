// LIVE-REPAIR-5 B15 — /api/pos/suppliers/integrations returns raw pos_oauth_integrations rows
// (integration_key, external_account_id, external_account_name, config.{contact_email,…}); the page
// matched on `supplier_key`, which no row has, so a connected supplier never showed as connected
// and Disconnect/edit never found it. This maps a row to the shape the page reads.

export type IntegrationRow = {
  id: string
  integration_key?: string | null
  supplier_key?: string | null
  status: string
  external_account_id?: string | null
  external_account_name?: string | null
  config?: { contact_email?: string | null; contact_phone?: string | null; notes?: string | null } | null
}

export type PageIntegration = {
  id: string
  supplier_key: string
  account_number: string | null
  contact_email: string
  contact_name: string | null
  contact_phone: string | null
  notes: string | null
  status: string
}

export function toIntegration(r: IntegrationRow): PageIntegration {
  return {
    id: r.id,
    supplier_key: r.supplier_key ?? r.integration_key ?? '',
    account_number: r.external_account_id ?? null,
    contact_email: r.config?.contact_email ?? '',
    contact_name: r.external_account_name ?? null,
    contact_phone: r.config?.contact_phone ?? null,
    notes: r.config?.notes ?? null,
    status: r.status,
  }
}
