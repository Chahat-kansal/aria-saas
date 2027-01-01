import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { needsPrice, typeAPrice } from './price'

/** The refusal for an order with a line nobody has priced, or null when it may go on. An order that could not be read does not go either. */
export async function refuseUnpriced(orderId: string): Promise<NextResponse | null> {
  const { data, error } = await allRows(supabaseAdmin.from('wholesale_order_items').select('id, name, unit_price, retail_price').eq('order_id', orderId).order('id'))
  if (error) return NextResponse.json({ error: 'The lines could not be read, so nothing was sent. Try again.' }, { status: 500 })
  const waiting = (data ?? []).filter(needsPrice).map(l => String(l.name))
  return waiting.length ? NextResponse.json({ error: typeAPrice(waiting), needs_price: waiting }, { status: 422 }) : null
}
