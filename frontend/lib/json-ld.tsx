import { DICTS, HOME, type Lang } from './i18n'
import { SITE } from './site'
import type { Category, Event, Venue } from './types'

/**
 * Structured data (JSON-LD, schema.org vocabulary): a machine-readable description of the page for search engines.
 * Test a page with https://search.google.com/test/rich-results.
 */
export function JsonLd({ data }: { data: object }) {
  // `<` escaped: a title with "</script>" cannot end the tag early
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />
}

/** The start pages: the site and who publishes it. */
export function SiteJsonLd({ lang }: { lang: Lang }) {
  const t = DICTS[lang]
  return <JsonLd data={{
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${SITE}/#website`, url: SITE + HOME[lang], name: 'Kulturprogramm', description: t.description,
        inLanguage: lang, publisher: { '@id': `${SITE}/#organization` } },
      { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Kulturprogramm', url: SITE, logo: `${SITE}/icon-512x512.png` },
    ],
  }} />
}

const EVENT_TYPE: Record<Category, string> = {
  theatre: 'TheaterEvent', opera: 'MusicEvent', dance: 'DanceEvent', concerts: 'MusicEvent', movies: 'ScreeningEvent',
}

const absolute = (url: string) => (url.startsWith('/') ? SITE + url : url)

/** A shared performance (`/e/<id>`): one dated event at one venue, with the venue's page for tickets. */
export function EventJsonLd(props: { event: Event; venue: Venue; url: string; description: string }) {
  return <JsonLd data={{ '@context': 'https://schema.org', ...eventData(props) }} />
}

/** One performance as a schema.org event (without `@context`); `url`: its own page (`/e/<id>`). */
export function eventData({ event, venue, url, description }: { event: Event; venue: Venue; url: string; description: string }) {
  return {
    '@type': EVENT_TYPE[event.category],
    name: event.title,
    description,
    url: SITE + url,
    startDate: event.start,
    ...(event.end ? { endDate: event.end } : {}),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: {
      '@type': 'Place',
      name: venue.name,
      address: { '@type': 'PostalAddress', addressLocality: venue.city, addressRegion: 'Nordrhein-Westfalen', addressCountry: 'DE' },
    },
    organizer: { '@type': 'Organization', name: venue.organizer },
    ...(event.image ? { image: [absolute(event.image)] } : {}),
    ...(event.url ? { offers: { '@type': 'Offer', url: event.url } } : {}),
  }
}
