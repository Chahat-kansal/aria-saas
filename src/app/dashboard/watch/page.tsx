'use client'
import dynamic from 'next/dynamic'
const Watch = dynamic(() => import('@/components/canopy/Watch'), { ssr: false })
export default function WatchPage() { return <Watch /> }
