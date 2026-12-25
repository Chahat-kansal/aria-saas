import type { LucideIcon } from 'lucide-react'
import EmptyFigure, { type FigureName } from './EmptyFigure'

/** A mark in front of words. The pages as they were keep their emoji; the shop look draws a line icon, or nothing, in its place. */
export default function Mark({ e, as: Icon, figure }: { e: string; as?: LucideIcon; figure?: FigureName }) {
  return <><span className="em-old">{e}</span>{Icon && <Icon className="em-new" size={17} strokeWidth={1.75} aria-hidden style={{ display: 'none' }} />}{figure && <EmptyFigure name={figure} />}</>
}
