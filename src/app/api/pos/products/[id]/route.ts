export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { bothStockFlags, isStockTracked } from '@/lib/products/availability'
import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { toNullableUuid } from '@/lib/utils/uuid-helpers'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { autoFetchProductImage } from '@/lib/pos/auto-fetch-image'
import { beforeChange, keepUndo } from '@/lib/undo/store'
import { costsNow, noteMoney, priceNow } from '@/lib/record-history/note'
import { packConversion, applyPackSizeChange } from '@/lib/inventory/uom'

type Params = { params: Promise<{ id: string }> }

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(_req: NextRequest, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'no_business' }, { status: 404 })

  const { data: product } = await supabase
    .from('pos_products')
    .select('id,name,sku,barcode,description,price,cost_price,tax_rate,stock_quantity,low_stock_threshold,track_stock,track_inventory,status,is_active,image_url,category_id,supplier_id,case_quantity,is_age_restricted,container_type,brand_id,family_id,loyalty_earn_rate,show_online,is_weight_based,price_per_kg,shelf_capacity,qty_backroom,reorder_point,reorder_qty')
    .eq('id', id).eq('business_id', bid).maybeSingle()

  if (!product) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  return NextResponse.json({ product: { ...product, track_stock: isStockTracked(product) } })
}

async function _DELETE(_req: NextRequest, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'no_business' }, { status: 404 })

  // POS-1 — the database refuses to delete a product (its sales need it), so this always failed. It is hidden instead.
  const { data: gone, error } = await supabase.from('pos_products').update({ is_active: false, show_online: false, deleted_at: new Date().toISOString() }).eq('id', id).eq('business_id', bid).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!gone?.length) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}

