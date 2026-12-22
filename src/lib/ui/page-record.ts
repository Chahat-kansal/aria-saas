/**
 * GAPS-1 (L4 / #33) — WHICH RECORD IS OPEN ON THIS PAGE. Some pages open a record in a panel, so the
 * address does not say which one. Those pages call `usePageRecord(type, id)`; the floating Ask reads it
 * when it sends. Only a type and an id ever leave the page — the server re-reads the record itself.
 */
import { useEffect } from 'react'

export type PageRecordType = 'product' | 'staff' | 'supplier' | 'customer' | 'crm_customer' | 'invoice' | 'sale' | 'wholesale_order'
let current: { type: PageRecordType; id: string } | null = null

export function openPageRecord(): { type: PageRecordType; id: string } | null { return current }

export function usePageRecord(type: PageRecordType, id: string | null | undefined): void {
  useEffect(() => {
    if (!id) return
    const mine = { type, id }
    current = mine
    return () => { if (current === mine) current = null }
  }, [type, id])
}
