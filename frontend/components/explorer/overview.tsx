'use client'
import { ArrowUpRight, Check, Plus } from 'lucide-react'
import { Picture } from '@/components/picture'
import { productions, type Item, type Production } from '@/lib/plan'
import type { Category, Context } from '@/lib/types'
import { dayLabel, dur, fmt, shiftDate, weekday } from '@/lib/time'
import { CAT } from '@/lib/colors'
import { track } from '@/lib/track'
import { useLang, useT } from '../i18n'
import type { Drawer } from './event-card'
import { Souffleur } from './mascots'

/** Productions in "Ganz oben" (the best by score) and in "Lohnt sich" (the next ones). The rest follows by time. */
const TOP = 3, WORTH = 3
/**
 * Width / height of an image that was not measured (`Event.imageRatio` missing):
 * film posters are portrait (DIN A, 1 : √2), stage and concert photos landscape (3 : 2).
 */
const RATIO_GUESS: Record<Category, number> = { theatre: 1.5, opera: 1.5, dance: 1.5, concerts: 1.5, movies: 1 / Math.SQRT2 }
/** The image keeps its own shape between these ratios; a more extreme one is cropped to the limit. */
const RATIO_MIN = 0.62, RATIO_MAX = 1.8

type Props = {
  /** The performances to show: one day's upcoming ones, or the "later" range (plus picks), already filtered. */
  items: Item[]
  /** `day`: one day; `later`: the months after the day strip (the kickers then name the date). */
  mode: 'day' | 'later'
  /** The selected day and today: the head of the last section says "heute", "morgen" or the weekday. */
  day: string
  today: string
  contexts: Record<string, Context>
  planIds: Set<string>
  /** On today: how many performances already started (they show on the timeline only). */
  started: number
  emptyText: string
  onToggle: (id: string) => void
  onOpen: (it: Item, open?: Drawer) => void
  onTimeline: () => void
}

/** The image's shape, clamped to the limits: from the database, else the category's guess. Without an image: square. */
const ratioOf = (it: Item) => !it.ev.image ? 1 : Math.min(RATIO_MAX, Math.max(RATIO_MIN, it.ev.imageRatio || RATIO_GUESS[it.category]))

/**
 * The overview ("Übersicht"): every production of the selection, in three sections. One entry per
 * production (`productions()`), opened at its first performance.
 *
 * - "Ganz oben": the `TOP` productions with the highest score (`Context.score`). The best one large on the
 *   left ("Der Abend", with "Tickets" and "Mein Abend"), the next two on the right.
 * - "Lohnt sich": the next `WORTH` by score, as cards in a row.
 * - "Auch heute" (or "morgen", the weekday, "Auch noch" for later): all others in time order, as a list.
 *
 * Ties in the score go to the earlier one; productions without a score go to the list. The score itself is
 * not shown. The first two sections show the whole note; the list cuts it to two lines and ends on
 * "Weiterlesen". A tap anywhere on an entry opens the event card (the same one as on the timeline): from
 * the list with its "Kontext" drawer open, because the note there is cut.
 *
 * Every image shows whole, in its own shape (`ratioOf`): in a band over the text (lead and "Lohnt sich";
 * a portrait poster stands on a halftone in the category colour), or at a fixed height beside the text.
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
    if (ranked.length === TOP + WORTH) break
    if (!seen.has(pr.dates[0].ev.productionId)) { ranked.push(pr); seen.add(pr.dates[0].ev.productionId) }
  }
  const top = ranked.slice(0, TOP), worth = ranked.slice(TOP)
  const rest = prods.filter(pr => !ranked.includes(pr)).sort(byTime)
  const anyNote = prods.some(pr => p.contexts[pr.dates[0].ev.productionId]?.[lang])
  const restHead = p.mode === 'later' ? t.ovRestLater
    : p.day === p.today ? t.ovRestToday
    : p.day === shiftDate(p.today, 1) ? t.ovRestTomorrow
    : t.ovRestOn(t.wdl[weekday(p.day)])

  if (!prods.length) return <p className="x-empty">{p.emptyText}</p>
  const entry = (pr: Production, size: Size) =>
    <Entry key={pr.key} pr={pr} size={size} mode={p.mode}
      context={p.contexts[pr.dates[0].ev.productionId]} planIds={p.planIds} onToggle={p.onToggle} onOpen={p.onOpen} />
  return (
    <div className="x-ov">
      {anyNote && <div className="x-readai"><Souffleur width={26} tight /><p>{t.readAi}</p></div>}
      {top.length > 0 && (
        <section aria-labelledby="ov-top">
          <Head id="ov-top" title={t.ovTopHead} count={t.ovCount(top.length)} />
          <div className="x-ovtop">
            {entry(top[0], 'lead')}
            {top.length > 1 && <div className="x-ovside">{top.slice(1).map(pr => entry(pr, 'side'))}</div>}
          </div>
        </section>
      )}
      {worth.length > 0 && (
        <section aria-labelledby="ov-worth">
          <Head id="ov-worth" title={t.ovWorthHead} count={t.ovCount(worth.length)} />
          <div className="x-ovworth">{worth.map(pr => entry(pr, 'worth'))}</div>
        </section>
      )}
      {rest.length > 0 && (
        <section aria-labelledby="ov-rest">
          <Head id="ov-rest" title={restHead} count={`${t.ovCount(rest.length)} · ${p.mode === 'day' ? t.ovByTime : t.ovByDate}`} />
          <div className="x-ovrows">{rest.map(pr =>
            <Row key={pr.key} pr={pr} mode={p.mode} note={p.contexts[pr.dates[0].ev.productionId]?.[lang] ?? null} onOpen={p.onOpen} />)}
          </div>
        </section>
      )}
      {p.started > 0 && <p className="x-note">{t.startedToday(p.started)}<button onClick={p.onTimeline}>{t.seeOnTimeline}</button>.</p>}
    </div>
  )
}

/** A section head: the title with a red full stop, the count, a rule to the right edge. */
function Head({ id, title, count }: { id: string; title: string; count: string }) {
  return <div className="x-ovhead"><h2 id={id}>{title}<span className="x-ovdot">.</span></h2><small>{count}</small></div>
}

