/** BEAT-THEM-3 — with a paid key every forecast uses the paid address; without one nothing changes; and no caller goes round it. */
import { afterEach, expect, it, vi } from 'vitest'
import { execSync } from 'node:child_process'
import { meteoUrl } from './weather-address'
afterEach(() => vi.unstubAllEnvs())
const U = 'https://api.open-meteo.com/v1/forecast?latitude=1'
it('no key: as it was', () => { vi.stubEnv('OPEN_METEO_API_KEY', ''); expect(meteoUrl(U)).toBe(U) })
it('a key: the paid address', () => { vi.stubEnv('OPEN_METEO_API_KEY', 'a b'); expect(meteoUrl(U)).toBe('https://customer-api.open-meteo.com/v1/forecast?latitude=1&apikey=a%20b') })
it('every file that asks for a forecast goes through here', () => {
  const files = execSync("grep -rl 'https://api.open-meteo.com' src --include=*.ts --include=*.tsx").toString().trim().split('\n').filter(f => !/\.test\.|weather-address/.test(f))
  expect(files.length).toBeGreaterThan(9); expect(files.filter(f => !execSync(`cat "${f}"`).toString().includes('meteoUrl('))).toEqual([])
})
