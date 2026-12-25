/**
 * FAST-1 — a picture at the size it is shown. The built-in café photos are up to 2 MB each and a menu card is about 100 px tall, so a phone on
 * mobile data pulled megabytes to fill thumbnails. Only pictures in our own public storage are resized; anything else is left exactly as it is.
 */
/** Widths Next will serve. Asking for any other is refused with a 400. */
const WIDTHS = [96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920] as const
const OURS = /^https:\/\/nxfzippunqvqsvkmwtjv\.supabase\.co\/storage\/v1\/object\/public\/[^?#]+\.(png|jpe?g|webp|avif)$/i

/** `shown` is the width on screen in CSS pixels. Phones have two or three real pixels for each, so it asks for twice that. */
export function smallImage(url: string, shown: number): string {
  if (!OURS.test(url)) return url
  const w = WIDTHS.find(x => x >= shown * 2) ?? 1920
  return `/_next/image?url=${encodeURIComponent(url)}&w=${w}&q=75`
}
