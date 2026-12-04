import type { MetadataRoute } from 'next'
import { HOME, LANGS, type Lang } from '@/lib/i18n'
import { LEGAL_PATH } from '@/lib/legal-path'
import { getCities, getProductions } from '@/lib/productions'
import { SITE } from '@/lib/site'
import { cityPath, productionPath } from '@/lib/slug'

// Built on each request: the programme changes every day, so "last modified" of the programme pages is today.
export const dynamic = 'force-dynamic'

type Entry = MetadataRoute.Sitemap[number]

/**
 * `/sitemap.xml`: the pages that search engines should index, each with its other language (hreflang): the start
 * pages, one page per city and per production with upcoming dates, the legal pages. Shared performances
 * (`/e/<id>`) are not listed: they expire after one evening.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [productions, cities] = await Promise.all([getProductions(), getCities()])
  const now = new Date()
  const entries = (path: (lang: Lang) => string, extra: Partial<Entry>): Entry[] =>
    LANGS.map(lang => ({
      url: SITE + path(lang),
      alternates: { languages: Object.fromEntries(LANGS.map(l => [l, SITE + path(l)])) },
      ...extra,
    }))
  return [
    ...entries(l => HOME[l], { lastModified: now, changeFrequency: 'daily', priority: 1 }),
    ...cities.flatMap(c => entries(l => cityPath(l, c), { lastModified: now, changeFrequency: 'daily', priority: 0.8 })),
    ...productions.flatMap(p => entries(l => productionPath(l, p.source, p.title), { changeFrequency: 'weekly', priority: 0.6 })),
    ...entries(l => LEGAL_PATH.imprint[l], { changeFrequency: 'yearly', priority: 0.1 }),
    ...entries(l => LEGAL_PATH.privacy[l], { changeFrequency: 'yearly', priority: 0.1 }),
  ]
}
