'use client'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Bookmark, Check, Share, X } from 'lucide-react'
import { ownName, spanLabel, type Item } from '@/lib/plan'
import { dayLabel, daysBetween, fmt, shiftDate, weekday } from '@/lib/time'
import { shareLine, sharePath } from '@/lib/share'
import { useLang, useT } from '../i18n'
import type { Category, Context } from '@/lib/types'
import type { Dict } from '@/lib/i18n'
import { Picture } from '../picture'
import { CAT } from '@/lib/colors'
import { MOUTH, NARRATOR, Narrator } from './mascots'
import { track } from '@/lib/track'
import { teaser } from './context-cards'

export type Relation = { text: string; strong: boolean } | null

/**
 * What the event card needs to know about any performance, also one on another day: the card
 * can show any date of its production. Guide provides it; without it the card shows no dates.
 */
export type CardData = {
  /** The upcoming performances of the production of `it` (same title at the same venue), in time order, `it` included. */
  dates: (it: Item) => Item[]
  /** How a performance relates to the picks of its own day (relation() in timeline.tsx). */
  relation: (it: Item) => Relation
  picked: (it: Item) => boolean
  /** On a past day: only a shared link opens such a card. */
  over: (it: Item) => boolean
  /** The context note of the production; undefined when it was not looked up yet. */
  context: (it: Item) => Context | undefined
}
/** The two drawers of the event card; one is open at a time. */
export type Drawer = 'dates' | 'context'

export const CardContext = createContext<CardData | null>(null)

/** Pixels of page (or timeline) scrolling that close an open event card, in the dialog and in the timelines' popover. */
export const SCROLL_CLOSE = 120
/**
 * A tap outside an open card only closes it. The timelines note when (`performance.now()`), so that the click that
 * follows the tap on a bar does not open that bar's card at once.
 */
export const TAP_CLOSE_MS = 600

/** Screens up to this width (phones) open a drawer inside the card; wider ones beside or over it. Same as explorer.css. */
const IN_CARD = '(max-width: 700px)'

