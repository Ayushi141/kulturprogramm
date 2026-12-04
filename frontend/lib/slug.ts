import type { Lang } from './i18n'

/**
 * A URL piece from a name: lower case, German umlauts written out („Köln" → `koeln`), other accents
 * dropped, everything else between letters and digits one hyphen. At most 80 characters.
 */
export function slug(s: string): string {
  const out = s.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/œ/g, 'oe')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').slice(0, 80).replace(/^-+|-+$/g, '')
  return out || 'x'
}

/**
 * The page of a production: `/veranstaltung/<source>/<title>` (EN `/en/event/…`). The key is the database's natural
 * key `UNIQUE (source, title)`, not its numeric ID: the address survives a database refill.
 */
export const productionPath = (lang: Lang, source: string, title: string) =>
  `${lang === 'en' ? '/en/event' : '/veranstaltung'}/${slug(source)}/${slug(title)}`

/** The page of a city: `/koeln` (EN `/en/koeln`). */
export const cityPath = (lang: Lang, city: string) => `${lang === 'en' ? '/en' : ''}/${slug(city)}`
