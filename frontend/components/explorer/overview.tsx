'use client'
import { useContext, useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight, Check, Plus } from 'lucide-react'
import { Picture } from '@/components/picture'
import { productions, type Item, type Production } from '@/lib/plan'
import type { Category, Context } from '@/lib/types'
import { dayLabel, daysBetween, fmt, shiftDate, weekday } from '@/lib/time'
import { CAT } from '@/lib/colors'
import { track } from '@/lib/track'
import { useLang, useT } from '../i18n'
import { CardContext, type Drawer } from './event-card'
import { Souffleur } from './mascots'

/** Productions in "Ganz oben" (the best by score) and in "Lohnt sich" (the next ones). The rest follows by time. */
const TOP = 3, WORTH = 3
/** Phones (the CSS breakpoint for phones): no "Lohnt sich", its productions join the list. */
const PHONE = '(max-width: 700px)'
/** Width and height of the date strip, in SVG units (it scales with the type, see `.x-ovspark`). */
const SPARK_W = 132, SPARK_H = 12

type Props = {
  /** The performances to show: one day's upcoming ones, or the "later" range (plus picks), already filtered. */
  items: Item[]
  /** `day`: one day; `later`: the months after the day strip (the kickers then name the date). */
  mode: 'day' | 'later'
  /** The selected day and today: the head of the last section says "heute", "morgen" or the weekday. */
  day: string
  today: string
  /** Length of the date strips' axis in days, from today: the frontend's horizon. */
  horizon: number
  /** First and last day of the selection (a day: twice that day): the date strips mark it with a band. */
  range: readonly [string, string]
  contexts: Record<string, Context>
  planIds: Set<string>
  /** On today: how many performances already started (they show on the timeline only). */
  started: number
  emptyText: string
  onToggle: (id: string) => void
  onOpen: (it: Item, open?: Drawer) => void
  onTimeline: () => void
}

/**
 * The overview ("Übersicht"): everything on the selection, in three sections. A day: one entry per
 * performance (a film four times today is four entries). Later: one entry per production (`productions()`),
 * opened at its next performance. Each production ranks once, with its earliest entry; the rest of its
 * performances are in the list.
 *
 * - "Ganz oben": the `TOP` productions with the highest score (`Context.score`). The best one large on the
 *   left ("Der Abend", with "Tickets" and "Mein Abend"), the next two on the right.
 * - "Lohnt sich": the next `WORTH` by score, as cards in a row. Not on phones (`PHONE`): there these
 *   productions are in the list, so the page stays short and nothing is lost.
 * - "Auch heute" (or "morgen", the weekday): all others in time order, as a list. Later: one such list per
 *   month of the next performance, headed "Dezember 2026".
 *
 * Ties in the score go to the earlier one; productions without a score go to the list. The score itself is
 * not shown. The first two sections show the whole note; the list cuts it to three lines and ends on
 * "Weiterlesen". A tap anywhere on an entry opens the event card (the same one as on the timeline): from
 * the list with its "Kontext" drawer open, because the note there is cut.
 *
 * Every entry has a date strip (`Dates`): its production's upcoming performances as ticks on one axis for
 * all entries, so they compare at a glance.
 *
 * Every image is a poster in one format, portrait DIN A (1 : √2), as most film posters are; other images
 * are cut to it from their centre (`.x-ovposter` in explorer.css). In the lead and "Lohnt sich" the poster
 * stands in a band over the text, on a halftone in the category colour; elsewhere it sits beside the text.
 */