/** What every entry says about its time and place. */
function useFacts(pr: Production, mode: 'day' | 'later') {
  const t = useT()
  const it = pr.dates[0]
  // the place without repeats: a venue named like its city ("Schauspiel Köln") does not repeat the city
  const { name, city } = pr.venue
  const place = name.includes(city) ? name : `${name}, ${city}`
  // every start on the shown day (cinemas play a film several times a day); later dates are in the card
  const times = pr.dates.filter(d => d.day === it.day).map(d => fmt(d.s)).join(' · ')
  // later: the date first, the day strip does not say it
  const when = mode === 'later' ? `${t.wd[weekday(it.day)]} ${dayLabel(it.day)} · ${times}` : times
  return { it, place, times, when, length: it.endKnown ? dur(it.e - it.s) : null }
}

/** `lead`: the first place; `side`: places 2 and 3; `worth`: "Lohnt sich". */
type Size = 'lead' | 'side' | 'worth'

/**
 * An entry of the first two sections: image, kicker, title, the whole note. Its cover button (invisible,
 * in the title) spans the whole entry (::after): a tap anywhere opens the event card. The lead also has
 * "Tickets" and "Mein Abend", above the cover.
 */
function Entry({ pr, size, mode, context, planIds, onToggle, onOpen }: {
  pr: Production; size: Size; mode: 'day' | 'later'
  context: Context | undefined; planIds: Set<string>
  onToggle: (id: string) => void; onOpen: (it: Item, open?: Drawer) => void
}) {
  const t = useT(), lang = useLang()
  const { it, place, times, when, length } = useFacts(pr, mode)
  const ratio = ratioOf(it), note = context?.[lang]
  const picked = pr.dates.find(d => planIds.has(d.id))
  const tag = t.cat[it.category].tag
  const kicker = size === 'lead' ? `${t.wdl[weekday(it.day)]}, ${dayLabel(it.day)} · ${times} · ${place}`
    : size === 'side' ? `★ ${tag} · ${when} · ${place}`
    : `${when}${length ? ` · ${length}` : ''} · ${place}`
  return (
    <article className={`x-oventry x-ov-${size}${picked ? ' x-planned' : ''}`} data-shape={!it.ev.image ? 'none' : ratio >= 1.3 ? 'wide' : 'tall'}
      style={{ '--ar': ratio, '--cat': CAT[it.category].color } as React.CSSProperties}>
      <div className="x-ovimg">
        <Picture image={it.ev.image} category={it.category} seed={it.ev.title} lazy={size === 'worth'} />
        {size === 'lead' && <b className="x-ovsticker">★ {mode === 'day' ? t.ovLeadDay : t.ovLeadLater} · {tag}</b>}
        {size === 'worth' && <b className="x-ovtag">{tag}</b>}
      </div>
      <div className="x-ovtext">
        <p className="x-ovkicker"><span>{kicker}</span>{context?.isNew && <b className="x-readnew">{t.readNew}</b>}</p>
        <h3>
          {pr.title}
          <button className="x-ovopen x-ovopen-quiet" aria-label={t.detailsFor(pr.title)}
            onClick={() => { track('overview-open', it, { place: size }); onOpen(it) }} />
        </h3>
        {note && <p className="x-ovnote">{note}</p>}
        {size === 'lead' && (
          <div className="x-ovactions">
            {it.ev.url && <a className="x-ovbtn x-ovbtn-ink" href={it.ev.url} target="_blank" rel="noopener noreferrer"
              onClick={() => track('card-tickets', it)}>{t.ovTickets} <ArrowUpRight size={13} strokeWidth={2.5} /></a>}
            <button className="x-ovbtn" aria-pressed={!!picked} onClick={() => onToggle((picked ?? it).id)}>
              {picked ? <Check size={13} strokeWidth={2.5} /> : <Plus size={13} strokeWidth={2.5} />}{t.myEvening}
            </button>
          </div>
        )}
      </div>
    </article>
  )
}

/**
 * An entry of the list: a small poster, time and category, title, place, two lines of the note. "Weiterlesen"
 * (only with a note) is the cover button: a tap anywhere opens the event card, with the note's drawer open.
 */
function Row({ pr, mode, note, onOpen }: { pr: Production; mode: 'day' | 'later'; note: string | null; onOpen: (it: Item, open?: Drawer) => void }) {
  const t = useT()
  const { it, place, when } = useFacts(pr, mode)
  return (
    <article className="x-ovrow" style={{ '--ar': ratioOf(it), '--cat': CAT[it.category].color } as React.CSSProperties}>
      <div className="x-ovthumb"><Picture image={it.ev.image} category={it.category} seed={it.ev.title} lazy /></div>
      <div className="x-ovrt">
        <small>{when} · {t.cat[it.category].tag}</small>
        <h3>{pr.title}</h3>
        <p className="x-ovplace">{place}</p>
        {note && <p className="x-ovnote">{note}</p>}
        <button className={note ? 'x-ovopen' : 'x-ovopen x-ovopen-quiet'} aria-label={t.detailsFor(pr.title)}
          onClick={() => { track('overview-open', it, { place: 'row' }); onOpen(it, note ? 'context' : undefined) }}>
          {note && t.ovReadOn}
        </button>
      </div>
    </article>
  )
}
