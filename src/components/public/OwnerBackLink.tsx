'use client'
/** EXTERNAL-LINKS — "Back to dashboard" is for someone with a dashboard. A customer with an old link was sent to a sign-in page. */
import Link from 'next/link'
import { useEffect, useState } from 'react'

export function OwnerBackLink() {
  const [owner, setOwner] = useState(false)
  useEffect(() => { setOwner(/(^|;\s*)sb-[^=]*auth-token/.test(document.cookie)) }, [])
  if (!owner) return null
  return (
    <Link href="/dashboard" className="px-4 rounded-lg text-sm font-semibold mt-2 inline-flex items-center" style={{ background: '#7FB897', color: '#0E1411', minHeight: 44 }}>
      Back to dashboard
    </Link>
  )
}
