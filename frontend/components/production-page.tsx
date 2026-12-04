import type { Metadata } from 'next'
import { PageHeader } from '@/components/page-header'
import { SiteFooter } from '@/components/site-footer'
import { DICTS, HOME, LANGS, type Lang } from '@/lib/i18n'
import { eventData, JsonLd } from '@/lib/json-ld'
import { OG_SIZE } from '@/lib/og-image'
import { getCities, type Production } from '@/lib/productions'
import { sharePath, shareWhen } from '@/lib/share'
import { cityPath, productionPath } from '@/lib/slug'
import { cultureDay } from '@/lib/time'
import type { Venue } from '@/lib/types'

/** At most this many dates go into the structured data (a long run can have hundreds). */
const MAX_LD_EVENTS = 30
/** Dates shown at once; the rest behind „Alle N Termine" (still in the HTML, so search engines read them). */
const SHOWN_DATES = 10

const when = (lang: Lang, start: string) => {
  const { day, min } = cultureDay(new Date(start))
  return shareWhen(DICTS[lang], day, min)
}

/** "Schauspielhaus, Düsseldorf"; the city only once ("Schauspiel Köln"). */
const placeName = (v: Venue) => (v.name.includes(v.city) ? v.name : `${v.name}, ${v.city}`)

/** The places of a production: "Schauspielhaus, Düsseldorf", or the cities when it plays in more than one place. */
function placeOf(p: Production): string {
  const places = [...new Set(p.dates.map(d => placeName(d.venue)))]
  return places.length === 1 ? places[0] : [...new Set(p.dates.map(d => d.venue.city))].join(', ')
}

const paths = (p: Production) =>
  Object.fromEntries(LANGS.map(l => [l, productionPath(l, p.source, p.title)])) as Record<Lang, string>

/**
 * The page of one production (`/veranstaltung/<source>/<title>`): a plain server page that search engines can index.
 * Title, place, the context note, every upcoming date with its tickets and its card on the timeline (`/e/<id>`).
 */
export async function ProductionPage({ p, lang }: { p: Production; lang: Lang }) {
  const t = DICTS[lang]
  const note = p.context?.[lang]
  const cities = await getCities()
  const ownCities = [...new Set(p.dates.map(d => d.venue.city))]
  const description = metaDescription(p, lang)
  // one place: it stands under the title, the dates do not repeat it
  const onePlace = new Set(p.dates.map(d => d.venue.id)).size === 1
  return (
    <>
      <PageHeader lang={lang} paths={paths(p)} />
      <main className="x-legal x-page">
        <p className="x-pagekicker" style={{ '--cat': `var(--cat-${p.category})` } as React.CSSProperties}>
          <small>{t.cat[p.category].tag}</small> {placeOf(p)}
        </p>
        <h1>{p.title}</h1>
        {p.image && <img className="x-pageimg" src={p.image} alt={t.posterAlt(p.title)} />}
        {note && (
          <section>
            <h2>{t.context}</h2>
            {note.split(/\n+/).map((para, i) => <p key={i}>{para}</p>)}
            <p className="x-legalnote">{t.aiGenerated}</p>
          </section>
        )}
        <section>
          <h2>{t.datesHead}</h2>
          <DateList dates={p.dates.slice(0, SHOWN_DATES)} lang={lang} onePlace={onePlace} />
          {p.dates.length > SHOWN_DATES && (
            <details className="x-pagemore">
              <summary className="x-ticket">{t.allDates(p.dates.length)}</summary>
              <DateList dates={p.dates.slice(SHOWN_DATES)} lang={lang} onePlace={onePlace} />
            </details>
          )}
        </section>
        <p className="x-pagelinks">
          {ownCities.map(c => <a key={c} className="x-ticket" href={cityPath(lang, c)}>{t.moreIn(c)} →</a>)}
          <a className="x-ticket" href={HOME[lang]}>{t.allOnTimeline} →</a>
        </p>
      </main>
      <SiteFooter lang={lang} cities={cities} />
      <JsonLd data={{
        '@context': 'https://schema.org',
        '@graph': p.dates.slice(0, MAX_LD_EVENTS).map(({ event, venue }) =>
          eventData({ event, venue, url: sharePath(lang, event.id), description: note ? teaser(note) : description })),
      }} />
    </>
  )
}

/** Dates, each with its tickets and its card on the timeline. */
function DateList({ dates, lang, onePlace }: { dates: Production['dates']; lang: Lang; onePlace: boolean }) {
  const t = DICTS[lang]
  return (
    <ul className="x-pagedates">
      {dates.map(({ event, venue }) => (
        <li key={event.id}>
          <span>{when(lang, event.start)}{onePlace ? '' : ` · ${placeName(venue)}`}</span>
          <span className="x-pagelinks">
            {event.url && <a className="x-ticket" href={event.url} target="_blank" rel="noopener">{t.tickets}</a>}
            <a className="x-ticket" href={sharePath(lang, event.id)}>{t.onTimeline}</a>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The first sentences of a note, at most about 155 characters (what search results show). */
function teaser(note: string): string {
  if (note.length <= 155) return note
  const cut = note.slice(0, 155)
  const end = cut.lastIndexOf('. ')
  return end > 60 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(' ')) + ' …'
}

function metaDescription(p: Production, lang: Lang): string {
  const note = p.context?.[lang]
  if (note) return teaser(note)
  const t = DICTS[lang]
  return t.productionDescription(t.cat[p.category].label, placeOf(p), p.dates.length, when(lang, p.dates[0].event.start))
}

export function productionMetadata(p: Production, lang: Lang): Metadata {
  const all = paths(p)
  const description = metaDescription(p, lang)
  const title = `${p.title} – ${placeOf(p)}`
  // the link preview of the next date (`preview.jpg/route.ts` next to `/e/<id>`)
  const image = { url: `${sharePath(lang, p.dates[0].event.id)}/preview.jpg`, width: OG_SIZE.width, height: OG_SIZE.height, type: 'image/jpeg' }
  return {
    title: `${title} · Kulturprogramm`,
    description,
    alternates: { canonical: all[lang], languages: { ...all, 'x-default': all.de } },
    openGraph: { type: 'website', siteName: 'Kulturprogramm', locale: lang === 'de' ? 'de_DE' : 'en_GB', url: all[lang], title, description, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  }
}
