'use client'
/** The three till designs, each with a small drawing of its layout. Used in POS settings and in the till's own All tools. */
import { Moon, Sun } from 'lucide-react'
import { TILL_DESIGNS, leaveNewTill, useMode, useTillChoice, useTillDesign, type TillDesign } from '@/lib/pos/till-design'

const dots = (cols: number, rows: number, x: number, y: number, dx: number, dy: number, box: boolean) => Array.from({ length: cols * rows }, (_, i) => {
  const cx = x + (i % cols) * dx, cy = y + Math.floor(i / cols) * dy
  return box ? <rect key={i} x={cx - 7} y={cy - 7} width="14" height="14" rx="3" fill="#222825" /> : <circle key={i} cx={cx} cy={cy} r="5" fill="#8A6B4A" />
})
function Drawing({ id }: { id: TillDesign | 'current' }) {
  return (
    <svg data-own-colours="" viewBox="0 0 120 75" width="100%" aria-hidden="true" style={{ display: 'block', borderRadius: 8, background: '#090B0A' }}>
      {id === 'docket' && <>{[14, 22, 30, 38].map((y, i) => <rect key={y} x="7" y={y} width={i ? 12 : 9} height="2.5" rx="1" fill={i ? '#5C665E' : '#D9F54E'} />)}{dots(4, 3, 33, 20, 15, 19, false)}<path d="M88 0h27v55l-3 3-3-3-3 3-3-3-3 3-3-3-3 3-3-3-3 3z" fill="#F6F2E7" />{[12, 20, 28].map(y => <rect key={y} x="92" y={y} width="19" height="2" fill="#B9B29D" />)}<rect x="88" y="62" width="27" height="8" rx="4" fill="#D9F54E" /></>}
      {id === 'counter' && <>{dots(7, 2, 15, 16, 15, 18, false)}<rect y="47" width="120" height="28" fill="#2A1F15" /><rect y="47" width="120" height="1" fill="#C08B4E" />{[42, 54, 66].map(x => <circle key={x} cx={x} cy="59" r="4.5" fill="#B98C5E" />)}{[54, 60, 66].map(y => <rect key={y} x="7" y={y} width="16" height="2" rx="1" fill="#8D7A64" />)}<rect x="88" y="62" width="27" height="8" rx="3" fill="#D9F54E" /></>}
      {id === 'current' && <><rect width="14" height="75" fill="#1A2420" /><rect x="84" width="36" height="75" fill="#16201B" />{dots(4, 4, 26, 16, 16, 16, true)}{[12, 20, 28].map(y => <rect key={y} x="89" y={y} width="26" height="2" fill="#4B554E" />)}<rect x="89" y="62" width="26" height="8" rx="3" fill="#7FB897" /></>}
      {id === 'tiles' && <>{dots(5, 4, 13, 14, 16, 16, true)}<rect x="88" width="32" height="75" fill="#141816" />{[12, 20, 28].map(y => <rect key={y} x="92" y={y} width="23" height="2" fill="#4B554E" />)}<rect x="92" y="62" width="23" height="8" rx="3" fill="#D9F54E" /></>}
    </svg>
  )
}

const card = (on: boolean, compact?: boolean) => ({ display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', alignItems: 'stretch', width: '100%', height: 'auto', padding: compact ? 6 : 10, textAlign: 'left', whiteSpace: 'normal', cursor: 'pointer', borderRadius: 12, fontFamily: 'inherit', color: 'var(--text-primary, #E8EDE7)', background: 'var(--bg-elevated, #141816)', border: '2px solid ' + (on ? 'var(--violet, #7FB897)' : 'transparent') } as const)

export default function DesignPicker({ compact }: { compact?: boolean }) {
  const [shown, choose] = useTillDesign(), [mode, setMode] = useMode(), choice = useTillChoice()
  const design = compact ? shown : choice // in settings nothing is ringed but what Terminal will open
  return (<>
    <div role="group" aria-label="Till design" style={{ display: 'grid', gridTemplateColumns: compact ? 'repeat(3, minmax(0, 1fr))' : 'repeat(auto-fit, minmax(170px, 1fr))', gap: compact ? 6 : 12 }}>
      {!compact && <button type="button" className="tn-design" aria-pressed={choice === null} onClick={leaveNewTill} style={card(choice === null, false)}>
        <Drawing id="current" /><span style={{ display: 'block', marginTop: 8, fontSize: 15, fontWeight: 600 }}>Current till</span>
        <span style={{ display: 'block', marginTop: 2, fontSize: 13, lineHeight: 1.45, color: 'var(--text-secondary, #A8B5A8)' }}>The till as it has always looked.</span>
      </button>}
      {TILL_DESIGNS.map(d => (
        <button key={d.id} type="button" className="tn-design" aria-pressed={design === d.id} onClick={() => choose(d.id)}
          style={card(design === d.id, compact)}>
          <Drawing id={d.id} />
          <span style={{ display: 'block', marginTop: 8, fontSize: compact ? 14 : 15, fontWeight: 600 }}>{d.name}</span>
          {!compact && <span style={{ display: 'block', marginTop: 2, fontSize: 13, lineHeight: 1.45, color: 'var(--text-secondary, #A8B5A8)' }}>{d.about}</span>}
        </button>
      ))}
    </div>
    <div role="group" aria-label="Light or dark" style={{ display: 'flex', gap: compact ? 6 : 12, marginTop: compact ? 6 : 12 }}>
      {([['dark', 'Dark', Moon], ['light', 'Light', Sun]] as const).map(([id, name, Icon]) => (
        <button key={id} type="button" className="tn-design" aria-pressed={mode === id} onClick={() => setMode(id)}
          style={{ flex: compact ? 1 : '0 1 170px', height: 'auto', minHeight: 44, padding: '10px 14px', cursor: 'pointer', borderRadius: 12, fontFamily: 'inherit', fontSize: compact ? 14 : 15, fontWeight: 600, textAlign: 'left', color: 'var(--text-primary, #E8EDE7)', background: 'var(--bg-elevated, #141816)', border: '2px solid ' + (mode === id ? 'var(--violet, #7FB897)' : 'transparent') }}>
          <Icon size={16} strokeWidth={1.8} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 8 }} />{name}
        </button>
      ))}
    </div>
  </>)
}
