import { cache } from 'react'
import { getPool, getProgramme } from './get-programme'
import { slug } from './slug'
import type { Category, Context, Event, Programme, Venue } from './types'

/** One production with its upcoming dates, for its own page, the city pages and the sitemap. */
export type Production = {
  id: string
  /** The website it comes from (`productions.source`); part of its address (`productionPath`). */
  source: string
  title: string
  category: Category
  image?: string
  context?: Context
  /** Upcoming performances (start in the future), by start. */
  dates: { event: Event; venue: Venue }[]
}

/**
 * Every production with an upcoming date, from the same programme as the start page. Cached for one request
 * (`cache`): metadata and page share it.
 */
export const getProductions = cache(async (): Promise<Production[]> => {
  const programme = await getProgramme()
  const sources = await sourcesOf(programme)
  const venues = new Map(programme.venues.map(v => [v.id, v]))
  const now = Date.now()
  const byId = new Map<string, Production>()
  for (const event of programme.events) {
    const venue = venues.get(event.venueId)
    const source = sources.get(event.productionId)
    if (!venue || !source || Date.parse(event.start) <= now) continue
    // keyed like the database's `UNIQUE (source, title)`; the demo has one production per venue, this joins them
    const key = `${source}|${event.title}`
    let p = byId.get(key)
    if (!p) {
      p = { id: event.productionId, source, title: event.title, category: event.category, image: event.image,
        context: programme.contexts?.[event.productionId], dates: [] }
      byId.set(key, p)
    }
    p.dates.push({ event, venue })
  }
  for (const p of byId.values()) p.dates.sort((a, b) => a.event.start.localeCompare(b.event.start))
  return [...byId.values()]
})

/**
 * The production at `/…/<source>/<title>` (both URL pieces as `slug()` writes them), or undefined. Two titles of one
 * source with the same slug: the first one.
 */
export async function findProduction(sourceSlug: string, titleSlug: string): Promise<Production | undefined> {
  return (await getProductions()).find(p => slug(p.source) === sourceSlug && slug(p.title) === titleSlug)
}

/** Every city with an upcoming date, alphabetical (German order). */
export async function getCities(): Promise<string[]> {
  const cities = new Set((await getProductions()).flatMap(p => p.dates.map(d => d.venue.city)))
  return [...cities].sort((a, b) => a.localeCompare(b, 'de'))
}

/** The source of each production in the programme. The demo has none: there the organizer stands in. */
async function sourcesOf(programme: Programme): Promise<Map<string, string>> {
  const db = getPool()
  if (!db) {
    const venues = new Map(programme.venues.map(v => [v.id, v]))
    return new Map(programme.events.map(e => [e.productionId, venues.get(e.venueId)?.organizer ?? 'demo']))
  }
  const ids = [...new Set(programme.events.map(e => e.productionId))]
  const res = await db.query<{ id: string; source: string }>('SELECT id, source FROM productions WHERE id = ANY($1::bigint[])', [ids])
  return new Map(res.rows.map(r => [String(r.id), r.source]))
}
