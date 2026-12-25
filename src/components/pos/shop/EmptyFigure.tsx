'use client'
/** A line figure (Hairline) for a page with nothing on it yet. Only in the shop look, and only loaded there. */
import dynamic from 'next/dynamic'
import { useMode, useTillChoice } from '@/lib/pos/till-design'

const load = (pick: (m: typeof import('@lucasmarkes/hairline/react')) => typeof import('@lucasmarkes/hairline/react').Basket) => dynamic(() => import('@lucasmarkes/hairline/react').then(pick), { ssr: false })
const FIGURES = { Basket: load(m => m.Basket), Stack: load(m => m.Stack), Drawer: load(m => m.Drawer), Cabinet: load(m => m.Cabinet), Rail: load(m => m.Rail) }
export type FigureName = keyof typeof FIGURES
export default function EmptyFigure({ name }: { name: FigureName }) {
  const shop = !!useTillChoice(), [mode] = useMode(), Figure = FIGURES[name]
  return shop ? <span className="sp-figure" data-own="" aria-hidden="true"><Figure theme={mode} intensity={0.7} /></span> : null
}