/** True on screens that open the drawers inside the card (`IN_CARD`); follows changes, such as a phone turned on its side. */
function useInCard() {
  const [inCard, setInCard] = useState(false)
  useEffect(() => {
    const mq = matchMedia(IN_CARD)
    const update = () => setInCard(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return inCard
}

/**
 * The detail card of one event, the same everywhere: the timelines show it in a popover beside
 * the clicked bar, the poster view and the "In focus" card in a dialog. The container positions
 * it; picking or removing the event closes it.
 * A date in the dates drawer changes the shown performance in place (`shown`); the card stays
 * where it is and the drawer's grid keeps starting at the day of `it`, the clicked performance.
 */
export function EventCard({ it, onToggle, onClose, open }: {
  it: Item
  /** Adds or removes a performance (the shown one, which can differ from `it`). */
  onToggle: (id: string) => void
  onClose: () => void
  /** The drawer to open with the card: `dates` ("+N" in "Merkzettel"), `context` (the context cards). */
  open?: Drawer
}) {
  const t = useT(), lang = useLang()
  const data = useContext(CardContext)
  const [shown, setShown] = useState(it)
  const all = data ? data.dates(it) : []
  const others = all.filter(d => d.id !== shown.id)
  const over = (d: Item) => data?.over(d) ?? false
  const rel = data?.relation(shown) ?? null, picked = data?.picked(shown) ?? false
  const context = data?.context(shown)
  // one drawer at a time; a past performance (from a shared link) opens with its next dates, the grid starting at the first of them;
  // `open` opens a drawer too
  const [drawer, setDrawer] = useState<Drawer | null>(() =>
    (open === 'dates' || over(it)) && all.length > 1 ? 'dates' : open === 'context' && context ? 'context' : null)
  const toggle = (d: Drawer) => {
    if (drawer !== d) track(d === 'dates' ? 'card-dates' : 'card-kontext', shown)
    setDrawer(open => open === d ? null : d)
  }
  const inCard = useInCard()
  const note = context?.[lang] ?? null
  // the dates block: a short run (all dates within SHORT_DAYS) shows its two-week grid in place and has no drawer
  const short = all.length > 1 && daysBetween(all[0].day, all[all.length - 1].day) < SHORT_DAYS
  const last = all.length > 1 && shown.id === all[all.length - 1].id && !over(shown)
  const runLabel = all.length < 2 ? t.onlyDate : last ? `${t.runDates(all.length)} · ${t.runLast}` : t.runDates(all.length)
  const [copied, setCopied] = useState(false)
  /** Phones open their share menu; elsewhere the link is copied. */
  const share = async () => {
    track('card-share', shown)
    const url = location.origin + sharePath(lang, shown.id)
    // draw the link preview now, so it is ready when the chat app asks for it
    fetch(`${sharePath(lang, shown.id)}/preview.jpg`).catch(() => {})
    if ('share' in navigator && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title: shown.ev.title, text: `${shown.ev.title} – ${shareLine(t, shown.day, shown.s, shown.venue)}`, url }) } catch { /* closed */ }
      return
    }
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* clipboard blocked: nothing to show */ }
  }
  // The drawer opens beside the card if the window has room for it, else over the card.
  // `room` is the free width right of the card: the context drawer grows into it (explorer.css).
  const [onTop, setOnTop] = useState(false)
  const [room, setRoom] = useState(0)
  const wrap = useRef<HTMLDivElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!drawer) return
    // measure in the next frame: a dialog shows the card only after this effect, still before that frame is painted
    const id = requestAnimationFrame(() => {
      const r = wrap.current?.getBoundingClientRect()
      if (r) { setOnTop(r.right + r.width + 8 > window.innerWidth); setRoom(window.innerWidth - r.right - 13) }
      closeBtn.current?.focus()
    })
    return () => cancelAnimationFrame(id)
  }, [drawer])
  /** The open drawer's content, the same inside the card (phones) and beside it. */
  const body = drawer === 'dates' && data && others.length > 0 && !short
    ? { label: t.otherDates, close: t.closeDates, content: <OtherDates shown={shown} all={all} onShow={setShown} /> }
    : drawer === 'context' && context
      ? { label: t.context, close: t.closeContext, content: <ContextNote context={context} category={shown.category} productionId={shown.ev.productionId} /> }
      : null

  // Phones: a drawer opens inside the card, between the details and the buttons, which stay at the card's bottom edge
  // (sticky, explorer.css). The card then scrolls: for the dates to its kicker line (details and drawer in view, the poster
  // one scroll up), for Kontext to its bottom (the whole note in view, no scrolling by hand). The first time without animation (the card opens on a drawer), later smoothly.
  const card = useRef<HTMLDivElement>(null), kicker = useRef<HTMLElement>(null)
  const inset = useRef<HTMLElement>(null), btns = useRef<HTMLDivElement>(null)
  const scrolled = useRef(false)
  useEffect(() => {
    if (!inCard || !drawer) return
    const id = requestAnimationFrame(() => {
      const c = card.current, k = kicker.current
      if (!c || !k) return
      const smooth = scrolled.current && !matchMedia('(prefers-reduced-motion: reduce)').matches
      // Kontext: to the bottom, so the whole note and its narrator are in view; dates: to the kicker
      c.scrollTo({ top: drawer === 'context' ? c.scrollHeight : k.offsetTop - 13, behavior: smooth ? 'smooth' : 'instant' })
      scrolled.current = true
    })
    return () => cancelAnimationFrame(id)
  }, [inCard, drawer])
  /**
   * The perforation's two notches (explorer.css, `--cut`): a mask on the card cuts a half circle at each end of the
   * drawer's dashed top line. The line moves when the card scrolls, so this runs after each render and on each scroll.
   * A line out of view (above the card, or behind the buttons) gets no notches.
   */
  const placeCut = () => {
    const c = card.current, i = inset.current
    if (!c) return
    if (!i) { c.style.removeProperty('--cut'); return }
    const y = i.offsetTop - c.scrollTop + 0.75 // the middle of the 1.5 px line
    const bottom = c.clientHeight - (btns.current?.offsetHeight ?? 0)
    c.style.setProperty('--cut', y > 0 && y < bottom ? `${y}px` : '-20px')
  }
  useLayoutEffect(placeCut)

  return (
    <div className="x-cardwrap" ref={wrap}>
      <div className="x-card" ref={card} onScroll={placeCut}>
        <button className="x-popclose" aria-label={t.close} onClick={() => { track('card-close', shown); onClose() }}><X size={15} /></button>
        <div className="x-popphoto"><Picture image={shown.ev.image} category={shown.category} seed={shown.ev.title} key={it.id} peek={shown.ev.title} onPeek={() => track('card-preview', shown)} /></div>
        <small ref={kicker}>{t.cat[shown.category].tag} / {t.dateline(t.wdl[weekday(shown.day)].toUpperCase(), dayLabel(shown.day))}</small>
        <div className="x-tt">{shown.ev.title}</div>
        <div className="x-tm">{spanLabel(shown, t)}<br />{ownName(shown.venue) && <>{shown.venue.organizer}<br /></>}{shown.venue.name} · {shown.venue.city}{shown.ev.price && <> · {shown.ev.price}</>}</div>
        {/* the dates block (always: its label says how many dates, the last one, or the only one) and the Kontext door.
            Long runs: the next three months, a door to the month calendars; short runs and a single date: the two-week grid */}
        {data && (
          <div className="x-doors">
            {all.length < 2
              ? <div className="x-door x-doorstill"><small>{runLabel}</small><DayGrid shown={shown} all={all} onShow={setShown} /></div>
              : short
                ? <div className="x-door x-doorstill"><small>{runLabel}</small><DayGrid shown={shown} all={all} onShow={setShown} /></div>
                : <button className="x-door" onClick={() => toggle('dates')} aria-expanded={drawer === 'dates'}>
                    <small>{runLabel}</small>
                    <ThreeMonths shown={shown} all={all} />
                    <span className="x-ovgo" aria-hidden="true"><ArrowRight size={16} strokeWidth={2.5} /></span>
                  </button>}
            {note && (
              <button className="x-door x-doornote" onClick={() => toggle('context')} aria-expanded={drawer === 'context'}>
                <small>{t.context}</small>
                <span>{teaser(note, lang)}</span>
                <span className="x-ovgo" aria-hidden="true"><ArrowRight size={16} strokeWidth={2.5} /></span>
              </button>
            )}
          </div>
        )}
        {shown.ev.note && <p className="x-tm">{shown.ev.note}</p>}
        {over(shown)
          ? <p className="x-rel">{others.length ? t.overNextDates : t.over}</p>
          : rel && <p className={rel.strong ? 'x-rel' : 'x-rel x-rel-muted'}>{rel.text}</p>}
        {/* phones: the open drawer, inside the card behind a perforation (`placeCut`) */}
        {inCard && body && <section className="x-inset" ref={inset} aria-label={body.label}>{body.content}</section>}
        <div className="x-popbtns" ref={btns}>
          {shown.ev.url && <a href={shown.ev.url} target="_blank" rel="noopener noreferrer" onClick={() => track('card-tickets', shown)}>{t.tickets}<ArrowUpRight size={15} /></a>}
          {!over(shown) && (
            <button onClick={() => { track(picked ? 'card-remove' : 'card-add', shown); onToggle(shown.id) }} aria-pressed={picked}>
              <Bookmark size={15} fill={picked ? 'currentColor' : 'none'} />{picked ? t.removeShort : t.pick}
            </button>
          )}
          <button className={copied ? 'x-copied' : undefined} onClick={share} aria-live="polite">
            {copied ? <Check size={15} /> : <Share size={15} />}
            {/* both labels share one grid cell, so the button is as wide as the longer one and does not move */}
            <span className="x-swap"><span data-off={copied || undefined}>{t.share}</span><span data-off={!copied || undefined}>{t.linkCopied}</span></span>
          </button>
        </div>
      </div>
      {!inCard && body && (
        <section className={['x-drawer', drawer === 'context' && 'x-drawer-note', onTop && 'x-drawer-over'].filter(Boolean).join(' ')}
          aria-label={body.label} style={drawer === 'context' ? { '--room': `${room}px` } as React.CSSProperties : undefined}>
          <button className="x-popclose" ref={closeBtn} aria-label={body.close} onClick={() => setDrawer(null)}><X size={15} /></button>
          {body.content}
        </section>
      )}
    </div>
  )
}

