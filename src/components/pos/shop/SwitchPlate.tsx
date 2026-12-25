/** On and off settings as the switches by the back door. */
export default function SwitchPlate({ switches, name }: { switches: Array<{ key: string; label: string; short: string; on: boolean; set: (on: boolean) => void }>; name: string }) {
  return (
    <div className="sp-plate" data-own="">
      <div>{switches.map(s => <button key={s.key} type="button" role="switch" aria-checked={s.on} aria-label={s.label} title={s.label} onClick={() => s.set(!s.on)}><i /><b>{s.short}</b><small>{s.on ? 'On' : 'Off'}</small></button>)}</div>
      <p>{name}</p>
    </div>
  )
}
