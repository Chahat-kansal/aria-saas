'use client'
import { useRouter } from 'next/navigation'
import { buzz } from '@/lib/owner-phone/motion'
const ALL = [['shop', 'My shop'], ['shelf', 'Shelf'], ['sales', 'Sales'], ['replay', 'Replay']] as const
export function Tabs({ at, base }: { at: (typeof ALL)[number][0]; base: string }) {
  const router = useRouter()
  return <nav className="sp-tabs" aria-label="3D rooms">{ALL.map(([r, n]) => <button type="button" key={r} aria-current={r === at ? 'page' : undefined} onClick={() => { if (r !== at) { buzz(4); router.replace(base + '/space/' + r) } }}>{n}</button>)}</nav>
}