async function _PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'no_business' }, { status: 404 })

  const action = new URL(req.url).searchParams.get('action')
  const body = await req.json() as Record<string, unknown>

  // ── Permission check: edit products ───────────────────────────────
  const prod_pos_user_id = (body?.pos_user_id as string) ?? null
  if (prod_pos_user_id) {
    const { getPosUser, resolvePermissions, checkFlag, writeAuditLog } = await import('@/lib/pos/check-permission')
    const posUser = await getPosUser(supabase, prod_pos_user_id, bid)
    if (posUser) {
      const perms = resolvePermissions(posUser)
      if (!checkFlag(perms, 'can_edit_products')) {
        return NextResponse.json({ error: 'You do not have permission to edit products', requires_override: true, flag: 'can_edit_products' }, { status: 403 })
      }
      await writeAuditLog(supabase, { business_id: bid, action: 'product_edited', pos_user_id: prod_pos_user_id, performed_by: user.id, item_id: id })
    }
  }

  // ── update_general ──────────────────────────────────────────────
  if (action === 'update_general') {
    const allowed = ['name', 'sku', 'description', 'is_active', 'show_online', 'is_age_restricted',
      'colour', 'size', 'gender', 'material', 'fit_type', 'vintage', 'alcohol_percentage',
      'standard_drinks', 'volume', 'volume_unit', 'country_of_origin', 'shelf_life_days',
      'storage_temp', 'ingredients', 'expiry_date', 'prep_time_seconds', 'course_type',
      'kds_station', 'is_gluten_free', 'is_vegan', 'is_vegetarian', 'is_weight_based',
      'price_per_kg', 'schedule_level', 'requires_script', 'is_schedule_drug',
      'brand', 'notes', 'allergens', 'is_age_restricted', 'gst_exempt',
      'shelf_capacity', 'qty_backroom', 'reorder_point', 'reorder_qty',
      'ordering_mode', 'ordering_archetype']
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() }
    for (const k of allowed) if (k in body) payload[k] = body[k]
    const { data, error } = await supabase.from('pos_products').update(payload).eq('id', id).eq('business_id', bid).select().single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    // Auto-fetch image if none exists
    if (!data.image_url && data.name) {
      supabase.from('businesses').select('industry').eq('id', bid).maybeSingle()
        .then(({ data: biz }) => autoFetchProductImage({ productId: id, productName: data.name, industry: biz?.industry ?? null, businessId: bid }))
    }
    return NextResponse.json({ product: data })
  }

  // ── update_classifications ──────────────────────────────────────
  if (action === 'update_classifications') {
    const UUID_COLS = new Set(['category_id', 'brand_id', 'family_id'])
    const allowed = ['category_id', 'brand_id', 'family_id', 'container_type', 'tax_rate']
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() }
    for (const k of allowed) {
      if (k in body) payload[k] = UUID_COLS.has(k) ? toNullableUuid(body[k]) : body[k]
    }
    // INTEL-COMPUTE-4 — tax_rate was previously dropped by this whitelist entirely (never reached
    // the DB), and even when persisted directly it's a display-only legacy field: computeTax() in
    // create-sale.ts only ever resolves tax_code_id. The ClassificationsTab "GST rate" dropdown is
    // the ONLY UI a merchant has for a product's GST treatment, so a saved tax_rate must also
    // resolve the matching system pos_tax_codes row for this business and set tax_code_id, or the
    // dropdown silently does nothing at the register.
    if ('tax_rate' in body) {
      const rate = Number(body.tax_rate)
      const code = rate === 0 ? 'GST_FREE' : 'GST'
      const { data: taxCode } = await supabase.from('pos_tax_codes')
        .select('id').eq('business_id', bid).eq('code', code).eq('is_active', true).maybeSingle()
      if (taxCode?.id) payload.tax_code_id = taxCode.id
    }
    // TILL-FIX-1 P1 — "Track stock" on this tab was sent and dropped: the switch saved nothing.
    Object.assign(payload, bothStockFlags(body) ?? {})
    const { error } = await supabase.from('pos_products').update(payload).eq('id', id).eq('business_id', bid)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  // ── update_pricing ──────────────────────────────────────────────
  if (action === 'update_pricing') {
    // body.prices = ProductPrice[] — upsert all, track deleted by id
    const prices = (body.prices as any[]) ?? []
    const deleted = (body.deleted_ids as string[]) ?? []

    if (deleted.length) {
      await supabase.from('pos_product_prices').delete().in('id', deleted).eq('business_id', bid)
    }
    if (prices.length) {
      // MS-PRICE — a price typed here for a set that is on starts and stops with the rest of that set.
      const { data: dated, error: datedErr } = await supabase.from('pos_product_prices').select('price_set_id, valid_from, valid_until').eq('business_id', bid).in('price_set_id', [...new Set(prices.map((p: any) => p.price_set_id).filter(Boolean))]).not('valid_from', 'is', null)
      if (datedErr) return NextResponse.json({ error: datedErr.message }, { status: 500 })
      const dates = new Map((dated ?? []).map(d => [d.price_set_id as string, d]))
      const rows = prices.map((p: any) => {
        const row: Record<string, unknown> = {
          product_id: id,
          business_id: bid,
          price_set_id: p.price_set_id,
          outlet_id: p.outlet_id ?? null,
          quantity: p.quantity ?? 1,
          price: p.price,
          updated_at: new Date().toISOString(),
        }
        if (p.cost != null) row.cost = p.cost
        if (p.margin_pct != null) row.margin_pct = p.margin_pct
        if (dates.size > 0) { row.valid_from = dates.get(p.price_set_id)?.valid_from ?? null; row.valid_until = dates.get(p.price_set_id)?.valid_until ?? null }
        // Only include id if it's a real UUID (not a client-side 'new-xxx' placeholder)
        if (p.id && !String(p.id).startsWith('new-')) row.id = p.id
        return row
      })
      const { error } = await supabase.from('pos_product_prices')
        .upsert(rows, { onConflict: 'business_id,product_id,price_set_id,outlet_id,quantity' })
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    }
    // Also update pos_products.price for the default price set qty=1
    if (body.default_price != null) {
      const was = await priceNow(bid, id)
      const saved = noted(await supabase.from('pos_products').update({ price: body.default_price, updated_at: new Date().toISOString() }).eq('id', id).eq('business_id', bid), 'pos_products update')
      if (!saved.error && was !== undefined) await noteMoney({ businessId: bid, userId: user.id, productId: id, of: 'price', was, now: body.default_price })
    }
    return NextResponse.json({ ok: true })
  }

  // ── update_costs ────────────────────────────────────────────────
  if (action === 'update_costs') {
    const rows = (body.costs as any[]) ?? [], was = rows.length ? await costsNow(bid, id) : undefined, moved = new Set<string>()
    for (const r of rows) {
      const saved = noted(await supabase.from('pos_outlet_inventory').update({
        case_cost: r.case_cost ?? null,
        item_cost: r.item_cost ?? null,
        updated_at: new Date().toISOString(),
      }).eq('id', r.id).eq('business_id', bid), 'pos_outlet_inventory update')
      // Several shops usually get the same new cost: written down once.
      const key = `${was?.get(r.id) ?? ''}|${r.item_cost ?? ''}`
      if (!saved.error && was?.has(r.id) && !moved.has(key)) { moved.add(key); await noteMoney({ businessId: bid, userId: user.id, productId: id, of: 'cost', was: was.get(r.id), now: r.item_cost }) }
    }
    return NextResponse.json({ ok: true })
  }

  // ── update_inventory ────────────────────────────────────────────
  if (action === 'update_inventory') {
    const rows = (body.inventory as any[]) ?? []
    const ALLOWED = ['items_on_hand','items_reorder_level','items_reorder_amount','items_reorder_limit','items_max_on_hand',
      'cases_on_hand','cases_reorder_level','cases_reorder_amount','cases_reorder_limit','cases_max_on_hand',
      'items_per_case','reorder_rounding']
    for (const r of rows) {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
      for (const k of ALLOWED) if (k in r) patch[k] = r[k]
      noted(await supabase.from('pos_outlet_inventory').update(patch).eq('id', r.id).eq('business_id', bid), 'pos_outlet_inventory update')
    }
    return NextResponse.json({ ok: true })
  }

  // ── update_barcodes ─────────────────────────────────────────────
  if (action === 'update_barcodes') {
    const barcodes = (body.barcodes as any[]) ?? []
    const deleted = (body.deleted_ids as string[]) ?? []
    if (deleted.length) {
      await supabase.from('pos_product_barcodes').delete().in('id', deleted).eq('business_id', bid)
    }
    if (barcodes.length) {
      const rows = barcodes.map((b: any) => ({ ...b, product_id: id, business_id: bid }))
      const { error } = await supabase.from('pos_product_barcodes').upsert(rows, { onConflict: 'id' })
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  }

  // ── update_suppliers ────────────────────────────────────────────
  if (action === 'update_suppliers') {
    const suppliers = (body.suppliers as any[]) ?? []
    const deleted = (body.deleted_ids as string[]) ?? []
    try {
      if (deleted.length) await supabase.from('pos_product_suppliers').delete().in('id', deleted).eq('business_id', bid)
      if (suppliers.length) {
        const rows = suppliers.map((s: any) => ({
          ...s,
          supplier_id: toNullableUuid(s.supplier_id),
          product_id: id,
          business_id: bid,
        }))
        await supabase.from('pos_product_suppliers').upsert(rows, { onConflict: 'id' })
      }
    } catch { /* table may not exist yet */ }
    return NextResponse.json({ ok: true })
  }

  // ── update_loyalty ──────────────────────────────────────────────
  if (action === 'update_loyalty') {
    // Coerce any _id field (UUID column) that arrived as "" to null
    const safeBody: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(body)) {
      safeBody[k] = k.endsWith('_id') ? toNullableUuid(v) : v
    }

    // Check if a loyalty row already exists for this product
    const { data: existing, error: selErr } = await supabase
      .from('pos_product_loyalty')
      .select('id')
      .eq('product_id', id)
      .eq('business_id', bid)
      .maybeSingle()

    // Table missing entirely — not fatal
    if (selErr?.code === '42P01') return NextResponse.json({ ok: true })

    let dbError: { message: string; code?: string } | null = null
    if (existing?.id) {
      // Update existing row (avoids onConflict index requirement)
      const { error } = await supabase
        .from('pos_product_loyalty')
        .update(safeBody)
        .eq('id', existing.id)
        .eq('business_id', bid)
      dbError = error
    } else {
      // Insert first-time row
      const { error } = await supabase
        .from('pos_product_loyalty')
        .insert({ ...safeBody, product_id: id, business_id: bid })
      dbError = error
    }

    if (dbError) {
      console.error('[update_loyalty]', dbError.code, dbError.message)
      return NextResponse.json({ error: dbError.message, code: dbError.code }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  }

  // ── update_images ───────────────────────────────────────────────
  if (action === 'update_images') {
    const images = (body.images as any[]) ?? []
    const deleted = (body.deleted_ids as string[]) ?? []
    if (deleted.length) await supabase.from('pos_product_images').delete().in('id', deleted).eq('business_id', bid)
    if (images.length) {
      const rows = images.map((img: any) => ({ ...img, product_id: id, business_id: bid }))
      const { error } = await supabase.from('pos_product_images').upsert(rows, { onConflict: 'id' })
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    }
    // Keep pos_products.image_url in sync with primary image
    const primary = images.find((i: any) => i.is_primary)
    if (primary) noted(await supabase.from('pos_products').update({ image_url: primary.image_url, updated_at: new Date().toISOString() }).eq('id', id).eq('business_id', bid), 'pos_products update')
    return NextResponse.json({ ok: true })
  }

  // ── pack_size_change ────────────────────────────────────────────
  // MS11 PHASE 5 — A PACK-SIZE CHANGE CANNOT REWRITE HISTORY. Stored stock (base units) and
  // recorded costs are immutable to it BY CONSTRUCTION: applyPackSizeChange returns only the two
  // pack columns, and this action writes nothing else. The response carries the per-outlet grid
  // (stock / last cost / average cost — the Shopfront "Case Quantity Adjustments" idea) as a
  // PREVIEW with nothing pre-ticked: without body.apply === true, nothing is written at all.
  if (action === 'pack_size_change') {
    const { data: prod } = await supabase.from('pos_products')
      .select('id, name, unit, purchase_uom, purchase_uom_qty, stock_quantity, cost_price')
      .eq('id', id).eq('business_id', bid).maybeSingle()
    if (!prod) return NextResponse.json({ error: 'Product not found' }, { status: 404 })

    const change = applyPackSizeChange(body.new_purchase_uom, body.new_purchase_uom_qty)
    if (!change.ok) return NextResponse.json({ error: change.reason }, { status: 400 })

    const { data: inv } = await allRows(supabase.from('pos_outlet_inventory')
      .select('outlet_id, items_on_hand, item_cost, last_item_cost')
      .eq('business_id', bid).eq('product_id', id).order('id'))
    const grid = (inv ?? []).map(r => ({
      outlet_id: r.outlet_id,
      items_on_hand: r.items_on_hand,   // base units — will NOT change
      item_cost: r.item_cost,           // will NOT change
      last_item_cost: r.last_item_cost, // will NOT change
    }))

    const current = packConversion(prod)
    const payload = {
      product_id: id,
      current_conversion: current,      // today: a refusal with a reason (purchase_uom null everywhere)
      proposed: change.patch,
      grid,
      note: 'Stored stock and costs are in base units and will not change. The new pack size applies to future conversions only.',
    }
    if (body.apply !== true) return NextResponse.json({ ...payload, applied: false })

    const { error: packErr } = await supabase.from('pos_products')
      .update({ ...change.patch, updated_at: new Date().toISOString() })
      .eq('id', id).eq('business_id', bid)
    if (packErr) return NextResponse.json({ error: packErr.message }, { status: 500 })
    return NextResponse.json({ ...payload, applied: true, changed_fields: Object.keys(change.patch) })
  }

  // ── Legacy fallback (no action) ─────────────────────────────────
  const allowed = [
    'name','sku','barcode','description','price','cost_price','cost','tax_rate',
    'stock_quantity','low_stock_threshold','track_stock','track_inventory',
    'is_active','status','show_online','case_quantity','age_restricted',
    'is_age_restricted','gst_exempt','image_url','image_source','container_type',
    'category_id','category','supplier_id','supplier_name','brand_id','brand',
    'family_id','family','department','subdepartment','tags','notes',
    'costing_method','purchase_uom','purchase_uom_qty','sell_uom','source',
    'loyalty_earn_rate','loyalty_points_override','reorder_point','reorder_qty',
    'featured','sort_order','serial_tracked','quality_hold','stocktake_frozen',
    'is_weight_based','price_per_kg','image_thumb_url',
    'expiry_date','qty_backroom','shelf_capacity', // the phone stock app sent these and they were dropped
  ]
  const LEGACY_UUID_COLS = new Set(['category_id', 'supplier_id', 'brand_id', 'family_id'])
  const updatePayload: Record<string, unknown> = { updated_at: new Date().toISOString() }
  for (const key of allowed) {
    if (key in body) updatePayload[key] = LEGACY_UUID_COLS.has(key) ? toNullableUuid(body[key]) : body[key]
  }
  if ('active' in body) updatePayload.is_active = !!body.active
  // INTEL-COMPUTE-4 — same tax_code_id resolution as update_classifications above: this legacy
  // fallback is what ProductWizard.tsx's step-3 "GST rate" field actually PATCHes through (no
  // ?action= param), and tax_rate alone is display-only to computeTax() in create-sale.ts.
  if ('tax_rate' in body) {
    const rate = Number(body.tax_rate)
    const code = rate === 0 ? 'GST_FREE' : 'GST'
    const { data: taxCode } = await supabase.from('pos_tax_codes')
      .select('id').eq('business_id', bid).eq('code', code).eq('is_active', true).maybeSingle()
    if (taxCode?.id) updatePayload.tax_code_id = taxCode.id
  }
  Object.assign(updatePayload, bothStockFlags(body) ?? {}) // both flags, always together (TILL-FIX-1 P1)

  const before = ['price', 'cost_price', 'cost'].some(k => k in updatePayload) ? await beforeChange('pos_products', bid, [id], ['price', 'cost_price', 'cost'].filter(k => k in updatePayload)) : null
  const { data: product, error } = await supabase.from('pos_products').update(updatePayload).eq('id', id).eq('business_id', bid).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // Auto-fetch image if none exists (fire-and-forget)
  if (!product.image_url) {
    const productName = (body.name as string | undefined) ?? product.name
    supabase.from('businesses').select('industry').eq('id', bid).maybeSingle()
      .then(({ data: biz }) => autoFetchProductImage({ productId: id, productName, industry: biz?.industry ?? null, businessId: bid }))
  }
  return NextResponse.json({ product, ...(before ? await keepUndo({ businessId: bid, userId: user.id, what: 'product_price_changed', before: [before] }) : {}) })
}

export const GET = withErrorCapture('pos/products/[id]', _GET)
export const PATCH = withErrorCapture('pos/products/[id]', _PATCH)
export const DELETE = withErrorCapture('pos/products/[id]', _DELETE)
