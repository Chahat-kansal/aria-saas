'use client'
/** ARIA-PHONE-6 — the three 3D rooms of the phone: /owner/<shop>/space/shop, shelf and sales. */
import { useParams } from 'next/navigation'
import { useOwnerBusiness } from '../../OwnerBusinessContext'
import SpaceView from '@/components/owner-space/SpaceView'
import { isRoom } from '@/lib/owner-phone/space'

export default function SpacePage() {
  const business = useOwnerBusiness(), p = useParams(), r = String(p?.room ?? '')
  const room = isRoom(r) ? r : 'shop'
  return <SpaceView key={room} room={room} business={business} />
}
