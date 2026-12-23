/** TEAM-2 — a photo made small on the phone before it goes anywhere. null when the file is not a picture this browser can open. */
export async function smallPhoto(file: File, longest = 1280, quality = 0.75): Promise<Blob | null> {
  try {
    const img = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, longest / Math.max(img.width, img.height))
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height)
    return await new Promise(res => c.toBlob(res, 'image/jpeg', quality))
  } catch { return null }
}
