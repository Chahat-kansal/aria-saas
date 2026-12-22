'use client'
// STEAL-1 P5 — a stamp card that grows. One stem runs across the card; it is exactly as long as the
// member's real progress, and a flower opens at each stamp they have. CSS and SVG only. Every style
// below is the FINISHED state and the animation only plays the way there, so with reduced motion (or
// no animation support) the card is simply already grown.
import type { RewardProgress } from '@/lib/loyalty/closest-reward'
import { growth, stemPath, stemPoint } from '@/lib/loyalty/growing-card'

const INK = '#0a0a0a', LIME = '#d9f54e', LIME_INK = '#2f3a06', MUTED = '#6b7280'
const FD = "var(--font-display, 'Cormorant'), Georgia, serif"
const FB = "var(--font-body, 'Outfit'), system-ui, sans-serif"
const GROW_S = 1.4

const CSS = `
@keyframes gc-grow { from { stroke-dashoffset: 1 } }
@keyframes gc-open { from { transform: scale(0) rotate(-50deg) } 70% { transform: scale(1.15) rotate(6deg) } }
@keyframes gc-sway { 0%, 100% { transform: rotate(-5deg) } 50% { transform: rotate(6deg) } }
.gc-stem { animation: gc-grow ${GROW_S}s cubic-bezier(.45,.05,.35,1) backwards }
.gc-flower { transform-box: fill-box; transform-origin: center; animation: gc-open .5s cubic-bezier(.2,.9,.3,1) backwards }
.gc-live { transform-box: fill-box; transform-origin: center; animation: gc-sway 4.5s ease-in-out infinite }
@media (prefers-reduced-motion: reduce) { .gc-stem, .gc-flower, .gc-live { animation: none } }
`

function Flower({ r }: { r: number }) {
  return (
    <>
      {[0, 72, 144, 216, 288].map(a => <ellipse key={a} cx={0} cy={-r * 0.62} rx={r * 0.42} ry={r * 0.56} transform={'rotate(' + a + ')'} fill={LIME} stroke={INK} strokeWidth={1.1} />)}
      <circle r={r * 0.3} fill={INK} />
    </>
  )
}

export function GrowingCard({ progress }: { progress: RewardProgress }) {
  const g = growth(progress)
  const unit = (n: number) => n.toLocaleString('en-AU') + ' ' + (n === 1 ? progress.unit.slice(0, -1) : progress.unit)
  const delay = (t: number) => (g.fraction > 0 ? (t / g.fraction) * GROW_S : 0).toFixed(2) + 's'
  const target = progress.next ?? progress.ready
  if (!target) return null
  const headline = progress.next ? unit(progress.next.left) + ' to go' : 'Ready to use'
  const detail = progress.have >= target.need ? 'You have ' + unit(progress.have) : progress.have.toLocaleString('en-AU') + ' of ' + unit(target.need)
  const end = stemPoint(1)
  return (
    <section aria-label={target.name + ': ' + headline + '. ' + detail}
      style={{ background: '#fff', border: '1px solid rgba(10,10,10,0.08)', borderRadius: 24, padding: '18px 18px 14px', color: INK, overflow: 'hidden' }}>
      <style>{CSS}</style>
      {progress.ready && progress.next && (
        <p style={{ display: 'inline-block', fontFamily: FB, fontSize: 13, fontWeight: 700, background: LIME, color: LIME_INK, borderRadius: 12, padding: '6px 12px', margin: '0 0 12px', overflowWrap: 'anywhere' }}>
          Ready at the counter: {progress.ready.name}
        </p>
      )}
      <p style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 24, lineHeight: 1.15, margin: 0, overflowWrap: 'anywhere' }}>{target.name}</p>
      <svg viewBox="0 0 320 112" width="100%" role="presentation" aria-hidden="true" style={{ display: 'block', margin: '4px 0 2px' }}>
        <path d={stemPath()} fill="none" stroke="rgba(10,10,10,0.13)" strokeWidth={2.5} strokeLinecap="round" strokeDasharray="1 7" />
        {g.fraction > 0 && <path className="gc-stem" d={stemPath(g.fraction)} pathLength={1} fill="none" stroke={INK} strokeWidth={2.75} strokeLinecap="round" strokeDasharray="1 1" />}
        {g.marks.map((m, i) => {
          const at = stemPoint(m.at)
          return (
            <g key={i} transform={'translate(' + at.x.toFixed(1) + ' ' + at.y.toFixed(1) + ')'} data-open={m.open}>
              {m.open
                ? <g className={i === g.newest ? 'gc-live' : undefined}><g className="gc-flower" style={{ animationDelay: delay(m.at) }}><Flower r={g.marks.length > 8 ? 9 : 11} /></g></g>
                : <circle r={4.5} fill="#fff" stroke="rgba(10,10,10,0.35)" strokeWidth={1.5} />}
            </g>
          )
        })}
        <g transform={'translate(' + end.x.toFixed(1) + ' ' + end.y.toFixed(1) + ')'} data-reward={g.done}>
          {g.done
            ? <g className="gc-live"><g className="gc-flower" style={{ animationDelay: GROW_S + 's' }}><Flower r={20} /></g></g>
            : <><circle r={13} fill="#fafafa" stroke={INK} strokeWidth={1.5} strokeDasharray="3 3" /><circle r={4} fill={INK} /></>}
        </g>
      </svg>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '2px 12px' }}>
        <span style={{ fontFamily: FB, fontSize: 18, fontWeight: 700 }}>{headline}</span>
        <span style={{ fontFamily: FB, fontSize: 13, color: MUTED }}>{detail}</span>
      </div>
      {progress.ready && !progress.next && <p style={{ fontFamily: FB, fontSize: 13, color: MUTED, margin: '6px 0 0' }}>Show your card at the counter to use it.</p>}
    </section>
  )
}
