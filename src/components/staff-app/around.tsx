'use client'
import type { ReactNode } from 'react'
import { Own } from './ui'

/** A name inside a sentence of ours: only the sentence is put into the language. `text` holds HERE where the name goes: around(w('Ask {name}', { name: HERE }), name). */
export const HERE = '\u0001'
export const around = (text: string, node: ReactNode) => { const [a, b] = text.split(HERE); return <>{a}<Own>{node}</Own>{b}</> }
