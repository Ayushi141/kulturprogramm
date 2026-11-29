'use client'
import { ArrowUpRight, Check, Plus } from 'lucide-react'
import { Picture } from '@/components/picture'
import { productions, type Item, type Production } from '@/lib/plan'
import type { Category, Context } from '@/lib/types'
import { dayLabel, fmt, weekday } from '@/lib/time'
import { CAT } from '@/lib/colors'
import { track } from '@/lib/track'
import { useLang, useT } from '../i18n'
import type { Drawer } from './event-card'
import { Souffleur } from './mascots'

/** Places at the top, by score. Everything else follows in time order. */
const TOP = 3
/**
 * Width / height of an image that was not measured (`Event.imageRatio` missing) and of the placeholder:
 * film posters are portrait (DIN A, 1 : √2), stage and concert photos landscape (3 : 2).
 */
const RATIO_GUESS: Record<Category, number> = { theatre: 1.5, opera: 1.5, dance: 1.5, concerts: 1.5, movies: 1 / Math.SQRT2 }
/** The image keeps its own shape between these ratios; a more extreme one is cropped to the limit. */
const RATIO_MIN = 0.62, RATIO_MAX = 1.8

type Props = {
  /** The performances to show: one day's upcoming ones, or the "later" range (plus picks), already filtered. */
  items: Item[]
  /** `day`: one day, grouped by the hour; `later`: months, grouped by the month of the next performance. */
  mode: 'day' | 'later'
  contexts: Record<string, Context>
  planIds: Set<string>
  /** On today: how many performances already started (they show on the timeline only). */
  started: number
  emptyText: string
  onToggle: (id: string) => void
  onOpen: (it: Item, open?: Drawer) => void
  onTimeline: () => void
}

/** The image's shape, clamped to the limits: from the database, else the category's guess. Without an image: a square placeholder. */
const ratioOf = (it: Item) => !it.ev.image ? 1 : Math.min(RATIO_MAX, Math.max(RATIO_MIN, it.ev.imageRatio || RATIO_GUESS[it.category]))

/**
 * The overview ("Übersicht"): every production of the selection at one glance, with its poster, times,
 * place and context note. One entry per production (`productions()`), opened at its first performance.
 *
 * Order: the `TOP` productions with the highest score (`Context.score`) first, the best one large on the
 * left ("Der Abend"), the next two on the right (marked ★); ties go to the earlier one. Then all other
 * productions in time order: a day as one grid, later grouped by the month of the next performance.
 * The score itself is not shown.
 *
 * Every entry shows its image whole, in the image's own shape (`ratioOf`). The lead has an image band
 * over the text: a landscape photo fills it, a portrait poster stands in it on a halftone in the category
 * colour. The others have the image on the left at a fixed height, as wide as its shape needs.
 */
export function Overview(p: Props) {
  const t = useT(), lang = useLang()
  const prods = productions(p.items)
  const scoreOf = (pr: Production) => p.contexts[pr.dates[0].ev.productionId]?.score ?? null
  const byTime = (a: Production, b: Production) =>
    a.dates[0].day.localeCompare(b.dates[0].day) || a.dates[0].s - b.dates[0].s || a.title.localeCompare(b.title)
  // one place per production: a production on two stages is two entries, only the first can rank
  const ranked: Production[] = [], seen = new Set<string>()
  for (const pr of prods.filter(pr => scoreOf(pr) !== null).sort((a, b) => scoreOf(b)! - scoreOf(a)! || byTime(a, b))) {
    if (ranked.length === TOP) break
    if (!seen.has(pr.dates[0].ev.productionId)) { ranked.push(pr); seen.add(pr.dates[0].ev.productionId) }
  }
  const rest = prods.filter(pr => !ranked.includes(pr)).sort(byTime)
  // later: by the month of the next performance (a day is one group)
  const groups = new Map<string, Production[]>()
  for (const pr of rest) {
    const key = p.mode === 'day' ? '' : pr.dates[0].day.slice(0, 7)
    groups.set(key, [...(groups.get(key) ?? []), pr])
  }
  const anyNote = prods.some(pr => p.contexts[pr.dates[0].ev.productionId]?.[lang])

  if (!prods.length) return <p className="x-empty">{p.emptyText}</p>
  const entry = (pr: Production, size: Size) =>
    <Entry key={pr.key} pr={pr} size={size} mode={p.mode} top={size !== 'row'}
      context={p.contexts[pr.dates[0].ev.productionId]} planIds={p.planIds} onToggle={p.onToggle} onOpen={p.onOpen} />
  return (
    <div className="x-ov">
      {anyNote && <div className="x-readai"><Souffleur width={26} tight /><p>{t.readAi}</p></div>}
      {ranked.length > 0 && (
        <section className="x-ovtop" aria-label={t.ovTop}>
          {entry(ranked[0], 'lead')}
          {ranked.length > 1 && <div className="x-ovside">{ranked.slice(1).map(pr => entry(pr, 'side'))}</div>}
        </section>
      )}
      {[...groups].map(([key, ps]) => p.mode === 'day'
        ? <div className="x-ovlist" key={key}>{ps.map(pr => entry(pr, 'row'))}</div>
        : (
          <section className="x-ovgroup" key={key} aria-label={monthName(key, t.monthsLong)}>
            <div className="x-ovgh">
              <span className="x-gh">{t.monthsLong[+key.slice(5, 7) - 1]}</span>
              <span className="x-gc">{key.slice(0, 4)} · {t.productionsShort(ps.length)}</span>
            </div>
            <div className="x-ovlist">{ps.map(pr => entry(pr, 'row'))}</div>
          </section>
        ))}
      {p.started > 0 && <p className="x-note">{t.startedToday(p.started)}<button onClick={p.onTimeline}>{t.seeOnTimeline}</button>.</p>}
    </div>
  )
}

