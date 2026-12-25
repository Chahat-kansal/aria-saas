/** Is this person down for that job, by their position or a skill on their record? A shift with no job on it is anyone's. Pure. */
export function hasJob(job: string | null | undefined, p: { position: string | null; skills: string[] }): boolean {
  const n = (x: string | null | undefined) => (x ?? '').trim().toLowerCase(), want = n(job)
  return !want || [p.position, ...p.skills].some(x => n(x) === want)
}