export function Overview(p: Props) {
  const t = useT(), lang = useLang()
  const phone = usePhone()
  // a day: one entry per performance (a film four times today is four entries, each at its time);
  // later: one per production, at its next date (the date strip shows the others)
  const prods: Production[] = p.mode === 'day'
    ? p.items.map(it => ({ key: it.id, title: it.ev.title, venue: it.venue, category: it.category, dates: [it] }))
    : productions(p.items)
  const scoreOf = (pr: Production) => p.contexts[pr.dates[0].ev.productionId]?.score ?? null
  const byTime = (a: Production, b: Production) =>
    a.dates[0].day.localeCompare(b.dates[0].day) || a.dates[0].s - b.dates[0].s || a.title.localeCompare(b.title)
  // one place per production, at its earliest entry: its other performances stay in the list
  const ranked: Production[] = [], seen = new Set<string>()
  for (const pr of prods.filter(pr => scoreOf(pr) !== null).sort((a, b) => scoreOf(b)! - scoreOf(a)! || byTime(a, b))) {
    if (ranked.length === TOP + (phone ? 0 : WORTH)) break
    if (!seen.has(pr.dates[0].ev.productionId)) { ranked.push(pr); seen.add(pr.dates[0].ev.productionId) }
  }
  const top = ranked.slice(0, TOP), worth = ranked.slice(TOP)
  const rest = prods.filter(pr => !ranked.includes(pr)).sort(byTime)
  const anyNote = prods.some(pr => p.contexts[pr.dates[0].ev.productionId]?.[lang])
  const restGroups = new Map<string, Production[]>()
  for (const pr of rest) {
    const key = p.mode === 'day' ? 'day' : pr.dates[0].day.slice(0, 7)
    restGroups.set(key, [...(restGroups.get(key) ?? []), pr])
  }
  const restHead = p.day === p.today ? t.ovRestToday
    : p.day === shiftDate(p.today, 1) ? t.ovRestTomorrow
    : t.ovRestOn(t.wdl[weekday(p.day)])

  // the date strips' axis, the same for every entry: today to the horizon
  const strip: Strip = { from: p.today, days: p.horizon, months: monthTicks(p.today, p.horizon), range: p.range }

  if (!prods.length) return <p className="x-empty">{p.emptyText}</p>
  const entry = (pr: Production, size: Size) =>
    <Entry key={pr.key} pr={pr} size={size} mode={p.mode} strip={strip}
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
      {/* a day: one list; later: one list per month of the next performance, each under its own head */}
      {[...restGroups].map(([key, ps]) => (
        <section key={key} aria-labelledby={`ov-rest-${key}`}>
          <Head id={`ov-rest-${key}`} title={p.mode === 'day' ? restHead : `${t.monthsLong[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}`}
            count={p.mode === 'day' ? `${t.ovCount(ps.length)} · ${t.ovByTime}` : t.ovCount(ps.length)} />
          <div className="x-ovrows">{ps.map(pr =>
            <Row key={pr.key} pr={pr} mode={p.mode} strip={strip} note={p.contexts[pr.dates[0].ev.productionId]?.[lang] ?? null} onOpen={p.onOpen} />)}
          </div>
        </section>
      ))}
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
  // every performance on the shown day as one field, start–end ("15:00–16:55"; only the start when the venue
  // announced no end); cinemas play a film several times a day. Later dates are in the card.
  const times = pr.dates.filter(d => d.day === it.day).map(d => d.endKnown ? `${fmt(d.s)}–${fmt(d.e)}` : fmt(d.s)).join(' · ')
  // later: the date first, the day strip does not say it
  const when = mode === 'later' ? `${t.wd[weekday(it.day)]} ${dayLabel(it.day)} · ${times}` : times
  return { it, place, times, when }
}

/** `lead`: the first place; `side`: places 2 and 3; `worth`: "Lohnt sich". */
type Size = 'lead' | 'side' | 'worth'

/**
 * An entry of the first two sections: image, kicker, title, the whole note. Its cover button (invisible,
 * in the title) spans the whole entry (::after): a tap anywhere opens the event card. The lead also has
 * "Tickets" and "Mein Abend", above the cover.
 */
function Entry({ pr, size, mode, strip, context, planIds, onToggle, onOpen }: {
  pr: Production; size: Size; mode: 'day' | 'later'; strip: Strip
  context: Context | undefined; planIds: Set<string>
  onToggle: (id: string) => void; onOpen: (it: Item, open?: Drawer) => void
}) {
  const t = useT(), lang = useLang()
  const { it, place, times, when } = useFacts(pr, mode)
  const note = context?.[lang]
  const picked = pr.dates.find(d => planIds.has(d.id))
  const tag = t.cat[it.category].tag
  const kicker = size === 'lead' ? `${t.wdl[weekday(it.day)]}, ${dayLabel(it.day)} · ${times} · ${place}`
    : size === 'side' ? `★ ${tag} · ${when} · ${place}`
    : `${when} · ${place}`  // "Lohnt sich": its category is on the tag over the poster
  return (
    <article className={`x-oventry x-ov-${size}${picked ? ' x-planned' : ''}`} style={{ '--cat': CAT[it.category].color } as React.CSSProperties}>
      <div className="x-ovimg">
        <div className="x-ovposter"><Picture image={it.ev.image} category={it.category} seed={it.ev.title} lazy={size === 'worth'} /></div>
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
        <Dates pr={pr} strip={strip} />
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
      {/* the tap cue: an arrow tab in the corner, as on every card of the site that opens something */}
      <span className="x-ovgo" aria-hidden="true"><ArrowRight size={16} strokeWidth={2.5} /></span>
    </article>
  )
}

/**
 * An entry of the list: a small poster, category and start–end, title, place, three lines of the note and
 * "Weiterlesen". The cover button (invisible without a note) makes the whole row open the event card, with
 * the note's drawer open when there is a note. The arrow tab in the corner marks the row as tappable, as on the cards.
 */