const monthName = (key: string, months: readonly string[]) => `${months[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}`

/** `lead`: the first place; `side`: places 2 and 3; `row`: the time-ordered list. */
type Size = 'lead' | 'side' | 'row'

/**
 * One entry. Kicker: category, start times (a day: every start of the production on it, as cinemas play a
 * film several times; later: the next date) and the place. The first place shows the whole note with
 * "Tickets" and "Mein Abend" under it; the others show the note's start and end on "Weiterlesen".
 * "Weiterlesen" (or "Termine & Tickets" without a note) is a button that covers the whole entry (::after):
 * a tap anywhere opens the event card. The lead's buttons sit above it.
 */
function Entry({ pr, size, mode, top, context, planIds, onToggle, onOpen }: {
  pr: Production; size: Size; mode: 'day' | 'later'; top: boolean
  context: Context | undefined; planIds: Set<string>
  onToggle: (id: string) => void; onOpen: (it: Item, open?: Drawer) => void
}) {
  const t = useT(), lang = useLang()
  const it = pr.dates[0], ratio = ratioOf(it)
  const note = context?.[lang]
  const picked = pr.dates.find(d => planIds.has(d.id))
  // the place without repeats: a venue named like its city ("Schauspiel Köln") does not repeat the city
  const { name, city } = pr.venue
  const place = name.includes(city) ? name : `${name}, ${city}`
  // every start on the shown day (cinemas play a film several times a day); later dates are in the card
  const times = pr.dates.filter(d => d.day === it.day).map(d => fmt(d.s)).join(' · ')
  const date = `${t.wdl[weekday(it.day)]}, ${dayLabel(it.day)}`
  // the lead names its day in full (the sticker names its category); the others lead with the category
  const kicker = size === 'lead'
    ? `${date} · ${times} · ${place}`
    : `${top ? '★ ' : ''}${t.cat[it.category].tag} · ${mode === 'later' ? `${t.wd[weekday(it.day)]} ${dayLabel(it.day)} ` : ''}${times} · ${place}`
  // the lead shows the whole note: its card opens plain; the others open on the note they cut
  const open: Drawer | undefined = note && size !== 'lead' ? 'context' : undefined
  const openBtn = (
    <button className={size === 'lead' ? 'x-ovopen x-ovopen-quiet' : 'x-ovopen'} aria-label={t.detailsFor(pr.title)}
      onClick={() => { track('overview-open', it, { place: size }); onOpen(it, open) }}>
      {size === 'lead' ? '' : note ? t.ovReadOn : t.ovDetails}
    </button>
  )
  return (
    <article className={`x-oventry x-ov-${size}${picked ? ' x-planned' : ''}`} data-shape={!it.ev.image ? 'none' : ratio >= 1.3 ? 'wide' : 'tall'}
      style={{ '--ar': ratio, '--cat': CAT[it.category].color } as React.CSSProperties}>
      <div className="x-ovimg">
        <Picture image={it.ev.image} category={it.category} seed={it.ev.title} lazy={size === 'row'} />
        {size === 'lead' && <b className="x-ovsticker">★ {mode === 'day' ? t.ovLeadDay : t.ovLeadLater} · {t.cat[it.category].tag}</b>}
      </div>
      <div className="x-ovtext">
        <p className="x-ovkicker">
          <span>{kicker}</span>
          {context?.isNew && <b className="x-readnew">{t.readNew}</b>}
        </p>
        {/* the lead names no link (its buttons say what to do): its cover button sits in the title, invisible */}
        <h3>{pr.title}{size === 'lead' && openBtn}</h3>
        {note && <p className="x-ovnote">{note}</p>}
        <div className="x-ovactions">
          {size !== 'lead' && openBtn}
          {size === 'lead' && <>
            {it.ev.url && <a className="x-ovbtn x-ovbtn-ink" href={it.ev.url} target="_blank" rel="noopener noreferrer"
              onClick={() => track('card-tickets', it)}>{t.ovTickets} <ArrowUpRight size={13} strokeWidth={2.5} /></a>}
            <button className="x-ovbtn" aria-pressed={!!picked} onClick={() => onToggle((picked ?? it).id)}>
              {picked ? <Check size={13} strokeWidth={2.5} /> : <Plus size={13} strokeWidth={2.5} />}{t.myEvening}
            </button>
          </>}
        </div>
      </div>
    </article>
  )
}
