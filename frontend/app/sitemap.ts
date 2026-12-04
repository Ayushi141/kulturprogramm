import type { MetadataRoute } from 'next'
import { HOME, LANGS, type Lang } from '@/lib/i18n'
import { LEGAL_PATH } from '@/lib/legal-path'
import { SITE } from '@/lib/site'

// Built on each request: the start pages change every day, so "last modified" is today.
export const dynamic = 'force-dynamic'

/**
 * `/sitemap.xml`: the pages that search engines should index, each with its other language (hreflang).
 * Shared performances (`/e/<id>`) are not listed: they expire after one evening.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const entries = (paths: Record<Lang, string>, extra: Partial<MetadataRoute.Sitemap[number]>) =>
    LANGS.map(lang => ({
      url: SITE + paths[lang],
      alternates: { languages: Object.fromEntries(LANGS.map(l => [l, SITE + paths[l]])) },
      ...extra,
    }))
  return [
    ...entries(HOME, { lastModified: new Date(), changeFrequency: 'daily', priority: 1 }),
    ...entries(LEGAL_PATH.imprint, { changeFrequency: 'yearly', priority: 0.1 }),
    ...entries(LEGAL_PATH.privacy, { changeFrequency: 'yearly', priority: 0.1 }),
  ]
}
