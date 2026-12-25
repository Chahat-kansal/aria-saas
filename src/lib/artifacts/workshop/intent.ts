/**
 * FILES-1 — "make me a … (any file, any design)". Pure.
 *
 * The page designs in kinds.ts cover menus, letters, reports, decks and posters. This is everything else a person
 * can ask a computer to make: a named format (.dxf, .ics, .epub, .stl …), a design with no template (logo, label,
 * business card), a conversion, or a file nobody has a word for ("make a file that …").
 */
const LEAD = /^\s*(please\s+)?(can|could|would|will)\s+(you|u|aria)\b|^\s*(please\s+)?(aria,?\s+)?(make|create|build|design|draft|draw|write|code|produce|generate|prepare|put together|turn|convert|export|save|give|do)\b|\b(i|we)\s+(need|want|would like|'d like)\b|\b(make|create|build|design|draw|generate|convert|turn)\b/i
const HOWTO = /^\s*(how\s+(do|can|should|would|to)\b|what('s| is| are)\b|why\b|where\b|when\b|who\b|which\b|should i\b|is it\b|do i\b)/i

/** Formats the page templates or the export tool already make well. Named alone, they keep that path. */
const TEMPLATE_EXT = new Set(['pdf', 'docx', 'pptx', 'xlsx', 'csv', 'png', 'html', 'mp4', 'gif'])

/** Anything written ".xyz" counts too, so this list is only the ones people say without the dot. */
const SPOKEN = /\b(svg|dxf|dwg|stl|3mf|obj|step file|gcode|g-code|ics|icalendar|vcf|vcard|epub|mobi|rtf|odt|ods|odp|json|jsonl|ndjson|xml|yaml|yml|toml|ini|sql|sqlite|parquet|markdown|latex|tex|txt|text file|tsv|zip|tar|7z|wav|mp3|midi|mid|flac|webp|jpe?g|tiff?|bmp|ico|avif|eps|psd|ai file|indd|ttf|otf|woff2?|geojson|kml|gpx|srt|vtt|qif|ofx|aba file|myob|python script|javascript|typescript|css|bash script|shell script|batch file|power ?shell|vba|excel macro|macro|google apps script|jupyter|ipynb|regex|openapi|postman|docker ?file|drawio|mermaid|graphviz|bpmn|xliff|po file|dat file|bin file|hex file)\b/i
const DOTTED = /(?:^|[\s(“"'])\.([a-z][a-z0-9]{0,7})\b/gi

const DESIGN = /\b(logo|brand ?mark|icon set|app icon|favicon|business cards?|brochure|leaflet|pamphlet|booklet|infographic|labels?|stickers?|packaging|box design|dieline|certificates?|gift (card|voucher)s?|vouchers?|coupons?|loyalty cards?|stamp cards?|invitations?|invites?|greeting cards?|banner|coasters?|floor ?plan|seating plan|wire ?frame|mock ?up|landing page|web ?page|web ?site|home ?page|email template|email signature|newsletter|pattern|wallpaper|t-?shirt|uniform|tote|calendar|timetable|planner page|colou?ring page|word ?search|crossword|bingo|qr code|barcodes?|diagram|flow ?chart|org chart|mind ?map|gantt|timeline graphic|map graphic|price tags?|shelf (tags?|talkers?|labels?)|name (badges?|tags?)|table numbers?|3d model|cookie cutter|cake topper|stencil|cutting (file|template)|plan drawing|technical drawing|e-?book|magazine|zine|comic|storyboard|font|typeface|jingle|sound effect|ring ?tone|game|quiz page|screen ?saver|letterhead|envelope|invoice template|receipt template|form template|fillable form)\b/i
const STYLE = /\b(style|themed?|look(s|ing)? like|inspired|vintage|retro|neon|minimal(ist)?|art deco|modern|rustic|playful|elegant|luxur(y|ious)|bold colou?rs?|hand[- ]?drawn|chalkboard|japanese|italian|christmas|easter|halloween|custom design|from scratch|unique|creative|foil|die[- ]?cut|bleed|crop marks)\b/i
const PRINT_SHOP = /\b(foil|emboss(ed)?|die[- ]?cut|bleed|crop marks|cmyk|vector)\b/i
/** A picture of something real is image generation, not a drawn design. */
const PHOTO = /\b(photo|photograph|photorealistic|picture of|image of|painting)\b/i
const CONVERT = /\b(convert|turn|change|transform|save|export)\b[^.?!]{0,80}\b(in ?to|to|as)\b\s+(?:an?\s+)?\.?([a-z0-9]{2,8})\b/i
const ANY = /\b(make|create|build|generate|give me|write|produce)\b[^.?!]{0,40}\b(file|files|script|program|code|template|document)\b/i

export interface WorkshopAsk { ext: string | null; convert: boolean; reason: string }

/** The extension the owner named, if any. Pure. */
export function namedExtension(m: string): string | null {
  for (const hit of m.matchAll(DOTTED)) return hit[1].toLowerCase()
  const s = SPOKEN.exec(m)?.[1]?.toLowerCase()
  return s ? s.replace(/ (file|script)$/, '') : null
}

/**
 * Does this ask need the any-file maker?
 * @param template  kinds.ts already claims it (a menu, a letter, a deck …)
 * @param files     names of what is attached
 */
export function detectWorkshop(message: string, template: boolean, files: readonly string[] = []): WorkshopAsk | null {
  const m = String(message ?? '').trim()
  if (!m || m.length > 4000 || HOWTO.test(m) || !LEAD.test(m)) return null
  const ext = namedExtension(m)
  if (files.length && CONVERT.test(m)) return { ext: ext ?? CONVERT.exec(m)?.[3]?.toLowerCase() ?? null, convert: true, reason: 'convert' }
  if (ext && !TEMPLATE_EXT.has(ext)) return { ext, convert: false, reason: 'format:' + ext }
  // DESIGN-ROUTER-1 — every page is designed from scratch now, whatever look is asked for. Only a print shop's own extras need this maker.
  if (template) return PRINT_SHOP.test(m) ? { ext, convert: false, reason: 'design:print-shop' } : null
  if (PHOTO.test(m)) return null
  const d = DESIGN.exec(m)
  if (d && /\b(make|create|build|design|draw|generate|produce|need|want|do|write|code|put together|prepare|draft)\b/i.test(m)) return { ext, convert: false, reason: 'design:' + d[1].toLowerCase() }
  // Attached files and a request to MAKE something from them ("put these three into one PDF", "fill this form in").
  if (files.length && /\b(merge|combine|join|split|fill (it|this|in|out)|rotate|compress|resize|crop|redact|watermark|stamp|clean up|re-?format|re-?name|extract|edit|fix|sign)\b/i.test(m)) return { ext, convert: true, reason: 'edit_file' }
  if (ANY.test(m) && !/\b(spreadsheet|excel|csv|report|roster|order|campaign|promo|sms|email)\b/i.test(m)) return { ext, convert: false, reason: 'any_file' }
  return null
}

/** A name for it in the owner's own words. Pure. */
export function workshopTitle(message: string, ext: string | null): string {
  const t = message.replace(/\s+/g, ' ').trim()
    .replace(/^(please\s+)?((can|could|would|will)\s+(you|u)\s+)?(please\s+)?(aria,?\s+)?((i|we)\s+(need|want|would like)\s+(you to\s+)?)?((make|create|build|design|draft|draw|write|code|produce|generate|prepare|give|do)\s+)?((me|us)\s+)?((a|an|the|my|our)\s+)?/i, '')
    .replace(/[.?!].*$/, '').trim()
  const s = t.length > 60 ? t.slice(0, 60).replace(/\s+\S*$/, '') : t
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : ext ? ext.toUpperCase() + ' file' : 'File'
}
