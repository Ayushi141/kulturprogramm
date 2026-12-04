import type { Metadata } from 'next'
import { PageHeader } from '@/components/page-header'
import { SiteFooter } from '@/components/site-footer'
import { DICTS, HOME, LANGS, type Lang } from '@/lib/i18n'
import { getCities, getProductions, type Production } from '@/lib/productions'
import { shareWhen } from '@/lib/share'
import { cityPath, productionPath, slug } from '@/lib/slug'
import { cultureDay, dayLabel } from '@/lib/time'
import { CATEGORIES } from '@/lib/types'

/** The city with this URL piece (`/koeln`) and its productions, or undefined. */
export async function findCity(citySlug: string): Promise<{ city: string; productions: Production[] } | undefined> {
  const city = (await getCities()).find(c => slug(c) === citySlug)
  if (!city) return undefined
  // only the dates in this city
  const productions = (await getProductions())
    .map(p => ({ ...p, dates: p.dates.filter(d => d.venue.city === city) }))
    .filter(p => p.dates.length)
  return { city, productions }
}

const paths = (city: string) => Object.fromEntries(LANGS.map(l => [l, cityPath(l, city)])) as Record<Lang, string>

/**
 * The page of one city (`/koeln`): every production with an upcoming date there, by category, each with its next date
 * and a link to its own page. A plain server page that search engines can index.
 */
export async function CityPage({ city, productions, lang }: { city: string; productions: Production[]; lang: Lang }) {
  const t = DICTS[lang]
  const cities = await getCities()
  const last = productions.flatMap(p => p.dates).reduce((a, d) => (d.event.start > a ? d.event.start : a), '')
  return (
    <>
      <PageHeader lang={lang} paths={paths(city)} />
      <main className="x-legal x-page">
        <h1>{t.cityHead(city)}</h1>
        <p className="x-legalnote">{t.cityLead(productions.length, dayLabel(cultureDay(new Date(last)).day))}</p>
        {CATEGORIES.map(cat => {
          const list = productions.filter(p => p.category === cat).sort((a, b) => a.dates[0].event.start.localeCompare(b.dates[0].event.start))
          if (!list.length) return null
          return (
            <section key={cat}>
              <h2>{t.cat[cat].label}</h2>
              <ul className="x-pagelist">
                {list.map(p => {
                  const { event, venue } = p.dates[0]
                  const { day, min } = cultureDay(new Date(event.start))
                  return (
                    <li key={p.id}>
                      <a href={productionPath(lang, p.source, p.title)}>{p.title}</a>
                      <span>{t.nextOn(shareWhen(t, day, min))} · {venue.name}{p.dates.length > 1 ? ` · ${t.runDates(p.dates.length)}` : ''}</span>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
        <p className="x-pagelinks">
          <a className="x-ticket" href={HOME[lang]}>{t.allOnTimeline} →</a>
        </p>
      </main>
      <SiteFooter lang={lang} cities={cities} />
    </>
  )
}

export function cityMetadata(city: string, count: number, lang: Lang): Metadata {
  const t = DICTS[lang]
  const all = paths(city)
  const title = t.cityHead(city)
  const description = t.cityDescription(city, count)
  return {
    title: `${title} · Kulturprogramm`,
    description,
    alternates: { canonical: all[lang], languages: { ...all, 'x-default': all.de } },
    openGraph: { type: 'website', siteName: 'Kulturprogramm', locale: lang === 'de' ? 'de_DE' : 'en_GB', url: all[lang], title, description },
  }
}
