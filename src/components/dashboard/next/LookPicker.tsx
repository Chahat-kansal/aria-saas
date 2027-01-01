'use client'
/** Dashboard look: the current one or the new one, on this device. Looks only (src/lib/ui/look.ts). */
import { setLook, useLook, type Look } from '@/lib/ui/look'
import AriaOnScreen from '@/components/aria-live/AriaOnScreen'

const LOOKS: { id: Look; name: string; about: string }[] = [
  { id: 'now', name: 'Simple', about: 'Every page in one long menu, always open.' },
  { id: 'next', name: 'Focus', about: 'The same pages tucked into eight groups that open when you need them, with your sales on top of Home.' },
]
const line = (x: number, y: number, w: number, fill: string, h = 3) => <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx="1" fill={fill} />
const Drawing = ({ id }: { id: Look }) => (
  <svg data-own-colours="" viewBox="0 0 120 62" width="100%" aria-hidden="true" style={{ display: 'block', borderRadius: 8, background: id === 'next' ? '#090B0A' : '#0f0f13' }}>
    {id === 'next'
      ? <><rect width="28" height="62" fill="#101312" />{[8, 16, 24, 32, 40].map((y, i) => line(5, y, i ? 14 : 18, i ? '#5C665E' : '#D9F54E'))}<rect x="35" y="8" width="78" height="34" rx="3" fill="#161A18" /><path d="M39 36c10-2 12-14 22-12s12 8 20 2 14-12 28-10" fill="none" stroke="#D9F54E" strokeWidth="1.8" />{[35, 62, 89].map(x => line(x, 47, 24, '#161A18', 9))}</>
      : <><rect width="28" height="62" fill="#000" />{[8, 14, 20, 26, 32, 38, 44, 50].map(y => line(5, y, 16, '#2F5B47', 2.5))}{[35, 62, 89].map(x => line(x, 8, 24, '#1C2A24', 14))}{[35, 75].map(x => line(x, 27, 38, '#1C2A24', 27))}</>}
  </svg>
)

export default function LookPicker() {
  const look = useLook()
  return (
    <section aria-labelledby="look-title" style={{ marginBottom: 28 }}>
      <h2 id="look-title" style={{ fontSize: 15, fontWeight: 700, margin: '0 0 4px' }}>Dashboard look</h2>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 12px' }}>How the dashboard looks on this device. Both have every page and every button. Switch at any time.</p>
      <div role="group" aria-label="Dashboard look" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, maxWidth: 480 }}>
        {LOOKS.map(l => (
          <button key={l.id} type="button" aria-pressed={look === l.id} onClick={() => setLook(l.id)}
            style={{ padding: 10, textAlign: 'left', cursor: 'pointer', borderRadius: 12, fontFamily: 'inherit', color: 'var(--text-primary)', background: 'var(--bg-elevated)', border: '2px solid ' + (look === l.id ? 'var(--violet)' : 'transparent') }}>
            <Drawing id={l.id} />
            <span style={{ display: 'block', marginTop: 8, fontSize: 15, fontWeight: 600 }}>{l.name}</span>
            <span style={{ display: 'block', marginTop: 2, fontSize: 13, lineHeight: 1.45, color: 'var(--text-secondary)' }}>{l.about}</span>
          </button>
        ))}
      </div>
      <AriaOnScreen />
    </section>
  )
}
