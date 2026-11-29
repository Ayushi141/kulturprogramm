'use client'
import { useContext } from 'react'
import { ArrowUpRight, Bookmark } from 'lucide-react'
import { Picture } from '@/components/picture'
import { productions, type Item, type Production } from '@/lib/plan'
import type { Category, Context } from '@/lib/types'
import { dayLabel, daysBetween, dur, fmt, shiftDate, weekday } from '@/lib/time'
import { CAT } from '@/lib/colors'
import { track } from '@/lib/track'
import { useLang, useT } from '../i18n'
import { CardContext, type Drawer } from './event-card'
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
/** Width and height of the date strip, in SVG units (it scales with the type, see `.x-ovspark`). */
const SPARK_W = 132, SPARK_H = 12

type Props = {
  /** The performances to show: one day's upcoming ones, or the "later" range (plus picks), already filtered. */
  items: Item[]
  /** `day`: one day, grouped by the hour; `later`: months, grouped by the month of the next performance. */
  mode: 'day' | 'later'
  /** First day of the date strips (today) and their length in days (the frontend's horizon). */
  from: string
  days: number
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
 * place, dates and context note. One entry per production (`productions()`), opened at its first performance.
 *
 * Order: the `TOP` productions with the highest score (`Context.score`) first, the best one large on the
 * left, the next two on the right; ties go to the earlier one. Then all other productions in time order:
 * a day as one flowing grid (the start time leads each entry), later grouped by the month of the next
 * performance. The score itself is not shown: only the place.
 *
 * An image keeps its shape (`ratioOf`): the box has a fixed height per size and is as wide as the image
 * needs, so a portrait film poster and a landscape stage photo both show whole. Only the first place puts a
 * landscape photo above the text, where it has the whole column. An entry without an image gets a small
 * square placeholder, never a large one.
 *
 * A tap anywhere on an entry opens the event card (the same one as on the timeline): with the context drawer
 * open when the entry cuts its note, else plain. The bookmark saves the first performance shown.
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
  const months = monthTicks(p.from, p.days)
  const anyNote = prods.some(pr => p.contexts[pr.dates[0].ev.productionId]?.[lang])

  if (!prods.length) return <p className="x-empty">{p.emptyText}</p>
  const entry = (pr: Production, size: Size, rank?: number) =>
    <Entry key={pr.key} pr={pr} size={size} rank={rank} mode={p.mode} from={p.from} days={p.days} months={months}
      context={p.contexts[pr.dates[0].ev.productionId]} planIds={p.planIds} onToggle={p.onToggle} onOpen={p.onOpen} />
  return (
    <div className="x-ov">
      {anyNote && <div className="x-readai"><Souffleur width={26} tight /><p>{t.readAi}</p></div>}
      {ranked.length > 0 && (
        <section className="x-ovtop" aria-label={t.ovTop}>
          {entry(ranked[0], 'lead', 1)}
          {ranked.length > 1 && <div className="x-ovside">{ranked.slice(1).map((pr, i) => entry(pr, 'side', i + 2))}</div>}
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

/** The x position of a day on the date strip, from `from` (left edge) to the last day of the horizon (right edge). */
const sparkX = (from: string, days: number) => (day: string) =>
  (Math.max(0, Math.min(days - 1, daysBetween(from, day))) / (days - 1)) * (SPARK_W - 2) + 1
/** The month ticks under the axis of the date strip: the same for every entry, so the overview draws them once. */
function monthTicks(from: string, days: number) {
  const x = sparkX(from, days)
  let d = ''
  for (let i = 1; i < days; i++) { const day = shiftDate(from, i); if (day.endsWith('-01')) d += `M${x(day).toFixed(1)} ${SPARK_H - 2}V${SPARK_H}` }
  return d
}

const monthName = (key: string, months: readonly string[]) => `${months[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}`

/** `lead`: the first place; `side`: places 2 and 3; `row`: the time-ordered list. */
type Size = 'lead' | 'side' | 'row'

function Entry({ pr, size, rank, mode, from, days, months, context, planIds, onToggle, onOpen }: {
  pr: Production; size: Size; rank?: number; mode: 'day' | 'later'; from: string; days: number; months: string
  context: Context | undefined; planIds: Set<string>
  onToggle: (id: string) => void; onOpen: (it: Item, open?: Drawer) => void
}) {
  const t = useT(), lang = useLang(), data = useContext(CardContext)
  const it = pr.dates[0], ratio = ratioOf(it)
  const note = context?.[lang]
  /** All upcoming performances of the production (also outside the selection): the date strip. */
  const all = data?.dates(it) ?? pr.dates
  const picked = pr.dates.find(d => planIds.has(d.id))
  // the first place shows the whole note; the others cut it, so their card opens on it
  const open: Drawer | undefined = note && size !== 'lead' ? 'context' : undefined
  // as in the timeline, a venue named like its organizer is not repeated; nor is a city that a name already holds
  const { organizer, name, city } = pr.venue
  const venue = [organizer, name !== organizer && name, !`${organizer} ${name}`.includes(city) && city].filter(Boolean).join(' · ')
  const length = it.endKnown ? dur(it.e - it.s) : null
  // a day: every start time of the production on it (cinemas play a film several times); later: the next date
  const when = mode === 'day'
    ? pr.dates.map(d => fmt(d.s)).join(' · ')
    : `${t.wd[weekday(it.day)].toUpperCase()} ${dayLabel(it.day)} ${fmt(it.s)}`
  const last = all[all.length - 1]
  return (
    <article className={`x-oventry x-ov-${size}${picked ? ' x-planned' : ''}`} data-shape={!it.ev.image ? 'none' : ratio >= 1 ? 'wide' : 'tall'}
      style={{ '--ar': ratio, '--cat': CAT[it.category].color } as React.CSSProperties}>
      <div className="x-ovimg">
        <Picture image={it.ev.image} category={it.category} seed={it.ev.title} lazy />
        {rank && <b className="x-ovrank" aria-label={t.ovRank(rank)}>{rank}</b>}
      </div>
      <div className="x-ovtext">
        <p className="x-ovkicker">
          <i className="x-sw" style={{ background: CAT[it.category].color }} />
          <span>{when} · {t.cat[it.category].tag}{length && <span className="x-ovlen"> · {length}</span>}</span>
          {context?.isNew && <b className="x-readnew">{t.readNew}</b>}
        </p>
        <h3>
          {/* the title's button covers the whole entry (::after): a tap anywhere opens the card */}
          <button className="x-ovopen" aria-label={t.detailsFor(pr.title)}
            onClick={() => { track('overview-open', it, { place: rank ? String(rank) : 'list' }); onOpen(it, open) }}>
            {pr.title}<ArrowUpRight className="x-ovarrow" size={size === 'row' ? 16 : 20} strokeWidth={2.5} aria-hidden="true" />
          </button>
        </h3>
        <p className="x-ovvenue">{venue}{it.ev.price && ` · ${it.ev.price}`}</p>
        <Dates all={all} shown={it} from={from} days={days} months={months} category={it.category}
          label={all.length > 1 ? t.ovDates(all.length, dayLabel(last.day)) : t.ovLast} />
        {note && <p className="x-ovnote">{note}</p>}
        <button className="x-ovsave" aria-pressed={!!picked} aria-label={(mode === 'later' ? (picked ? t.removeNext : t.saveNext) : picked ? t.removeFrom : t.addTo)(pr.title)}
          onClick={() => onToggle((picked ?? it).id)}>
          <Bookmark size={15} fill={picked ? 'currentColor' : 'none'} />
        </button>
      </div>
    </article>
  )
}

/**
 * The date strip: every upcoming performance of the production as one tick on the same axis for all
 * entries (today to the horizon), so the strips compare at a glance: a film for the next two weeks, a
 * repertoire piece across the season. The shown performance is ink and taller; months are faint ticks under the axis.
 * One `<path>` per mark style, never an element per performance.
 */
function Dates({ all, shown, from, days, months, category, label }: {
  all: Item[]; shown: Item; from: string; days: number; months: string; category: Category; label: string
}) {
  const x = sparkX(from, days)
  let ticks = ''
  for (const d of all) if (d.id !== shown.id) ticks += `M${x(d.day).toFixed(1)} 3V${SPARK_H - 2}`
  const sx = x(shown.day).toFixed(1)
  return (
    <p className="x-ovdates">
      <svg className="x-ovspark" viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} aria-hidden="true">
        <path d={`M0 ${SPARK_H - 2.5}H${SPARK_W}`} stroke="var(--grey)" strokeWidth="1" />
        <path d={months} stroke="var(--grey)" strokeWidth="1" />
        <path d={ticks} stroke={CAT[category].color} strokeWidth="1.6" />
        <path d={`M${sx} 0V${SPARK_H - 2}`} stroke="var(--ink)" strokeWidth="2.4" />
      </svg>
      <span>{label}</span>
    </p>
  )
}
