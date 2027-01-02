export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 60;

import { readPriceRules } from '@/lib/pos/customer-price-server';
import { allRows } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { readAlcoholHours } from '@/lib/licence/alcohol'
import { businessType, featureOn, isTypeMissing, readFeatureChoices } from '@/lib/industry/business-type';
import { bothStockFlags, isStockTracked, type StockFlags } from '@/lib/products/availability'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
export const maxDuration = 30;
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { autoFetchProductImage } from '@/lib/pos/auto-fetch-image'
import { z } from 'zod'
import { beforeChange, keepUndo } from '@/lib/undo/store'
import { validateBody, parseBody, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional(), outlet_id: z.string().optional() }).passthrough()

const ProductBodySchema = z.object({ name: z.string().min(1).max(500) }).passthrough()

// M21 — editing one product: the handler copies only its allow-listed columns, raw, so every field is
// z.unknown() (any value a caller sends today still reaches the same column). A body that is not an
// object keeps the handler's own 'Invalid JSON body' 400.
const ProductPatchBody = z.object({
  name: z.unknown(),
  sku: z.unknown(),
  barcode: z.unknown(),
  description: z.unknown(),
  price: z.unknown(),
  cost_price: z.unknown(),
  cost: z.unknown(),
  tax_rate: z.unknown(),
  tax_code_id: z.unknown(),
  additional_tax_code_ids: z.unknown(),
  stock_quantity: z.unknown(),
  low_stock_threshold: z.unknown(),
  track_stock: z.unknown(),
  track_inventory: z.unknown(),
  is_active: z.unknown(),
  status: z.unknown(),
  show_online: z.unknown(),
  case_quantity: z.unknown(),
  age_restricted: z.unknown(),
  is_age_restricted: z.unknown(),
  gst_exempt: z.unknown(),
  image_url: z.unknown(),
  image_source: z.unknown(),
  container_type: z.unknown(),
  category_id: z.unknown(),
  category: z.unknown(),
  supplier_id: z.unknown(),
  supplier_name: z.unknown(),
  brand_id: z.unknown(),
  brand: z.unknown(),
  family_id: z.unknown(),
  family: z.unknown(),
  department: z.unknown(),
  subdepartment: z.unknown(),
  tags: z.unknown(),
  notes: z.unknown(),
  costing_method: z.unknown(),
  purchase_uom: z.unknown(),
  purchase_uom_qty: z.unknown(),
  sell_uom: z.unknown(),
  source: z.unknown(),
  loyalty_earn_rate: z.unknown(),
  loyalty_points_override: z.unknown(),
  reorder_point: z.unknown(),
  reorder_qty: z.unknown(),
  featured: z.unknown(),
  sort_order: z.unknown(),
  serial_tracked: z.unknown(),
  quality_hold: z.unknown(),
  stocktake_frozen: z.unknown(),
  active: z.unknown(),
}).passthrough()

function isAllowedImageUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return /\.(jpe?g|png|webp)(\?.*)?$/i.test(u.pathname)
  } catch {
    return false
  }
}

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase
    .from('user_active_business')
    .select('business_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase
    .from('businesses')
    .select('id')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

async function newItemsAre18Plus(supabase: ReturnType<typeof createServerSupabaseClient>, bid: string): Promise<boolean> {
  const { data, error } = await supabase.from('businesses').select('industry, industry_subtype, enterprise_policies').eq('id', bid).maybeSingle()
  if (error) { console.error('[pos/products] business type not read, item left as not 18+:', error.message); return false }
  return featureOn(businessType(data?.industry, data?.industry_subtype), 'age_check', readFeatureChoices(data?.enterprise_policies))
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ products: [], categories: [], sale_keys: [] });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const singleId = searchParams.get('id');

  // Single product fetch (for edit page)
  if (singleId) {
    const { data: product, error } = await supabase
      .from('pos_products')
      .select('id,name,sku,barcode,description,price,cost_price,tax_rate,tax_code_id,additional_tax_code_ids,stock_quantity,low_stock_threshold,track_stock,track_inventory,status,is_active,show_online,image_url,category_id,supplier_id,brand_id,family_id,loyalty_earn_rate,case_quantity,is_age_restricted,is_weight_based,price_per_kg,serial_tracked,is_schedule_drug,schedule_level,requires_script,pos_categories(name,color)')
      .eq('id', singleId)
      .eq('business_id', bid)
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const { data: categories } = await supabase.from('pos_categories').select('*').eq('business_id', bid).order('name');
    return NextResponse.json({
      business_id: bid,
      products: product ? [{ ...product, track_stock: isStockTracked(product) }] : [],
      categories: categories || [],
      sale_keys: [],
    });
  }

  const { data: biz, error: bizErr } = await supabase.from('businesses').select('name,industry,industry_subtype,terminal_layout,enterprise_policies,timezone').eq('id', bid).maybeSingle();
  if (bizErr) console.error('[pos/products] business not read, the till falls back to general retail:', bizErr.message);
  const [{ data: online, error: onlineErr }, { data: products }, { data: categories }, { data: saleKeys }] = await Promise.all([
    supabase.from('pos_online_settings').select('enabled, accept_orders').eq('business_id', bid).maybeSingle(),
allRows(supabase
      .from('pos_products')
      .select('id,name,sku,barcode,price,cost_price,tax_rate,tax_code_id,additional_tax_code_ids,stock_quantity,low_stock_threshold,track_stock,track_inventory,status,is_active,image_url,builder_type,category_id,alcohol_percentage,is_age_restricted,unit,purchase_uom,purchase_uom_qty,is_weight_based,price_per_kg,serial_tracked,is_schedule_drug,schedule_level,requires_script,grid_position,agent_hidden,agent_upsell_product_id,agent_bundle_product_id,agent_bundle_price,performance_tier,pos_categories(name,color)')
      .eq('business_id', bid)
      .is('deleted_at', null)
      .neq('agent_hidden', true)
      .order('grid_position', { ascending: true, nullsFirst: false })
      .order('name', { ascending: true }).order('id')),
    supabase
      .from('pos_categories')
      .select('*')
      .eq('business_id', bid)
      .order('name'),
    supabase
      .from('pos_sale_keys')
      .select('*')
      .eq('business_id', bid)
      .order('position'),
  ]);

  // INV-DECREMENT-FIX phase 2 — the cashier grid's stock figure is now the CANONICAL
  // pos_outlet_inventory.items_on_hand (per active outlet), overlaid onto each product's stock_quantity
  // field (the column stays as a cache). This closes the split-brain where the grid showed seed ~1000
  // while the manager/Aria views showed the real ~45. Falls back to the cached value when no outlet row.
  let productList = (products || []) as Array<{ id: string; stock_quantity?: number | null }>;
  try {
    const outletId = await resolveOutletId(supabase, bid, searchParams.get('outlet_id'));
    if (outletId && productList.length) {
      const { data: inv } = await allRows(supabase.from('pos_outlet_inventory')
        .select('product_id, items_on_hand').eq('business_id', bid).eq('outlet_id', outletId).order('id'));
      const ohMap = new Map((inv ?? []).map(r => [r.product_id as string, Number(r.items_on_hand)]));
      productList = productList.map(p => ohMap.has(p.id) ? { ...p, stock_quantity: ohMap.get(p.id) ?? p.stock_quantity } : p);
    }
  } catch (e) { console.error('[pos/products] items_on_hand overlay failed (non-fatal):', (e as Error).message); }

  // M107 — customer, group and member prices, for the till. A shop with none gets the answer it always got.
  let priceRules: Record<string, unknown> = {};
  try { const r = await readPriceRules(supabase, bid, (biz as any)?.enterprise_policies); if (r) priceRules = { price_rules: r }; }
  catch (e) { console.error('[pos/products] customer prices not read:', (e as Error).message); priceRules = { price_rules_unread: true }; }

  if (onlineErr) console.error('[pos/products] online settings not read:', onlineErr.message);
  return NextResponse.json({
    business_id:       bid,
    business_name:     biz?.name ?? 'AriaPOS',
    business_type:     (biz as any)?.industry ?? null,
    // POS-1 — with the items, so the till reads the type and the owner's switches fresh each time it loads them.
    business_subtype:  (biz as any)?.industry_subtype ?? null,
    // POS-1 — the till listens for online orders when the shop takes them, whatever kind of shop it is.
    takes_online_orders: !!online?.enabled && !!online?.accept_orders,
    business_type_missing: !!biz && isTypeMissing((biz as any)?.industry),
    pos_features:      readFeatureChoices((biz as any)?.enterprise_policies),
    // M224 — the hours the licence allows alcohol, on the shop's clock. null = none set, and the till changes nothing.
    alcohol_hours:     readAlcoholHours((biz as any)?.enterprise_policies),
    business_timezone: (biz as any)?.timezone ?? null,
    terminal_layout:   (biz as any)?.terminal_layout ?? null,
    // One answer for every screen that reads this list: counted, or not.
    products:          productList.map(p => ({ ...p, track_stock: isStockTracked(p as StockFlags) })),
    categories:        categories || [],
    sale_keys:         saleKeys   || [],
    ...priceRules,
  });
}

