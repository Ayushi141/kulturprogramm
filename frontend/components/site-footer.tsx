import { DICTS, type Lang } from '@/lib/i18n'
import { LEGAL_PATH } from '@/lib/legal-path'
import { cityPath } from '@/lib/slug'

/**
 * The footer of every page: the wordmark, where the data comes from, imprint and privacy.
 * `cities`: links to the city pages (start, production and city pages), so readers and search engines find them.
 */
export function SiteFooter({ lang, cities }: { lang: Lang; cities?: string[] }) {
  const t = DICTS[lang]
  return (
    <footer>
      <span className="brand x-footbrand"><span className="burst" aria-hidden="true" />KULTURPROGRAMM</span>
      <span>{t.footer}</span>
      {!!cities?.length && (
        <nav className="x-footlinks x-footcities" aria-label={t.cities}>
          {cities.map(c => <a key={c} href={cityPath(lang, c)}>{c}</a>)}
        </nav>
      )}
      <nav className="x-footlinks">
        <a href={LEGAL_PATH.imprint[lang]}>{t.imprint}</a>
        <a href={LEGAL_PATH.privacy[lang]}>{t.privacy}</a>
      </nav>
    </footer>
  )
}
