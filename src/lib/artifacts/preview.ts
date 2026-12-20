// BRAIN-8 P3 — preview isolation for the Ask artifact card. Pure; client-safe.
//
// Documents render in an iframe with an empty sandbox (no scripts at all). Interactive pages may run
// scripts but are NOT given the same-origin token (opaque origin: no cookies, no parent access), and
// they get this CSP as the first thing in <head>, which blocks every network request.

export const NO_NETWORK_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'"

export function lockPreviewHtml(html: string, interactive: boolean): string {
  if (!interactive) return html
  const meta = '<meta http-equiv="Content-Security-Policy" content="' + NO_NETWORK_CSP + '">'
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + meta) : meta + html
}
