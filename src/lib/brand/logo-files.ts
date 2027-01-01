/** MS-BRAND — the two files made from an uploaded logo. Server only (sharp). */
import sharp from 'sharp'
import { fitInk, inkRgba, toInk } from './ink'

export const LOGO_SIDE = 512
/** 80mm paper is 576 dots across, 58mm paper 384: this fits both. */
export const RECEIPT_W = 360, RECEIPT_H = 160
const SMALL = 150 * 1024

/** Null when the file is not a picture this can open. */
export async function makeLogoFiles(file: Buffer): Promise<{ square: Buffer; receipt: Buffer } | null> {
  try {
    const open = () => sharp(file, { limitInputPixels: 50_000_000 }).rotate()
    const kind = (await sharp(file).metadata()).format
    if (!kind || !['png', 'jpeg', 'webp'].includes(kind)) return null
    const flat = await open().resize(1024, 1024, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).png().toBuffer()
    // A PNG, because it is also shown in emails and share previews, where newer kinds of picture do not open.
    let square = await sharp(flat).resize(LOGO_SIDE, LOGO_SIDE).png({ palette: true, quality: 95, compressionLevel: 9 }).toBuffer()
    for (const colours of [96, 48]) if (square.byteLength > SMALL) square = await sharp(flat).resize(LOGO_SIDE, LOGO_SIDE).png({ palette: true, colours, compressionLevel: 9 }).toBuffer()
    const raw = await sharp(flat).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const found = toInk(raw.data, raw.info.width, raw.info.height)
    const ink = found && fitInk(found, RECEIPT_W, RECEIPT_H)
    const receipt = ink
      ? await sharp(Buffer.from(inkRgba(ink)), { raw: { width: ink.width, height: ink.height, channels: 4 } }).removeAlpha().greyscale().png({ palette: true, colours: 2, compressionLevel: 9 }).toBuffer()
      : square // one flat colour: nothing to turn into lines
    return { square, receipt }
  } catch (e) { console.error('[logo] could not be opened:', (e as Error).message); return null }
}
