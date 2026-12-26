'use client'
import dynamic from 'next/dynamic'
// The desktop is built from what this computer remembers and the time on its clock, so there is nothing to draw on the server.
const Desktop = dynamic(() => import('@/components/canopy/Desktop'), { ssr: false, loading: () => <div style={{ position: 'fixed', inset: 0, background: '#0a1020' }} /> })
export default function CanopyPage() { return <Desktop /> }
