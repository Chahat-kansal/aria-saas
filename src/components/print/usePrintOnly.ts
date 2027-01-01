'use client'
/** Only this part of the page prints, and all of it: dashboard pages sit in a box that scrolls, which would print its first page and cut the rest. */
import { useEffect } from 'react'

export const printOnlyCss = (id: string) => `@media print{:has(>#${id}),:has(#${id}){display:block!important;position:static!important;height:auto!important;min-height:0!important;max-height:none!important;overflow:visible!important;margin:0!important;padding:0!important;transform:none!important;background:#fff!important}:has(#${id})>:not(:has(#${id})):not(#${id}){display:none!important}}`
export function usePrintOnly(id: string) {
  useEffect(() => {
    const st = document.createElement('style')
    st.textContent = printOnlyCss(id)
    document.head.appendChild(st)
    return () => st.remove()
  }, [id])
}
