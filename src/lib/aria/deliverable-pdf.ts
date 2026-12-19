import { supabaseAdmin } from '@/lib/supabase-admin'

// OUTPUT-URGENT-1 ITEM 1 (19 Dec 2026) — deliverable PDFs are PRIVATE.
//
// Before: every PDF was uploaded to Vercel Blob with PUBLIC access, so anyone holding the URL
// could read a business's figures. Now new PDFs go to the existing PRIVATE Supabase Storage bucket
// `reports` (public=false, application/pdf allowed — read live from storage.buckets, the same bucket
// aria-tools.ts already uploads to with the service role), and `pdf_url` holds an APP route, not a
// storage URL. That route (/api/aria/deliverable-pdf/[id]) checks the signed-in owner and only then
// redirects to a 60-second signed URL.
//
// Why not Vercel Blob private access: verified live 19 Dec 2026 against vercel.com/docs/vercel-blob/
// private-storage — it needs a separately-created PRIVATE Blob store and `@vercel/blob` >= 2.3; this
// repo pins ^0.23.4 and its store is public. Both are infra/dependency changes outside this item.
//
// LEGACY ROWS: rows exported before this change still carry a public blob URL. They are left exactly
// as they are (no move, no delete — deletion is PARK under RULE 20) so links already sent keep
// working; the owner route redirects to them unchanged.

export const DELIVERABLE_PDF_BUCKET = 'reports'
export const DELIVERABLE_PDF_SIGNED_TTL_SECONDS = 60

export function deliverablePdfStoragePath(businessId: string, outputId: string): string {
  return 'deliverables/' + businessId + '/' + outputId + '.pdf'
}

/** The stable, owner-checked link stored in pdf_url and returned to the browser. */
export function deliverablePdfAppPath(outputId: string): string {
  return '/api/aria/deliverable-pdf/' + encodeURIComponent(outputId)
}

/** True for a pdf_url written before OUTPUT-URGENT-1 (an absolute public blob URL). */
export function isLegacyPublicPdfUrl(url: string | null | undefined): boolean {
  return typeof url === 'string' && /^https?:\/\//i.test(url)
}

/** Same resolution the export route has always used: the active business, else the owned one. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function resolveDeliverableBusinessId(supabase: any, userId: string): Promise<string | null> {
  // RULE 7 — a failed lookup is an error, never "no business".
  const { data: active, error: activeErr } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (activeErr) throw new Error('Could not resolve business: ' + activeErr.message)
  if (active?.business_id) return active.business_id as string
  const { data, error } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  if (error) throw new Error('Could not resolve business: ' + error.message)
  return data?.id ?? null
}

async function renderPdf(html: string): Promise<Buffer> {
  const chromium = (await import('@sparticuz/chromium')).default
  const puppeteer = (await import('puppeteer-core')).default

  const browser = await puppeteer.launch({
    args: chromium.args,
    executablePath: await chromium.executablePath(),
    headless: true,
    defaultViewport: { width: 900, height: 1200 },
  })

  try {
    const page = await browser.newPage()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.setContent(html, { waitUntil: 'networkidle0' as any })
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '16mm', bottom: '16mm', left: '12mm', right: '12mm' },
    })
    return Buffer.from(pdf)
  } finally {
    await browser.close()
  }
}

export async function exportDeliverablePdf(outputId: string, businessId: string): Promise<string> {
  const { data: output, error: readErr } = await supabaseAdmin
    .from('aria_task_outputs')
    .select('id, title, render_html, pdf_url, business_id, status')
    .eq('id', outputId)
    .eq('business_id', businessId)
    .maybeSingle()

  if (readErr) throw new Error('Could not read deliverable: ' + readErr.message)
  if (!output) throw new Error('Deliverable not found or access denied')
  // OUTPUT-URGENT-1 ITEM 3 — a failed deliverable is never printed as if it were a finished document.
  if (output.status !== 'ready') {
    throw new Error('This deliverable could not be produced, so there is no PDF to export')
  }

  // Idempotent — return the existing link if already exported (legacy public URL or app path).
  if (output.pdf_url) return output.pdf_url as string

  const html = (output.render_html as string | null) ?? '<html><body><p>No content</p></body></html>'
  const pdfBuffer = await renderPdf(html)

  const path = deliverablePdfStoragePath(businessId, outputId)
  const { error: upErr } = await supabaseAdmin.storage
    .from(DELIVERABLE_PDF_BUCKET)
    .upload(path, pdfBuffer, { contentType: 'application/pdf', upsert: true })
  if (upErr) throw new Error('PDF storage failed: ' + upErr.message)

  const appPath = deliverablePdfAppPath(outputId)
  const { error: updErr } = await supabaseAdmin
    .from('aria_task_outputs')
    .update({ pdf_url: appPath })
    .eq('id', outputId)
    .eq('business_id', businessId)
  if (updErr) throw new Error('Could not record the PDF: ' + updErr.message)

  return appPath
}

/**
 * Short-lived link to the PDF bytes, for a caller that has ALREADY checked ownership.
 * Legacy rows return their original public URL unchanged.
 */
export async function signDeliverablePdfUrl(outputId: string, businessId: string): Promise<string | null> {
  const { data: output, error } = await supabaseAdmin
    .from('aria_task_outputs')
    .select('id, pdf_url')
    .eq('id', outputId)
    .eq('business_id', businessId)
    .maybeSingle()
  if (error) throw new Error('Could not read deliverable: ' + error.message)
  if (!output?.pdf_url) return null
  if (isLegacyPublicPdfUrl(output.pdf_url as string)) return output.pdf_url as string

  const { data: signed, error: signErr } = await supabaseAdmin.storage
    .from(DELIVERABLE_PDF_BUCKET)
    .createSignedUrl(deliverablePdfStoragePath(businessId, outputId), DELIVERABLE_PDF_SIGNED_TTL_SECONDS)
  if (signErr) throw new Error('Could not sign PDF link: ' + signErr.message)
  return signed?.signedUrl ?? null
}

/** The PDF bytes, server-side (the scheduled-report email attaches them). */
export async function readDeliverablePdf(outputId: string, businessId: string): Promise<Buffer> {
  const url = await exportDeliverablePdf(outputId, businessId)
  if (isLegacyPublicPdfUrl(url)) {
    const res = await fetch(url)
    if (!res.ok) throw new Error('PDF fetch failed: HTTP ' + res.status)
    return Buffer.from(await res.arrayBuffer())
  }
  const { data, error } = await supabaseAdmin.storage
    .from(DELIVERABLE_PDF_BUCKET)
    .download(deliverablePdfStoragePath(businessId, outputId))
  if (error || !data) throw new Error('PDF download failed: ' + (error?.message ?? 'no data'))
  return Buffer.from(await data.arrayBuffer())
}
