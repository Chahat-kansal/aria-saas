export const dynamic = 'force-dynamic';
export const maxDuration = 300;

import { NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/auth/cron';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { crawlSite } from '@/lib/seo/crawler';
import { analyzePage, computeHealthScore, crossPageIssues, fixState } from '@/lib/seo/audit';
import { allRows } from '@/lib/pos/read-all';

// Cap businesses per run so we stay under maxDuration
const BIZ_CAP = 5;

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  // Load businesses with a non-empty website, ordered by oldest-audited first
  // M209 — "oldest first" was only said: with no order, the same five shops were crawled every time and the sixth never was.
  const [sites, audits] = await Promise.all([
    allRows<{ id: string; website: string; name: string | null }>(supabaseAdmin.from('businesses').select('id, website, name').not('website', 'is', null).neq('website', '').eq('is_active', true).order('id')),
    allRows<{ id: string; business_id: string; started_at: string | null }>(supabaseAdmin.from('seo_audits').select('id, business_id, started_at').order('id')),
  ]);
  if (sites.error || audits.error) return NextResponse.json({ ok: false, error: (sites.error ?? audits.error)!.message }, { status: 500 });
  const last = new Map<string, string>();
  for (const a of audits.data ?? []) if ((a.started_at ?? '') > (last.get(a.business_id) ?? '')) last.set(a.business_id, a.started_at!);
  const businesses = (sites.data ?? []).sort((a, b) => (last.get(a.id) ?? '').localeCompare(last.get(b.id) ?? '')).slice(0, BIZ_CAP);

  if (!businesses || businesses.length === 0) {
    return NextResponse.json({ ok: true, businesses_processed: 0 });
  }

  let businesses_processed = 0;

  for (const biz of businesses) {
    // Insert running audit row
    const { data: auditRow } = await supabaseAdmin
      .from('seo_audits')
      .insert({
        business_id: biz.id,
        status: 'running',
        started_at: new Date().toISOString(),
        pages_crawled: 0,
        issues_found: 0,
        issues_fixed: 0,
        health_score: 0,
      })
      .select('id')
      .single();

    const auditId = auditRow?.id as string | undefined;
    if (!auditId) continue;

    try {
      // Crawl the site
      const { pages } = await crawlSite(biz.website as string);

      // Insert seo_pages rows
      if (pages.length > 0) {
        await supabaseAdmin.from('seo_pages').insert(
          pages.map(p => ({
            business_id: biz.id,
            audit_id: auditId,
            url: p.url,
            http_status: p.httpStatus,
            title: p.title,
            title_length: p.title?.length ?? 0,
            meta_description: p.metaDescription,
            meta_description_length: p.metaDescription?.length ?? 0,
            h1_count: p.h1s.length,
            word_count: p.wordCount,
            images_total: p.images.length,
            images_missing_alt: p.images.filter(i => !i.hasAlt).length,
            has_schema: p.hasJsonLd,
            load_ms: p.responseTimeMs,
            page_size_kb: p.pageSizeKb,
            depth: p.depth,
            parent_url: p.parentUrl,
            crawled_at: new Date().toISOString(),
          }))
        );
      }

      // Collect all issues from all pages
      const allIssues = [...pages.flatMap(page => analyzePage(page)), ...crossPageIssues(pages)];
      const read = new Map(pages.map(p => [p.url, p]));

      // VERIFY LOOP: check applied issues
      const { data: appliedIssues } = await supabaseAdmin
        .from('seo_issues')
        .select('id, issue_type, page_url')
        .eq('business_id', biz.id)
        .eq('state', 'applied');

      let issuesFixed = 0;
      for (const applied of appliedIssues ?? []) {
        // M209 — only a page that was read can show a fix. A site that was down, or a page past the crawl's limit, used to verify everything on it.
        const page = read.get(applied.page_url as string) ?? null;
        const twice = String(applied.issue_type).startsWith('duplicate_') && !!page && page.isHtml && page.httpStatus > 0 && page.httpStatus < 400;
        const fixed = twice ? !allIssues.some(i => i.issue_type === applied.issue_type && i.page_url === applied.page_url) : fixState(String(applied.issue_type), page) === 'fixed';
        if (fixed) {
          const { error: fixErr } = await supabaseAdmin
            .from('seo_issues')
            .update({ state: 'verified', verified_at: new Date().toISOString() })
            .eq('id', applied.id);
          if (fixErr) { console.error('[seo-crawl] not saved:', fixErr.message); continue; }
          issuesFixed++;
        }
      }

      // Skip what the owner says they have fixed and we have not checked yet. M209 — one that was verified and has come back is a new problem, and is said again.
      const { data: existingIssues } = await supabaseAdmin
        .from('seo_issues')
        .select('issue_type, page_url')
        .eq('business_id', biz.id)
        .eq('state', 'applied');

      const skipSet = new Set(
        (existingIssues ?? []).map(i => i.issue_type + '|' + i.page_url)
      );

      const toInsert = allIssues.filter(
        i => !skipSet.has(i.issue_type + '|' + i.page_url)
      );

      if (toInsert.length > 0) {
        await supabaseAdmin.from('seo_issues').insert(
          toInsert.map(i => ({
            business_id: biz.id,
            audit_id: auditId,
            page_url: i.page_url,
            issue_type: i.issue_type,
            severity: i.severity,
            title: i.title,
            detail: i.detail,
            suggested_fix: null,
            fix_format: null,
            state: 'open',
          }))
        );
      }

      const healthScore = computeHealthScore(allIssues);

      await supabaseAdmin
        .from('seo_audits')
        .update({
          status: 'complete',
          finished_at: new Date().toISOString(),
          pages_crawled: pages.length,
          issues_found: toInsert.length,
          issues_fixed: issuesFixed,
          health_score: healthScore,
        })
        .eq('id', auditId);

      console.log(`[seo-crawl] ${biz.website}: ${pages.length} pages, ${toInsert.length} issues, score ${healthScore}`);
      businesses_processed++;
    } catch (e) {
      await supabaseAdmin
        .from('seo_audits')
        .update({
          status: 'failed',
          error_detail: String(e).slice(0, 300),
          finished_at: new Date().toISOString(),
        })
        .eq('id', auditId);
      console.log(`[seo-crawl] ${biz.website}: FAILED — ${String(e).slice(0, 100)}`);
    }
  }

  return NextResponse.json({ ok: true, businesses_processed });
}
