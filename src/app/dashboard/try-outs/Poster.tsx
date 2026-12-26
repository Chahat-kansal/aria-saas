'use client'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import s from './page.module.css'

type Props = { colour: string; name: string; line: string; price: number; photo: string | null; shop: string }

/** The poster is the preview: what the owner changes on the right is what would hang on the wall. A second copy sits on the body, unseen, and is the only thing that prints. */
export function Poster(props: Props) {
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  return <><Face {...props} />{ready && createPortal(<div className={s.sheet} aria-hidden="true"><Face {...props} /></div>, document.body)}</>
}

function Face({ colour, name, line, price, photo, shop }: Props) {
  return (
    <div className={s.poster} style={{ '--c': colour } as React.CSSProperties} role="img" aria-label={`Poster: ${name}, $${price.toFixed(2)}`}>
      <div className={s.top}>
        <p className={s.pname} data-long={name.length > 22 || name.split(' ').some(w => w.length > 10) ? 'yes' : 'no'}>{name || 'Its new name'}</p>
        {line && <p className={s.pline}>{line}</p>}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo ? <div className={s.photo}><img src={photo} alt="" /></div> : <div className={s.bare} aria-hidden="true">{name.trim()[0] ?? ''}</div>}
      <div className={s.foot}>
        <p className={s.shop}>{shop}</p>
        <p className={s.price}>${price.toFixed(2)}</p>
      </div>
    </div>
  )
}
