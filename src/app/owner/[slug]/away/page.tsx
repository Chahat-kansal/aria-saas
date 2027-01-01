'use client'
import SickDay from '@/components/owner-app/SickDay'
import { useOwnerBusiness } from '../OwnerBusinessContext'
/** M276 — opened from Today: "I can't come in today". */
export default function AwayPage() { return <SickDay businessId={useOwnerBusiness().id} /> }
