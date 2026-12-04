'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChartGantt, Clapperboard, Drama, Footprints, MicVocal, Music, Newspaper } from 'lucide-react'
import { CATEGORIES, type Category, type Programme } from '@/lib/types'
import { byStart, indexProgramme, productions, toggle, upcoming, type Item, type Window } from '@/lib/plan'
import { cultureDay, dayLabel, fmt, shiftDate, stamp, weekday } from '@/lib/time'
import { DICTS, type Lang } from '@/lib/i18n'
import { LangProvider } from './i18n'
import { Masthead } from './masthead'
import { SiteFooter } from './site-footer'
import { Picture } from './picture'
import { CAT } from '@/lib/colors'
import { DayStrip } from './explorer/day-strip'
import { Overview } from './explorer/overview'
import { PlanPanel } from './explorer/plan-panel'
import { SeasonTimeline } from './explorer/season-timeline'
import { CardContext, EventCard, SCROLL_CLOSE, type CardData, type Drawer } from './explorer/event-card'
import { ContextCards, teaser } from './explorer/context-cards'
import { HalftoneField } from './explorer/halftone-field'
import { relation, Timeline } from './explorer/timeline'

/** `overview`: every production of the selection with its poster, dates and context note (`overview.tsx`). */
type View = 'timeline' | 'overview'
/** Hashes of the two views that the overview replaced: old links and bookmarks open it. */
const OLD_VIEWS = ['poster', 'context']
export type Now = { day: string; min: number }

const ICONS: Record<Category, typeof Drama> = { theatre: Drama, opera: MicVocal, dance: Footprints, concerts: Music, movies: Clapperboard }
const STORE = 'kulturprogramm.plans.v1'
/** The visitor's cities, a JSON array; no entry means all cities. */
const CITY_STORE = 'kulturprogramm.cities.v1'
/** Day buttons in the strip; the "later" button covers the rest of the horizon. */
const STRIP_DAYS = 7
/** Days ahead that the frontend shows (getProgramme() loads as many). */
const HORIZON_DAYS = 183
/**
 * Days right after the strip that count as a tail: a production that plays in the strip and has no date after the
 * strip beyond these days is not in "later" (a cinema's published week runs up to 3 days past the strip).
 */
const TAIL_DAYS = 3
/** Value of `day` when the "later" button is selected. */
const LATER = 'later'
/** Where an evening starts: the plan panel suggests events from here on. */
const EVENING: Window = [17 * 60, 25 * 60]
/** What the timeline shows after a page load: afternoon to evening, 15:00–21:30. */
const DEFAULT_WIN: Window = [15 * 60, 21 * 60 + 30]
/**
 * The "Nur ★" switch shows the best `STAR_SHARE` of each category's scored productions in the loaded programme
 * (`Context.score`), each with a score of at least `STAR_MIN`. Per category: the scale puts concerts lower than film and
 * stage (`SCORE_RULES` in the enricher), so one cut-off for all would show mostly films.
 */
const STAR_SHARE = 0.15
const STAR_MIN = 65

/**
 * `sharedId`: a shared link's performance (`/e/<id>`); the page opens on its day with its card open.
 * `start`: the server's clock (`cultureDay()` at the request). The server renders the programme of that day, so
 * search engines and readers without JavaScript get the full page, not a "loading" line. The browser then takes its
 * own clock and the saved cities (the same day, except in the minutes around a change of day).
 */
type GuideProps = { programme: Programme; lang: Lang; start: Now; sharedId?: string }

export default function Guide(props: GuideProps) {
  return <LangProvider lang={props.lang}><GuideBody {...props} /></LangProvider>
}

