export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { upsertByKey } from '@/lib/db/upsert-by-key'
import { encryptCustomerPII } from '@/lib/aria/customer-pii'
import { normaliseCustomerPhone } from '@/lib/phone'

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const body = await req.json().catch(() => ({}));
  const { access_token } = body;

  if (!access_token) {
    return NextResponse.json({ error: "access_token required. Connect via OAuth first." }, { status: 400 });
  }

  let imported_products = 0, imported_customers = 0, not_imported = 0;

  try {
    // Fetch products
    const prodRes = await fetch("https://api.shopfront.com.au/v1/products?limit=500", {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    if (prodRes.ok) {
      const prodData = await prodRes.json();
      const products = prodData.data ?? prodData.products ?? [];
      for (const p of products) {
        const row = {
          business_id: bid, name: p.name ?? p.title, price: parseFloat(p.price ?? 0),
          cost_price: parseFloat(p.cost ?? 0) || null, sku: p.sku ?? null,
          barcode: p.barcode ?? null, stock_quantity: parseInt(p.stock ?? 0) || 0,
          is_active: p.active ?? true, track_inventory: true, source: "shopfront",
        };
        // The live (business_id, sku) index is partial, so an ON CONFLICT upsert was refused for every product.
        const { error } = row.sku
          ? await upsertByKey(supabase, "pos_products", [row], { key: ["business_id", "sku"] })
          : await supabase.from("pos_products").insert(row);
        if (error) { not_imported++; console.error("[shopfront/import] product not saved:", error.message); } else imported_products++;
      }
    }

    // Fetch customers
    const custRes = await fetch("https://api.shopfront.com.au/v1/customers?limit=500", {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    if (custRes.ok) {
      const custData = await custRes.json();
      const customers = custData.data ?? custData.customers ?? [];
      for (const c of customers) {
        const row = {
          business_id: bid, name: (c.name ?? `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim()) || c.email || c.phone || "Shopfront customer",
          email: c.email ?? null, phone: c.phone ? normaliseCustomerPhone(c.phone) : null, notes: "Imported from Shopfront",
          ...encryptCustomerPII({ name: c.name ?? null, email: c.email ?? null, phone: c.phone ?? null }, bid),
        };
        // No unique index on (business_id, email); somebody already here is left as they are.
        const res = row.email
          ? await upsertByKey(supabase, "pos_customers", [row], { key: ["business_id", "email"], ignoreExisting: true })
          : { ...(await supabase.from("pos_customers").insert(row)), inserted: 1, skipped: 0 };
        if (res.error || res.skipped) { not_imported++; if (res.error) console.error("[shopfront/import] customer not saved:", res.error.message); } else imported_customers += res.inserted;
      }
    }
  } catch (e) {
    return NextResponse.json({ error: "Could not connect to Shopfront. Check your access token.", imported_products, imported_customers }, { status: 400 });
  }

  return NextResponse.json({ ok: true, imported_products, imported_customers, not_imported });
}

export const POST = withBusinessContext('integrations/shopfront/import', _POST)
