import { DICTS, HOME, LANGS, type Lang } from '@/lib/i18n'

/** The top bar of the plain server pages (legal, production, city): the wordmark back to the programme, the language switch. */
export function PageHeader({ lang, paths }: { lang: Lang; paths: Record<Lang, string> }) {
  const t = DICTS[lang]
  return (
    <header>
      <div className="navwrap">
        <a className="x-brand" href={HOME[lang]} aria-label={t.backHome}>
          <span className="brand"><span className="burst" aria-hidden="true" />KULTURPROGRAMM</span>
        </a>
        <nav className="x-lang" aria-label={t.language}>
          {LANGS.map(l => (
            <a key={l} href={paths[l]} lang={l} aria-current={l === lang ? 'true' : undefined}>{l.toUpperCase()}</a>
          ))}
        </nav>
      </div>
    </header>
  )
}
