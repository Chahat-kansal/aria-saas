import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { visibleReportLibrary } from '@/lib/inventory/reports'
import { libraryFor, type LibraryEntry } from './library'

export interface LibrarySchedule { id: string; type: string; label: string; frequency: string; day_of_week: number | null; hour: number | null; to: string[]; next: string | null; active: boolean }
export interface Library { owner: boolean; entries: LibraryEntry[]; shops: Array<{ id: string; name: string }>; categories: string[]; schedules: LibrarySchedule[]; /** What could not be read, in words. The rest of the list still shows. */ missing: string[] }

const KIND: Record<string, string> = { dashboard: 'Board', weekly_report: 'Report', document: 'Document', trend: 'Chart', ranked_list: 'List', pdf: 'PDF', menu: 'Menu', mini_app: 'Small app' }

/**
 * M268 — everything Ask Aria finished is an entry here by itself: it is listed from where it is already kept (aria_task_outputs), so nothing
 * has to be saved twice and a new one is in the list the moment it is ready. What the owner saved to Files as well keeps its PDF.
 */
export function madeByAria(outputs: Array<{ id: string; title: string | null; output_kind: string | null; created_at: string }>, saved: Array<{ id: string; title: string; source_id: string | null; pdf_url: string; generated_at: string; source_kind: string }>): LibraryEntry[] {
  const pdf = new Map(saved.filter(s => s.source_id).map(s => [s.source_id as string, s])), ids = new Set(outputs.map(o => o.id))
  return [
    ...outputs.map(o => ({ id: 'made-' + o.id, title: o.title?.trim() || 'Untitled', what: `${KIND[o.output_kind ?? ''] ?? 'Made for you'} from Ask Aria${pdf.has(o.id) ? ', also saved to Files' : ''}`, area: 'Made by Aria' as const, href: `/dashboard/ask-aria?made=${o.id}`, owner: true, made_at: o.created_at })),
    ...saved.filter(s => !s.source_id || !ids.has(s.source_id)).map(s => ({ id: 'saved-' + s.id, title: s.title, what: 'Saved to Files', area: 'Made by Aria' as const, href: s.pdf_url, owner: true, made_at: s.generated_at })),
  ].sort((a, b) => String(b.made_at).localeCompare(String(a.made_at)))
}

export async function loadLibrary(bid: string, owner: boolean): Promise<Library> {
  const missing: string[] = [], rows = <T,>(r: { data: unknown; error: { message: string } | null }, what: string): T[] => { if (r.error) { console.error('[reports/library]', what, r.error.message); missing.push(what) } return (r.data ?? []) as T[] }
  const [stock, shops, cats, outputs, saved, schedules] = await Promise.all([
    visibleReportLibrary(bid),
    supabaseAdmin.from('pos_outlets').select('id, name').eq('business_id', bid).eq('is_active', true).order('name'),
    allRows(supabaseAdmin.from('pos_products').select('id, category').eq('business_id', bid).is('deleted_at', null).order('id')),
    owner ? supabaseAdmin.from('aria_task_outputs').select('id, title, output_kind, created_at').eq('business_id', bid).eq('status', 'ready').order('created_at', { ascending: false }).limit(200) : { data: [], error: null },
    owner ? supabaseAdmin.from('canopy_saved_reports').select('id, title, source_id, pdf_url, generated_at, source_kind').eq('business_id', bid).order('created_at', { ascending: false }).limit(200) : { data: [], error: null },
    owner ? supabaseAdmin.from('scheduled_pdf_reports').select('id, label, page_path, frequency, day_of_week, send_hour_aest, recipients, is_active, next_send_at').eq('business_id', bid).ilike('page_path', '/inventory/reports%').order('created_at', { ascending: false }) : { data: [], error: null },
  ])
  const made = madeByAria(rows(outputs, 'what Ask Aria made'), rows(saved, 'what was saved to Files'))
  return {
    owner, missing,
    entries: [...libraryFor({ owner }, stock), ...made],
    shops: rows(shops, 'your shops'),
    categories: [...new Set(rows<{ category: string | null }>(cats, 'kinds of product').map(c => (c.category ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    schedules: rows<Record<string, unknown>>(schedules, 'what is sent by email').map(s => ({
      id: String(s.id), type: new URLSearchParams(String(s.page_path).split('?')[1] ?? '').get('type') ?? '', label: String(s.label ?? ''), frequency: String(s.frequency), day_of_week: (s.day_of_week as number | null) ?? null, hour: (s.send_hour_aest as number | null) ?? null,
      to: ((s.recipients ?? []) as Array<{ email?: string }>).map(r => r.email ?? '').filter(Boolean), next: (s.next_send_at as string | null) ?? null, active: s.is_active !== false,
    })),
  }
}
