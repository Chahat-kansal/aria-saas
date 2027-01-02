'use client'
/** ARIA-PHONE-6 — the 3D rooms of the phone: /owner/<shop>/space/shop, shelf and sales; ARIA-PHONE-7 — and replay, the Time machine. */
import { useParams, useSearchParams } from 'next/navigation'
import { useOwnerBusiness } from '../../OwnerBusinessContext'
import SpaceView from '@/components/owner-space/SpaceView'
import ReplayView from '@/components/owner-space/ReplayView'
import { isRoom } from '@/lib/owner-phone/space'

export default function SpacePage() {
  const business = useOwnerBusiness(), p = useParams(), r = String(p?.room ?? ''), day = useSearchParams()?.get('day') ?? null
  if (r === 'replay') return <ReplayView business={business} day={day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null} />
  const room = isRoom(r) ? r : 'shop'
  return <SpaceView key={room} room={room} business={business} />
}
