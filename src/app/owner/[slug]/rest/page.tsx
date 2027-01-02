'use client'
/** ARIA-PHONE-7 — Clock off. */
import { useOwnerBusiness } from '../OwnerBusinessContext'
import RestView from '@/components/owner-space/RestView'
export default function RestPage() { return <RestView business={useOwnerBusiness()} /> }