function Row({ pr, mode, strip, note, onOpen }: { pr: Production; mode: 'day' | 'later'; strip: Strip; note: string | null; onOpen: (it: Item, open?: Drawer) => void }) {
  const t = useT()
  const { it, place, when } = useFacts(pr, mode)
  return (
    <article className="x-ovrow" style={{ '--cat': CAT[it.category].color } as React.CSSProperties}>
      <div className="x-ovposter x-ovthumb"><Picture image={it.ev.image} category={it.category} seed={it.ev.title} lazy /></div>
      <div className="x-ovrt">
        <small>{t.cat[it.category].tag} · {when}</small>
        <h3>{pr.title}</h3>
        <p className="x-ovplace">{place}</p>
        <Dates pr={pr} strip={strip} />
        {note && <p className="x-ovnote">{note}</p>}
        <button className={note ? 'x-ovopen' : 'x-ovopen x-ovopen-quiet'} aria-label={t.detailsFor(pr.title)}
          onClick={() => { track('overview-open', it, { place: 'row' }); onOpen(it, note ? 'context' : undefined) }}>
          {note && t.ovReadOn}
        </button>
      </div>
      {/* the tap cue: the same arrow tab as on the cards, in the row's bottom-right corner */}
      <span className="x-ovgo x-ovrowgo" aria-hidden="true"><ArrowRight size={16} strokeWidth={2.5} /></span>
    </article>
  )
}

/** The date strips' common axis: its first day, its length in days, and the month ticks under it (drawn once). */
type Strip = { from: string; days: number; months: string; range: readonly [string, string] }

/** The x position of a day on the date strip, from `from` (left edge) to the last day of the horizon (right edge). */
const sparkX = (from: string, days: number) => (day: string) =>
  (Math.max(0, Math.min(days - 1, daysBetween(from, day))) / (days - 1)) * (SPARK_W - 2) + 1

/** The month ticks under the axis: the same for every entry, so the overview computes them once. */
function monthTicks(from: string, days: number) {
  const x = sparkX(from, days)
  let d = ''
  for (let i = 1; i < days; i++) { const day = shiftDate(from, i); if (day.endsWith('-01')) d += `M${x(day).toFixed(1)} ${SPARK_H - 2}V${SPARK_H}` }
  return d
}

/**
 * The date strip, after Edward Tufte's small multiples: every upcoming performance of the production (also
 * outside the selection, from `CardContext`) as one tick on the same axis for all entries, today to the
 * horizon. So the strips compare at a glance: a film for the next two weeks is a short cluster on the left,
 * a repertoire piece ticks across the season, a last date is one tick. The shown performance is ink and
 * taller; months are faint ticks under the axis; a faint red band marks the selection (`Band`), and dates
 * before it are grey. The label says how many dates and until when.
 * One `<path>` per mark style, never an element per performance.
 */
function Dates({ pr, strip }: { pr: Production; strip: Strip }) {
  const t = useT(), data = useContext(CardContext)
  const shown = pr.dates[0], category: Category = shown.category
  const all = data?.dates(shown) ?? pr.dates
  const x = sparkX(strip.from, strip.days)
  // dates before the selection grey (behind what you browse: in "later" the first week, on a day the days
  // up to it); from the selection on in the category colour
  let inside = '', outside = ''
  for (const d of all) {
    if (d.id === shown.id) continue
    const tick = `M${x(d.day).toFixed(1)} 3V${SPARK_H - 2}`
    if (d.day >= strip.range[0]) inside += tick; else outside += tick
  }
  const sx = x(shown.day).toFixed(1), last = all[all.length - 1]
  return (
    <p className="x-ovdates">
      <svg className="x-ovspark" viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} aria-hidden="true">
        <Band strip={strip} />
        <path d={`M0 ${SPARK_H - 2.5}H${SPARK_W}`} stroke="var(--grey)" strokeWidth="1" />
        <path d={strip.months} stroke="var(--grey)" strokeWidth="1" />
        <path d={outside} stroke="var(--grey)" strokeWidth="1.6" opacity=".45" />
        <path d={inside} stroke={CAT[category].color} strokeWidth="1.6" />
        <path d={`M${sx} 0V${SPARK_H - 2}`} stroke="var(--ink)" strokeWidth="2.4" />
      </svg>
      <span>{all.length > 1 ? t.ovDates(all.length, dayLabel(last.day)) : t.ovLast}</span>
    </p>
  )
}

/** The selection on the date strip's axis: a faint red band, as the day buttons mark what the timeline shows. At least 2 units wide (one day is less). */
function Band({ strip }: { strip: Strip }) {
  const x = sparkX(strip.from, strip.days), x0 = x(strip.range[0]) - 1, x1 = x(strip.range[1]) + 1
  return <rect x={x0} y={0} width={Math.max(2, x1 - x0)} height={SPARK_H - 2.5} fill="var(--red)" opacity=".16" />
}


/** True on a phone-wide screen (`PHONE`); follows the window when it changes (a turned phone, a resized window). */
function usePhone() {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && matchMedia(PHONE).matches)
  useEffect(() => {
    const m = matchMedia(PHONE), on = () => setPhone(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return phone
}
