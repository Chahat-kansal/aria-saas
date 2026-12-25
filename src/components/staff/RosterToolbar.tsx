'use client'

interface Props {
  weekStart: string
  onPrevWeek: () => void
  onNextWeek: () => void
  onCopyLastWeek: () => void
  onAIDraft: () => void
  onSave: () => void
  onPublish: () => void
  isDirty: boolean
  isGenerating: boolean
  isSaving: boolean
  isPublishing: boolean
  shiftCount: number
}

function weekLabel(weekStart: string): string {
  const start = new Date(weekStart + 'T12:00:00')
  const end = new Date(start); end.setDate(end.getDate() + 6)
  const fmt = (d: Date) => d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })
  return `${fmt(start)} – ${fmt(end)}`
}

const BTN = "min-h-[44px] px-3 py-1.5 rounded-lg text-sm transition-colors"
const BTN_SECONDARY = `${BTN} border`

export default function RosterToolbar(props: Props) {
  return (
    <div className="flex items-center justify-between flex-wrap gap-2 md:gap-3">
      <div className="flex items-center gap-2">
        <button onClick={props.onPrevWeek}
          className="w-11 h-11 rounded-lg flex items-center justify-center transition-colors"
          style={{ background: 'var(--team-up, rgba(255,255,255,0.06))', border: '1px solid var(--team-line, rgba(255,255,255,0.1))', color: 'var(--team-quiet, rgba(255,255,255,0.6))' }}>
          ‹
        </button>
        <span className="text-sm font-medium text-[color:var(--team-ink,#fff)] min-w-[130px] text-center">
          {weekLabel(props.weekStart)}
        </span>
        <button onClick={props.onNextWeek}
          className="w-11 h-11 rounded-lg flex items-center justify-center transition-colors"
          style={{ background: 'var(--team-up, rgba(255,255,255,0.06))', border: '1px solid var(--team-line, rgba(255,255,255,0.1))', color: 'var(--team-quiet, rgba(255,255,255,0.6))' }}>
          ›
        </button>
      </div>

      <div className="flex gap-2 flex-wrap items-center">
        <button onClick={props.onCopyLastWeek}
          className={BTN_SECONDARY + ' hidden md:block'}
          style={{ background: 'var(--team-up, rgba(255,255,255,0.04))', borderColor: 'var(--team-line, rgba(255,255,255,0.1))', color: 'var(--team-quiet, rgba(255,255,255,0.6))' }}>
          Copy last week
        </button>
        <button onClick={props.onAIDraft} disabled={props.isGenerating}
          className={BTN_SECONDARY + ' disabled:opacity-50'} aria-label="Draft with Aria"
          style={{ background: 'var(--team-accent-soft, rgba(127,184,151,0.12))', borderColor: 'var(--team-line, rgba(127,184,151,0.4))', color: 'var(--team-accent, #9AD0B2)' }}>
          {props.isGenerating ? 'Drafting…' : <>Draft<span className="hidden md:inline"> with Aria</span></>}
        </button>
        <button onClick={props.onSave} disabled={!props.isDirty || props.isSaving}
          className={BTN + ' disabled:opacity-40'}
          style={{ background: 'var(--team-up, rgba(255,255,255,0.08))', border: '1px solid var(--team-line, rgba(255,255,255,0.12))', color: 'var(--team-ink, rgba(255,255,255,0.8))' }}>
          {props.isSaving ? 'Saving…' : 'Save draft'}
        </button>
        <button onClick={props.onPublish} disabled={props.shiftCount === 0 || props.isPublishing}
          className={BTN + ' disabled:opacity-40 font-medium'}
          style={{ background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #9AD0B2)' }}>
          {props.isPublishing ? 'Publishing…' : <>Publish<span className="hidden md:inline"> ({props.shiftCount} shifts)</span></>}
        </button>
      </div>
    </div>
  )
}