/**
 * The long run's preview, in the style of the two-week grid: the next three months from the first date, a framed cell
 * each (name on top), a square per day (Monday first), filled where there is a performance; the shown day's month is
 * the light cell, the shown day an ink square. The door opens the drawer with all months.
 */
function ThreeMonths({ shown, all }: { shown: Item; all: Item[] }) {
  const t = useT(), on = new Set(all.map(d => d.day))
  const next = (m: string) => shiftDate(`${m}-28`, 7).slice(0, 7)
  const m0 = all[0].day.slice(0, 7), months = [m0, next(m0), next(next(m0))]
  return (
    <div className="x-cal x-cal2" aria-hidden="true" style={{ '--cat': `var(--cat-${shown.category})` } as React.CSSProperties}>
      {months.map(m => {
        const [y, mm] = m.split('-').map(Number)
        const lead = (weekday(`${m}-01`) + 6) % 7, length = new Date(Date.UTC(y, mm, 0)).getUTCDate()
        const days = Array.from({ length }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`)
        const cls = shown.day.startsWith(m) ? 'x-calsel' : days.some(d => on.has(d)) ? 'x-calon' : undefined
        return <div key={m} className={cls}>
          <span>{t.months[mm - 1]}</span>
          <span className="x-calm">
            {Array.from({ length: lead }, (_, i) => <b key={'e' + i} />)}
            {days.map(day => <i key={day} className={day === shown.day ? 'x-minisel' : on.has(day) ? 'x-minion' : undefined} />)}
          </span>
        </div>
      })}
    </div>
  )
}

/** Days in the short run's grid. A production whose dates all fit in it shows the grid in the card, else three months and a drawer. */
const SHORT_DAYS = 14

/**
 * The dates drawer (long runs only): the times as a rule ("usually 19:30 · Sundays 16:00") and its exceptions, then one small calendar
 * per month from the first date to the last, an even number (small multiples). A day with a performance is filled in the category
 * colour, the shown one in paper. A tap on a day shows its performance; on a day with two, the one not shown.
 */
function OtherDates({ shown, all, onShow }: {
  shown: Item
  /** All upcoming performances of the production, `shown` included, in time order. */
  all: Item[]
  onShow: (d: Item) => void
}) {
  const t = useT(), cat = CAT[shown.category]
  const byDay = new Map<string, Item[]>()
  for (const d of all) byDay.set(d.day, [...(byDay.get(d.day) ?? []), d])
  const first = all[0].day, last = all[all.length - 1].day
  const months: string[] = []
  for (let m = first.slice(0, 7); m <= last.slice(0, 7); m = shiftDate(`${m}-28`, 7).slice(0, 7)) months.push(m)
  // two months per row: an odd count gets the next month too, so no row is half empty
  if (months.length % 2) months.push(shiftDate(`${months[months.length - 1]}-28`, 7).slice(0, 7))
  const when = (d: Item) => `${t.wd[weekday(d.day)]} ${dayLabel(d.day)} ${fmt(d.s)}`

  return <>
    <small>{t.otherDates}</small>
    <p className="x-times">{timeRule(t, byDay)}</p>
    <div className="x-months" role="group" aria-label={t.calendarLabel}>
      {months.map(m => {
        const [y, mm] = m.split('-').map(Number)
        const lead = (weekday(`${m}-01`) + 6) % 7, length = new Date(Date.UTC(y, mm, 0)).getUTCDate()
        return <div key={m} className="x-month">
          <small>{t.months[mm - 1]}</small>
          <div>
            {[1, 2, 3, 4, 5, 6, 0].map(w => <span key={'w' + w} className="x-wd" aria-hidden="true">{t.wd[w].slice(0, 1)}</span>)}
            {Array.from({ length: lead }, (_, i) => <span key={'e' + i} />)}
            {Array.from({ length }, (_, i) => {
              const day = `${m}-${String(i + 1).padStart(2, '0')}`, on = byDay.get(day) ?? []
              const target = on.find(d => d.id !== shown.id)
              if (!on.length) return <span key={day} className="x-off">{i + 1}</span>
              const style = day === shown.day ? undefined : { background: cat.color, color: cat.ink }
              const cls = day === shown.day ? 'x-calsel' : undefined
              return target
                ? <button key={day} className={cls} style={style} onClick={() => onShow(target)} aria-label={t.openDate(when(target))}>{i + 1}</button>
                : <span key={day} className={cls} style={style} aria-current="true">{i + 1}</span>
            })}
          </div>
        </div>
      })}
    </div>
  </>
}

/**
 * The short run's dates, in the card: a two-week grid from the first date, a cell per day (weekday, date) with one square
 * per performance; the shown day in paper. A tap on a cell shows its performance (on a day with two, the one not shown).
 */
function DayGrid({ shown, all, onShow }: { shown: Item; all: Item[]; onShow: (d: Item) => void }) {
  const t = useT(), first = all[0].day
  const when = (d: Item) => `${t.wd[weekday(d.day)]} ${dayLabel(d.day)} ${fmt(d.s)}`
  return (
    <div className="x-cal" role="group" aria-label={t.calendarDaysLabel} style={{ '--cat': `var(--cat-${shown.category})` } as React.CSSProperties}>
      {Array.from({ length: SHORT_DAYS }, (_, i) => shiftDate(first, i)).map(day => {
        const on = all.filter(d => d.day === day), target = on.find(d => d.id !== shown.id)
        const label = <><span>{t.wd[weekday(day)]}<br />{+day.slice(8)}</span><span>{on.map(d => <i key={d.id} />)}</span></>
        return day === shown.day || !target
          ? <div key={day} className={day === shown.day ? 'x-calsel' : undefined}>{label}</div>
          : <button key={day} onClick={() => onShow(target)} aria-label={t.openDate(when(target))}>{label}</button>
      })}
    </div>
  )
}

/**
 * The times of a production as one rule: the most common day's times ("usually 19:30"), then each weekday whose days
 * (at least 80 %) share other times ("Sundays 16:00"), then up to 3 single dates that fit neither, then "+N more".
 * A day with two performances has both times ("15:00 and 19:30").
 */
function timeRule(t: Dict, byDay: Map<string, Item[]>): React.ReactNode {
  const times = (on: Item[]) => on.map(d => fmt(d.s)).join(` ${t.and} `)
  const days = [...byDay].map(([day, on]) => ({ day, w: weekday(day), times: times(on) }))
  const most = (xs: string[]) => {
    const n = new Map<string, number>()
    for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1])[0]
  }
  const usual = most(days.map(d => d.times))[0]
  const parts: string[] = [], covered = new Set<string>()
  for (const w of [1, 2, 3, 4, 5, 6, 0]) {
    const on = days.filter(d => d.w === w)
    if (on.length < 2) continue
    const [times, n] = most(on.map(d => d.times))
    if (times === usual || n < on.length * 0.8) continue
    parts.push(`${t.onWeekdays[w]} ${times}`)
    on.filter(d => d.times === times).forEach(d => covered.add(d.day))
  }
  const odd = days.filter(d => d.times !== usual && !covered.has(d.day))
  for (const d of odd.slice(0, 3)) parts.push(`${dayLabel(d.day)} ${d.times}`)
  if (odd.length > 3) parts.push(t.timesMore(odd.length - 3))
  return <><b>{t.timesUsual(usual)}</b>{parts.map(p => <span key={p}> · {p}</span>)}</>
}

/**
 * The context drawer: the note as a whispered speech bubble, its narrator below it (`NARRATOR`:
 * Ticket for films, Opernglas for opera, else the Souffleur). A note is labelled as AI-generated. Without a note (the
 * enricher found nothing) the narrator says one of the fixed lines, the same one for a production
 * every time; those are written by hand and carry no label.
 */
function ContextNote({ context, category, productionId }: { context: Context; category: Category; productionId: string }) {
  const t = useT(), lang = useLang(), name = NARRATOR[category]
  const pick = [...productionId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % t.contextNothing.length
  const note = context[lang]
  return <>
    <small>{t.contextHead}</small>
    <div className="x-bubble">
      <p>{note ?? t.contextNothing[pick]}</p>
      {note && <small className="x-ai">{t.aiGenerated}</small>}
      <Tail to={MOUTH[name]} />
    </div>
    <div className="x-narrator">
      <Narrator category={category} />
      <div><b>{t.narrator[name].name}</b><span>{t.narrator[name].about}</span></div>
    </div>
  </>
}

/**
 * The dashed tail of the speech bubble, from the bubble's bottom edge to the narrator's mouth.
 * `to` is the mouth in the narrator drawing, which starts 6 px above the bubble's bottom edge
 * (`.x-narrator` in explorer.css) at the bubble's left edge.
 */
function Tail({ to: [x, y] }: { to: readonly [number, number] }) {
  // the tail starts 1.5 px above the bubble edge (it covers the border) and ends at the mouth
  const base = [x + 6, x + 26], tip = y - 6 + 1.5
  return (
    <svg className="x-tail" width={base[1] + 2} height={tip + 2} aria-hidden="true">
      <path d={`M${base[0]} 0 L${x} ${tip} L${base[1]} 0 Z`} fill="var(--yellow)" />
      <path d={`M${base[0]} 0 L${x} ${tip} L${base[1]} 0`} fill="none" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="4 3" />
      <path d={`M${base[0] + 1} .75 H${base[1] - 1}`} stroke="var(--yellow)" strokeWidth="3" />
    </svg>
  )
}
