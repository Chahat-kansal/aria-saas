export default function ViewButton({ on, name, set }: { on: boolean; name: string; set: (on: boolean) => void }) {
  return <button type="button" className="sp-view" onClick={() => set(!on)}>{on ? 'List view' : name}</button>
}