function GuideBody({ programme, lang, start, sharedId }: GuideProps) {
  const t = DICTS[lang]
  const byDay = useMemo(() => indexProgramme(programme), [programme])
  /**
   * The starred productions (IDs): per category, the best `STAR_SHARE` of the scored productions in the whole loaded
   * programme, rounded up, with a score of at least `STAR_MIN`. A tie with the last one is starred too. It does not
   * depend on the day, cities or categories, so a production keeps its star everywhere.
   */
  const starred = useMemo(() => {
    const byCat = new Map<Category, Map<string, number>>()
    for (const it of [...byDay.values()].flat()) {
      const score = programme.contexts?.[it.ev.productionId]?.score
      if (score == null) continue
      if (!byCat.has(it.category)) byCat.set(it.category, new Map())
      byCat.get(it.category)!.set(it.ev.productionId, score)
    }
    const out = new Set<string>()
    for (const prods of byCat.values()) {
      const scores = [...prods.values()].sort((a, b) => b - a)
      const cut = Math.max(scores[Math.ceil(scores.length * STAR_SHARE) - 1], STAR_MIN)
      for (const [id, score] of prods) if (score >= cut) out.add(id)
    }
    return out
  }, [byDay, programme.contexts])
  const itemById = useMemo(() => new Map([...byDay.values()].flat().map(i => [i.id, i])), [byDay])
  /** All performances of each production (same title at the same venue), keyed by performance ID. */
  const datesById = useMemo(() => new Map(productions([...byDay.values()].flat()).flatMap(pr => pr.dates.map(d => [d.id, pr.dates]))), [byDay])

  /**
   * The day the page opens on: today; with nothing left today in `cities` (late evening), tomorrow. A shared link:
   * its day (a past one shows today; its card offers the next dates).
   */
  const openingDay = (n: Now, cities: Set<string>) => {
    const shared = sharedId ? itemById.get(sharedId) : undefined
    if (shared) return shared.day <= n.day ? n.day : shared.day < shiftDate(n.day, STRIP_DAYS) ? shared.day : LATER
    const left = (byDay.get(n.day) ?? []).some(i => cities.has(i.venue.city) && upcoming(i, n.min))
    return left ? n.day : shiftDate(n.day, 1)
  }
  // first render from the server's clock (same on server and client, so hydration matches); the effect below corrects it
  const [now, setNow] = useState<Now>(start)
  const [day, setDay] = useState(() => openingDay(start, new Set(programme.venues.map(v => v.city))))
  /**
   * The pressed category buttons, as filters in a shop: none pressed shows every category; pressing one shows only
   * it, a second adds it, pressing a pressed one takes it away. Releasing the last one shows everything again.
   */
  const [cats, setCats] = useState<Set<Category>>(new Set())
  /** The "Nur ★" switch: on, the programme shows only the starred productions (`starred`). */
  const [top, setTop] = useState(false)
  /** Every city in the programme, in timeline order (getProgramme() sorts the venues by city). */
  const allCities = useMemo(() => [...new Set(programme.venues.map(v => v.city))], [programme.venues])
  const [cities, setCities] = useState<Set<string>>(() => new Set(allCities))
  const [win, setWin] = useState<Window>(DEFAULT_WIN) // what the timeline shows; nothing else depends on it
  const [plans, setPlans] = useState<Record<string, string[]>>({})
  const [view, setViewState] = useState<View>('timeline')
  /** The event card in the dialog; `open`: the drawer it opens with. */
  const [detail, setDetailState] = useState<{ it: Item; open?: Drawer } | null>(null)
  const setDetail = (it: Item | null, open?: Drawer) => setDetailState(it && { it, open })
  const dialog = useRef<HTMLDialogElement>(null)
  const loaded = useRef(false)

  /* clock, initial day and view, saved plans */
  useEffect(() => {
    const n = cultureDay(new Date())
    // the saved cities first: the start day depends on them
    let startCities = new Set(allCities)
    try {
      // keep only cities that still have events; if none is left, show all
      const saved = (JSON.parse(localStorage.getItem(CITY_STORE) ?? 'null') as string[] | null)?.filter(c => allCities.includes(c))
      if (saved?.length) { startCities = new Set(saved); setCities(startCities) }
    } catch { /* storage unavailable or broken: all cities */ }
    setNow(n); setDay(openingDay(n, startCities))
    // a shared link: its card
    const shared = sharedId ? itemById.get(sharedId) : undefined
    if (shared) setDetail(shared)
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, string[]>
      setPlans(Object.fromEntries(Object.entries(saved).filter(([d]) => d >= n.day)))
    } catch { /* storage unavailable: start empty */ }
    loaded.current = true
    const fromHash = () => {
      const v = location.hash.slice(1)
      if (v === 'timeline' || v === 'overview') setViewState(v)
      else if (OLD_VIEWS.includes(v)) setView('overview')
    }
    fromHash()
    const t = setInterval(() => setNow(cultureDay(new Date())), 60000)
    addEventListener('hashchange', fromHash)
    return () => { clearInterval(t); removeEventListener('hashchange', fromHash) }
  }, [])
  useEffect(() => { if (loaded.current) try { localStorage.setItem(STORE, JSON.stringify(plans)) } catch { /* ignore */ } }, [plans])
  // all cities is the default, so it is stored as no entry: a city added to the site later shows up
  useEffect(() => {
    if (!loaded.current) return
    try {
      if (cities.size === allCities.length) localStorage.removeItem(CITY_STORE)
      else localStorage.setItem(CITY_STORE, JSON.stringify(allCities.filter(c => cities.has(c))))
    } catch { /* ignore */ }
  }, [cities, allCities])
  useEffect(() => { if (!detail) dialog.current?.close(); else if (!dialog.current?.open) dialog.current?.showModal() }, [detail])
  // Scrolling the page closes the card, as the timeline's popover does (`timeline.tsx`): a modal dialog does not stop
  // the page behind it from scrolling, and a card left open over a page that moved on is in the way. Only a real
  // scroll counts (more than SCROLL_CLOSE px), not a small one from the tap that opened it. Scrolling inside the
  // card (a long card, the dates drawer) moves no page, so it keeps the card open.
  useEffect(() => {
    if (!detail) return
    const y0 = window.scrollY
    const close = () => { if (Math.abs(window.scrollY - y0) > SCROLL_CLOSE) setDetail(null) }
    window.addEventListener('scroll', close, { passive: true })
    return () => window.removeEventListener('scroll', close)
  }, [detail])

  const setView = (v: View) => { setViewState(v); try { history.replaceState(null, '', '#' + v) } catch { /* ignore */ } }
  const flipCat = (c: Category) => setCats(cs => {
    const next = new Set(cs)
    if (next.has(c)) next.delete(c); else next.add(c)
    return next
  })
  /* Cities work like the category buttons: all cities on is "nothing chosen", so the first tap shows only that city;
     later taps add or remove cities; turning off the last one shows all again. */
  const flipCity = (c: string) => setCities(cs => {
    if (cs.size === allCities.length) return new Set([c])
    const next = new Set(cs)
    if (next.has(c)) next.delete(c); else next.add(c)
    return next.size ? next : new Set(allCities)
  })

  /* derived state */
  const days = useMemo(() => (now ? Array.from({ length: STRIP_DAYS }, (_, i) => shiftDate(now.day, i)) : []), [now?.day])
  const laterFrom = now ? shiftDate(now.day, STRIP_DAYS) : '', laterTo = now ? shiftDate(now.day, HORIZON_DAYS - 1) : ''
  const isLater = day === LATER
  const nowMin = now && day === now.day ? now.min : null
  const scoreOf = (i: Item) => programme.contexts?.[i.ev.productionId]?.score ?? null
  /**
   * What the programme shows: the chosen categories in the chosen cities; with "Nur ★" on, only the starred
   * productions (`starred`; unscored ones are hidden). Picks always stay visible.
   */
  const shown = (it: Item) => (cats.size === 0 || cats.has(it.category)) && cities.has(it.venue.city)
    && (!top || starred.has(it.ev.productionId))
  /** Picked items of one day, in time order. */
  const planFor = (d: string) => (plans[d] ?? []).map(id => itemById.get(id)).filter((i): i is Item => !!i && i.day === d).sort(byStart)
  /* the "later" range: everything after the strip, up to the horizon; without tails: a production that plays in the
     strip and whose dates after it all fall in the first TAIL_DAYS days (the rest of a cinema week) */
  const laterItems = useMemo(() => {
    const tailEnd = laterFrom && shiftDate(laterFrom, TAIL_DAYS - 1)
    const tail = (it: Item) => {
      const all = datesById.get(it.id) ?? [it]
      return all.some(d => d.day >= days[0] && d.day < laterFrom) && all.every(d => d.day <= tailEnd)
    }
    return [...byDay].filter(([d]) => d >= laterFrom && d <= laterTo).flatMap(([, its]) => its).filter(it => !tail(it))
  }, [byDay, datesById, days, laterFrom, laterTo])
  // Cached (useMemo): these lists hold months of performances, and the season views cache their layout by
  // the list's identity. A new array on each render (the clock ticks every minute) made them lay out again.
  // Each list names everything it reads in its dependency array; a missing one shows stale data.
  const laterPool = useMemo(() => laterItems.filter(shown), [laterItems, cats, cities, top, starred])
  const laterPicks = useMemo(() => Object.keys(plans).filter(d => d >= laterFrom).sort().flatMap(planFor), [plans, laterFrom, itemById])
  const laterIds = useMemo(() => new Set(laterPicks.map(i => i.id)), [laterPicks])
  const laterVisible = useMemo(() => [...laterPool, ...laterPicks.filter(i => !shown(i))], [laterPool, laterPicks, cats, cities, top, starred])
  const laterWeekly = useMemo(() => laterFrom ? Array.from({ length: Math.ceil((HORIZON_DAYS - STRIP_DAYS) / 7) }, (_, w) => {
    const a = shiftDate(laterFrom, w * 7), b = shiftDate(laterFrom, w * 7 + 6)
    return laterPool.filter(i => i.day >= a && i.day <= b).length
  }) : [], [laterPool, laterFrom])
  const dayItems = byDay.get(day) ?? []
  const plan = isLater ? [] : planFor(day)
  const planIds = new Set(plan.map(i => i.id))
  const pool = dayItems.filter(shown)
  const visible = [...pool, ...plan.filter(i => !shown(i))]
  const ahead = visible.filter(i => upcoming(i, nowMin) || planIds.has(i.id))
  const started = visible.length - ahead.length
  const countOf = (d: string) => (byDay.get(d) ?? []).filter(i => shown(i) && upcoming(i, d === now?.day ? now.min : null)).length
  // "In focus": the upcoming performance with the highest score (`Context.score`) on the selected day,
  // or in the "later" range. Ties: the earlier one. It ignores the selected categories (it is a
  // recommendation), but not the cities: a city the visitor turned off is one they will not go to.
  // Nothing scored left on the day: no card.
  const focus = !now ? undefined : (isLater ? laterItems : dayItems)
    .filter(i => scoreOf(i) !== null && cities.has(i.venue.city) && upcoming(i, i.day === now.day ? now.min : null))
    .sort((a, b) => scoreOf(b)! - scoreOf(a)! || a.day.localeCompare(b.day) || byStart(a, b))[0]
  const focusNote = focus && programme.contexts?.[focus.ev.productionId]?.[lang]
  /**
   * The performances of the selection in time order: the whole selected day, also those that already started or
   * ended (the timeline shows which are still on), or the later range. The context cards show their notes.
   */
  const readItems = isLater
    ? [...laterPool].sort((a, b) => a.day.localeCompare(b.day) || byStart(a, b))
    : [...pool].sort(byStart)
  /**
   * The context cards: the notes of `readItems`; when it has none (a day without notes), the next day after it that
   * has some. `cardsNext`: they are from that day. The production "In focus" shows no card: it is already on the page.
   */
  const noted = (i: Item) => !!programme.contexts?.[i.ev.productionId]?.[lang] && i.ev.productionId !== focus?.ev.productionId
  const nextNoted = !now || readItems.some(noted) ? [] : [...byDay.keys()].filter(d => d > (isLater ? laterTo : day)).sort()
    .map(d => (byDay.get(d) ?? []).filter(i => shown(i) && noted(i)).sort(byStart))
    .find(its => its.length) ?? []
  const cardsNext = nextNoted.length > 0
  const cardItems = cardsNext ? nextNoted : readItems.filter(noted)
  const suggestion = ahead.filter(i => i.s >= EVENING[0]).sort((a, b) => a.s - b.s)[0] ?? ahead[0]

  /** Adds or removes a performance on its own day (not the selected one). */
  const onToggle = (id: string) => {
    const it = itemById.get(id)
    if (it) setPlans(ps => ({ ...ps, [it.day]: toggle(planFor(it.day).map(i => i.id), id) }))
  }
  /** "Merkzettel": every saved performance from today on, in date and time order, whatever day is selected. */
  const picks = Object.keys(plans).sort().flatMap(planFor)
  const showPicks = () => document.getElementById('my-evening')?.scrollIntoView({ behavior: 'smooth' })


  let hint: React.ReactNode = null
  if (now && day) {
    // the count of picks, then (timeline only) what to do; the overview explains itself, its cards carry the tap cues
    const picked = isLater ? laterPicks.length : plan.length
    const badge = picked > 0 && <b>{isLater ? t.saved(picked) : t.inEvening(picked)}</b>
    hint = view === 'timeline'
      ? <>{badge}{badge && ' '}{isLater ? t.hintSeasonTimeline : t.hintTimeline}</>
      : badge || null
  }
  // the event card relates an event to the picks of its own day
  const relationOf = (it: Item) => {
    const dayPlan = planFor(it.day)
    return relation(it, dayPlan, new Set(dayPlan.map(i => i.id)), it.day === now?.day ? now.min : null, t)
  }
  /**
   * What the event card needs about any performance; its dates are the upcoming performances of its production.
   * Cached: every event card reads it (`CardContext`), and a new object re-renders all of them.
   */
  const cardData: CardData = useMemo(() => ({
    dates: it => (datesById.get(it.id) ?? [it]).filter(d => d.id === it.id || !now || d.day > now.day || (d.day === now.day && d.s >= now.min)),
    relation: relationOf,
    picked: it => planFor(it.day).some(i => i.id === it.id),
    over: it => !!now && it.day < now.day,
    context: it => programme.contexts?.[it.ev.productionId],
  }), [datesById, now, plans, itemById, programme.contexts, t])

  return (
    <CardContext value={cardData}>
    <main id="top">
      <Masthead count={picks.length} showPicks={showPicks}
        cities={{ cities: allCities, selected: cities, onFlip: flipCity, onAll: () => setCities(new Set(allCities)) }} />
      <>
        {/* the headline is the answer: which day, how much is on */}
        <section className="x-hero">
          <div className="x-wrap">
            {/* printer's proof detail: colour bar on the blue bar */}
            <HalftoneField />
            <div className="x-herorow">
              {isLater
                ? <h1>{t.laterHead(dayLabel(laterFrom), dayLabel(laterTo))}<br /><em>{laterPool.length ? t.showsAhead(laterPool.length) : t.nothingAnnounced}</em></h1>
                : <h1>{t.dateline(nowMin !== null ? t.today : t.wdl[weekday(day)].toUpperCase(), dayLabel(day))}<br />
                    <em>{ahead.length ? (nowMin !== null ? t.toCome : t.on)(ahead.length) : t.nothingOn}</em></h1>}
              {/* in both views: the header stays the same, so the page does not jump when the view changes */}
              {focus && (
                <button className="feature x-focus" data-note={focusNote ? '' : undefined} onClick={() => setDetail(focus, focusNote ? 'context' : undefined)} aria-label={t.detailsFor(focus.ev.title)}>
                  <Picture image={focus.ev.image} category={focus.category} seed={focus.ev.title} key={focus.id} />
                  <span className="featuretop">{t.inFocus} / {t.cat[focus.category].tag}</span>
                  <span className="featurecap">
                    <small>{t.dateline(t.wdl[weekday(focus.day)].toUpperCase(), dayLabel(focus.day))}, {fmt(focus.s)} · {focus.venue.name}</small>
                    <strong>{focus.ev.title}</strong>
                    <ArrowUpRight size={22} />
                    {/* the start of its context note, as on the context cards; the card opens with the full note */}
                    {focusNote && <span className="x-focusnote">{teaser(focusNote, lang)}</span>}
                  </span>
                </button>
              )}
            </div>
            {/* the context notes of the selected day as small cards, above the day strip (both views, as "In focus") */}
            <ContextCards items={cardItems} day={day} next={cardsNext} contexts={programme.contexts ?? {}} onOpen={it => setDetail(it, 'context')} />
            <DayStrip days={days} selected={day} win={win} onSelect={setDay} countOf={countOf} itemsOf={d => (byDay.get(d) ?? []).filter(shown)}
              later={{ key: LATER, until: laterTo, count: laterPool.length, weekly: laterWeekly }} />
            <span className="x-colorbar" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /></span>
          </div>
        </section>

        {/* sticky control bar: stays in reach while you scroll the programme */}
        <div className="x-band">
          <div className="x-wrap x-bandrow">
            {/* dark: not pressed; white: pressed. None pressed shows every category */}
            <div className="filters x-cats" aria-label={t.categoriesGroup}>
              {CATEGORIES.map(c => {
                const Icon = ICONS[c]
                return <button key={c} aria-pressed={cats.has(c)} onClick={() => flipCat(c)} style={{ '--cat': CAT[c].color } as React.CSSProperties}><Icon size={17} strokeWidth={2.25} />{t.cat[c].label}</button>
              })}
            </div>
            <i className="x-star" aria-hidden="true" />
            <button className="x-top" role="switch" aria-checked={top} onClick={() => setTop(v => !v)} aria-label={t.topLabel}>
              <span className="x-switch" aria-hidden="true" />{t.topOnly}<i aria-hidden="true" />
            </button>
            <div className="x-views" role="group" aria-label={t.viewGroup}>
              <button aria-pressed={view === 'timeline'} onClick={() => setView('timeline')}><ChartGantt size={16} />{t.timeline}</button>
              <button aria-pressed={view === 'overview'} onClick={() => setView('overview')}><Newspaper size={16} />{t.overview}</button>
            </div>
          </div>
        </div>

        <section className="directory" id="guide">
          {programme.demo && <p className="x-demo">{t.demo}</p>}
          {/* the hint line: the count of picks, and on the timeline what to do there; the overview shows it only with picks */}
          {hint && <p className="x-hint">{hint}</p>}
          {programme.updatedAt && <p className="x-updated">{t.updated(stamp(new Date(programme.updatedAt)))}</p>}

          {view === 'overview' ? (
            <Overview items={isLater ? laterVisible : ahead} mode={isLater ? 'later' : 'day'} day={day} today={now.day} horizon={HORIZON_DAYS} range={isLater ? [laterFrom, laterTo] : [day, day]}
              contexts={programme.contexts ?? {}} planIds={isLater ? laterIds : planIds} started={isLater ? 0 : started}
              emptyText={isLater ? t.seasonEmpty : t.overviewEmpty} onToggle={onToggle} onOpen={setDetail} onTimeline={() => setView('timeline')} />
          ) : isLater ? (
            <SeasonTimeline venues={programme.venues} items={laterVisible} from={laterFrom} to={laterTo} planIds={laterIds} onToggle={onToggle} />
          ) : <>
            <Timeline venues={programme.venues} items={visible} overviewItems={pool} win={win} nowMin={nowMin}
              plan={plan} planIds={planIds} onToggle={onToggle} onWindow={setWin} />
          </>}

          {now && <PlanPanel picks={picks} today={now.day} horizon={HORIZON_DAYS} suggestion={isLater ? undefined : suggestion} onToggle={onToggle} onOpen={setDetail} />}
        </section>
      </>
      <SiteFooter lang={lang} cities={allCities} />

      {/* the event card of the overview, "In focus", the context cards and "Merkzettel"; the timelines show the same card in a popover */}
      <dialog ref={dialog} className="x-carddialog" aria-label={detail?.it.ev.title || t.details} onCancel={() => setDetail(null)} onClick={e => { if (e.target === dialog.current) setDetail(null) }}>
        {detail && <EventCard key={detail.it.id} it={detail.it} open={detail.open} onToggle={id => { onToggle(id); setDetail(null) }} onClose={() => setDetail(null)} />}
      </dialog>
    </main>
    </CardContext>
  )
}