function generateSku(name: string): string {
  const slug = (name ?? 'product').slice(0, 8).replace(/[^a-z0-9]/gi, '').toUpperCase();
  const stamp = Date.now().toString(36).slice(-5).toUpperCase();
  return `${slug}-${stamp}`;
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const parsed = await validateBody(req, ProductBodySchema)
  if ('error' in parsed) return parsed.error
  const body = parsed.data as Record<string, unknown>

  // Image URL format guard — reject non-image extensions (svg/bmp/tiff/data URIs etc.)
  if (body.image_url && typeof body.image_url === 'string' && !isAllowedImageUrl(body.image_url)) {
    return NextResponse.json({ error: 'image_url must point to a .jpg, .jpeg, .png, or .webp image' }, { status: 400 })
  }

  // Price validation — block $0 products (prevents silent $0 duplicates)
  const priceVal = body.price !== undefined && body.price !== null && body.price !== ''
    ? parseFloat(String(body.price))
    : null;
  if (priceVal !== null && priceVal <= 0) {
    return NextResponse.json({ error: 'price_required', message: 'Price must be greater than $0' }, { status: 400 });
  }

  // 30-second deduplication — prevent double-submit creating identical products
  const { data: recentDup } = await supabase.from('pos_products')
    .select('id, name')
    .eq('business_id', bid)
    .eq('name', (body.name as string).trim())
    .gte('created_at', new Date(Date.now() - 30000).toISOString())
    .maybeSingle();
  if (recentDup) return NextResponse.json({ product: recentDup, duplicate: true });

  // INTEL-COMPUTE-4 — tax_rate/gst_exempt are display-only legacy fields; computeTax() in
  // create-sale.ts only ever resolves tax_code_id. Resolve it here from the business's system
  // GST/GST_FREE codes whenever a caller doesn't send tax_code_id directly (e.g. ProductWizard's
  // "GST rate" field), so a product created as GST-exempt is actually taxed as GST-exempt.
  let resolvedTaxCodeId = body.tax_code_id || null
  if (!resolvedTaxCodeId) {
    const impliedExempt = !!body.gst_exempt || Number(body.tax_rate) === 0
    const { data: taxCode } = await supabase.from('pos_tax_codes')
      .select('id').eq('business_id', bid).eq('code', impliedExempt ? 'GST_FREE' : 'GST').eq('is_active', true).maybeSingle()
    if (taxCode?.id) resolvedTaxCodeId = taxCode.id
  }

  // Explicit allowlist — only confirmed pos_products columns.
  // Unknown fields from callers are silently dropped here rather than
  // letting Supabase reject them with a 500.
  const insertPayload: Record<string, unknown> = {
    business_id: bid,
    name: (body.name as string).trim(),
    sku: body.sku ? (body.sku as string).trim() : generateSku(body.name as string),
    barcode: body.barcode ? String(body.barcode).trim() : null,
    description: body.description ? String(body.description).trim() : null,
    price: parseFloat(String(body.price ?? 0)) || 0,
    cost_price: body.cost_price != null ? (parseFloat(String(body.cost_price)) || null) : (body.cost != null ? parseFloat(String(body.cost)) || null : null),
    cost: body.cost != null ? parseFloat(String(body.cost)) || null : null,
    tax_rate: parseFloat(String(body.tax_rate ?? 10)) || 10,
    tax_code_id: resolvedTaxCodeId,
    additional_tax_code_ids: Array.isArray(body.additional_tax_code_ids) ? body.additional_tax_code_ids : [],
    stock_quantity: parseInt(String(body.stock_quantity ?? 0)) || 0,
    low_stock_threshold: body.low_stock_threshold != null ? parseInt(String(body.low_stock_threshold)) || null : (body.reorder_point != null ? parseInt(String(body.reorder_point)) || null : null),
    // TILL-FIX-1 P1 — two flags for one thing: always written together.
    ...(bothStockFlags(body) ?? { track_stock: true, track_inventory: true }),
    is_active: body.is_active !== undefined ? !!body.is_active : (body.active !== undefined ? !!body.active : true),
    status: body.status || 'draft',
    show_online: !!body.show_online,
    case_quantity: body.case_quantity != null ? parseInt(String(body.case_quantity)) || null : null,
    age_restricted: !!body.age_restricted,
    // POS-1 — a bottle shop's new item starts as 18+ unless the caller says otherwise (0 of the live bottle
    // shops' items were marked, so the till had never asked for ID). The owner can switch this default off.
    is_age_restricted: body.is_age_restricted === undefined ? await newItemsAre18Plus(supabase, bid) : !!body.is_age_restricted,
    gst_exempt: !!body.gst_exempt,
    image_url: body.image_url || null,
    image_thumb_url: body.image_thumb_url || null,
    image_source: body.image_source || (body.image_url ? 'owner' : 'pending'),
    container_type: body.container_type || null,
    category_id: body.category_id || null,
    category: body.category || null,
    supplier_id: body.supplier_id || null,
    supplier_name: body.supplier_name || null,
    brand_id: body.brand_id || null,
    brand: body.brand || null,
    family_id: body.family_id || null,
    family: body.family || null,
    department: body.department || null,
    subdepartment: body.subdepartment || null,
    tags: body.tags || null,
    notes: body.notes || null,
    costing_method: body.costing_method || 'standard',
    purchase_uom: body.purchase_uom || null,
    purchase_uom_qty: body.purchase_uom_qty != null ? parseFloat(String(body.purchase_uom_qty)) || null : null,
    sell_uom: body.sell_uom || null,
    source: body.source || 'manual',
    loyalty_earn_rate: body.loyalty_earn_rate != null ? parseFloat(String(body.loyalty_earn_rate)) || null : null,
    loyalty_points_override: body.loyalty_points_override != null ? parseFloat(String(body.loyalty_points_override)) || null : null,
    reorder_point: body.reorder_point != null ? parseInt(String(body.reorder_point)) || null : null,
    reorder_qty: body.reorder_qty != null ? parseInt(String(body.reorder_qty)) || null : null,
    featured: !!body.featured,
    sort_order: body.sort_order != null ? parseInt(String(body.sort_order)) || 0 : 0,
    serial_tracked: !!body.serial_tracked,
    quality_hold: !!body.quality_hold,
    stocktake_frozen: !!body.stocktake_frozen,
    // Industry-specific fields
    colour: body.colour ? String(body.colour) : null,
    size: body.size ? String(body.size) : null,
    gender: body.gender ? String(body.gender) : null,
    material: body.material ? String(body.material) : null,
    fit_type: body.fit_type ? String(body.fit_type) : null,
    vintage: body.vintage ? parseInt(String(body.vintage)) || null : null,
    alcohol_percentage: body.alcohol_percentage != null ? parseFloat(String(body.alcohol_percentage)) || null : null,
    standard_drinks: body.standard_drinks != null ? parseFloat(String(body.standard_drinks)) || null : null,
    volume: body.volume != null ? parseFloat(String(body.volume)) || null : null,
    volume_unit: body.volume_unit ? String(body.volume_unit) : 'ml',
    country_of_origin: body.country_of_origin ? String(body.country_of_origin) : null,
    allergens: Array.isArray(body.allergens) ? body.allergens : [],
    shelf_life_days: body.shelf_life_days != null ? parseInt(String(body.shelf_life_days)) || null : null,
    storage_temp: body.storage_temp ? String(body.storage_temp) : null,
    ingredients: body.ingredients ? String(body.ingredients) : null,
    expiry_date: body.expiry_date ? String(body.expiry_date) : null,
    prep_time_seconds: body.prep_time_seconds != null ? parseInt(String(body.prep_time_seconds)) || null : null,
    course_type: body.course_type ? String(body.course_type) : null,
    kds_station: body.kds_station ? String(body.kds_station) : 'barista',
    is_gluten_free: !!body.is_gluten_free,
    is_vegan: !!body.is_vegan,
    is_vegetarian: !!body.is_vegetarian,
    is_weight_based: !!body.is_weight_based,
    price_per_kg: body.price_per_kg != null ? parseFloat(String(body.price_per_kg)) || null : null,
    schedule_level: body.schedule_level ? String(body.schedule_level) : null,
    requires_script: !!body.requires_script,
    is_schedule_drug: !!body.is_schedule_drug,
  };

  const { data: product, error } = await supabase
    .from('pos_products')
    .insert(insertPayload)
    .select()
    .single();

  if (error) {
    console.error('[products POST]', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Auto-create outlet inventory rows for all existing outlets
  const { data: outlets } = await supabase
    .from('pos_outlets')
    .select('id')
    .eq('business_id', bid)
  if (outlets?.length) {
    noted(await supabase.from('pos_outlet_inventory').insert(
      outlets.map(o => ({
        business_id: bid,
        product_id: product.id,
        outlet_id: o.id,
      }))
    ), 'pos_outlet_inventory insert')
  }

  // Fire-and-forget: fetch an image if none was provided
  if (!body.image_url && product?.id) {
    const { data: bizInfo } = await supabase.from('businesses').select('industry').eq('id', bid).maybeSingle()
    autoFetchProductImage({
      productId:   product.id,
      productName: (body.name as string).trim(),
      industry:    bizInfo?.industry ?? null,
      businessId:  bid,
    })
  }

  return NextResponse.json({ product });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const bodyParsed = await parseBody(req, ProductPatchBody)
  if (!bodyParsed.ok) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  const body = bodyParsed.data as Record<string, unknown>

  // Explicit allowlist — same set as POST. Raw body spread is rejected by Supabase
  // when any key doesn't map to a real column, so we pick only known columns.
  const patchable = [
    'name','sku','barcode','description','price','cost_price','cost','tax_rate',
    'tax_code_id','additional_tax_code_ids',
    'stock_quantity','low_stock_threshold','track_stock','track_inventory',
    'is_active','status','show_online','case_quantity','age_restricted',
    'is_age_restricted','gst_exempt','image_url','image_source','container_type',
    'category_id','category','supplier_id','supplier_name','brand_id','brand',
    'family_id','family','department','subdepartment','tags','notes',
    'costing_method','purchase_uom','purchase_uom_qty','sell_uom','source',
    'loyalty_earn_rate','loyalty_points_override','reorder_point','reorder_qty',
    'featured','sort_order','serial_tracked','quality_hold','stocktake_frozen',
  ];
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const key of patchable) {
    if (key in body) updates[key] = body[key];
  }
  Object.assign(updates, bothStockFlags(body) ?? {}) // both flags, always together (TILL-FIX-1 P1)
  // Alias handling
  if ('active' in body) updates.is_active = !!body.active;

  // INTEL-COMPUTE-4 — same tax_code_id resolution as the POST handler above and
  // [id]/route.ts's update_classifications/legacy-fallback handlers.
  if ('tax_rate' in body && !('tax_code_id' in body)) {
    const impliedExempt = !!body.gst_exempt || Number(body.tax_rate) === 0
    const { data: taxCode } = await supabase.from('pos_tax_codes')
      .select('id').eq('business_id', bid).eq('code', impliedExempt ? 'GST_FREE' : 'GST').eq('is_active', true).maybeSingle()
    if (taxCode?.id) updates.tax_code_id = taxCode.id
  }

  // Image URL format guard — reject non-image extensions on edit too
  if (updates.image_url && typeof updates.image_url === 'string' && !isAllowedImageUrl(updates.image_url)) {
    return NextResponse.json({ error: 'image_url must point to a .jpg, .jpeg, .png, or .webp image' }, { status: 400 })
  }

  const shown = ['is_active', 'show_online', 'status', 'price', 'cost_price', 'cost'].some(k => k in updates) // M90 — whether it is on the menu can be undone; M53 — and a price or cost is written down
  const before = shown ? await beforeChange('pos_products', bid, [id], Object.keys(updates).filter(k => k !== 'updated_at')) : null
  const { error } = await supabase
    .from('pos_products')
    .update(updates)
    .eq('id', id)
    .eq('business_id', bid);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, ...(await keepUndo({ businessId: bid, userId: user.id, what: ['price', 'cost_price', 'cost'].some(k => k in updates) ? 'product_price_changed' : 'menu_availability', before: [before] })) });
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  // POS-1 — see products/[id]: the database refuses a real delete, so the product is hidden and its sales keep it.
  const before = await beforeChange('pos_products', bid, [id], ['is_active', 'show_online', 'deleted_at'])
  const { data: gone, error } = await supabase
    .from('pos_products')
    .update({ is_active: false, show_online: false, deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('business_id', bid)
    .select('id');

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!gone?.length) return NextResponse.json({ error: 'That product was not found.' }, { status: 404 });
  return NextResponse.json({ ok: true, ...(await keepUndo({ businessId: bid, userId: user.id, what: 'product_deleted', before: [before] })) });
}

export const GET = withErrorCapture('pos/products', _GET)
export const POST = withErrorCapture('pos/products', _POST)
export const PATCH = withErrorCapture('pos/products', _PATCH)
export const DELETE = withErrorCapture('pos/products', _DELETE)
