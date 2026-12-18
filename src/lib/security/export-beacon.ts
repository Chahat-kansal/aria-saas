// SCAM-FIX-1 P5 — the ONE browser-side reporter for CSVs built in the page (they never pass through
// a server route, so the export alarm — src/lib/security/export-watch.ts — would not see them).
// Posts to /api/security/export-seen, which checks membership and records the export for the owner
// (large or outside trading hours → one owner card). Fire-and-forget: the download never waits on it.
// Row counts are client-reported and recorded as such (metadata.client_reported).

export type BeaconKind = 'customers' | 'staff'

export function reportBrowserExport(entry: { kind: BeaconKind; rowCount: number; source: string; businessId?: string | null }): void {
  try {
    void fetch('/api/security/export-seen', {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(entry.businessId ? { business_id: entry.businessId } : {}),
        kind: entry.kind,
        row_count: Math.max(0, Math.floor(Number(entry.rowCount) || 0)),
        source: entry.source,
      }),
    }).catch(e => console.warn('[export-beacon] not recorded (non-fatal):', e))
  } catch (e) { console.warn('[export-beacon] not recorded (non-fatal):', e) }
}
