/**
 * Open-Meteo's own rule: a business uses a paid key, and a paid key has its own address. With OPEN_METEO_API_KEY set every forecast in Aria uses
 * both (finding an address, in signals/geocode.ts, is a different service and is not changed); without it nothing changes. Server only: the key must never reach a browser.
 */
export function meteoUrl(url: string): string {
  const key = process.env.OPEN_METEO_API_KEY?.trim()
  return key ? url.replace(/^https:\/\/api\.open-meteo\.com/, 'https://customer-api.open-meteo.com') + `&apikey=${encodeURIComponent(key)}` : url
}
