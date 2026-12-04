'use client'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Venue } from '@/lib/types'
import { groupVenues, ownName, productions, timeRange, type Item } from '@/lib/plan'
import { dayLabel, daysBetween, shiftDate, weekday } from '@/lib/time'
import { useT } from '../i18n'
import { CAT, CAT_DARK, PALETTE } from '@/lib/colors'
import { EventCard, SCROLL_CLOSE, TAP_CLOSE_MS } from './event-card'
import { track } from '@/lib/track'
import { fitText, TRACK, typeAt, useMeasure, width, wrapText } from './svg-text'
import { BASE_W, MAX_ZOOM, MIN_W, NARROW } from './timeline'
import { useKeepInView } from './keep-in-view'

/* Geometry (logical px, scaled by Z like the day timeline) */
const GUTTER = 200, R = 20, TOP = 52, LANE = 24, MARK_H = 11
/** Screen pixels around a square that still hit it (a fingertip); the nearest square in reach wins. */
const REACH = 16
/** Phones: the title sits on its own row above the marks, and each day gets at least DAY_PX. */
const TITLE_ROW = 17, DAY_PX = 5
const { ink: INK, grey: GREY, card: CARD, rule: RULE, ruleFaint: RULE_FAINT } = PALETTE

type Float = { x: number; y: number }
/** `text`: the label shortened to its room; `back`: the width of a heading's backing. */
type Row = { kind: 'city' | 'organizer' | 'venue' | 'lane'; label: string; text: string; y: number; h: number; alt?: boolean; x?: number; back?: number; key?: string }
/** Two decimals: the path strings stay short. */
const r2 = (n: number) => Math.round(n * 100) / 100

export type SeasonTimelineProps = {
  venues: Venue[]
  /** Performances in the range (category filter applied), plus saved ones. */
  items: Item[]
  /** First and last day of the range (YYYY-MM-DD). */
  from: string
  to: string
  planIds: Set<string>
  onToggle: (id: string) => void
}

/** Months ahead: one line per production, one square per performance. */
export function SeasonTimeline(p: SeasonTimelineProps) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  /** When a tap outside closed the card (`performance.now()`); see `TAP_CLOSE_MS`. */
  const closedAt = useRef(-Infinity)
  const [cw, setCw] = useState(1100) // CSS px available for the chart
  const measured = useMeasure()
  const [narrow, setNarrow] = useState(false)
  const svg = useRef<SVGSVGElement>(null)
  const [tip, setTip] = useState<(Float & { it: Item }) | null>(null)
  // `fitted` is set once the popover has been measured and, if needed, moved on screen
  const [pop, setPop] = useState<(Float & { id: string; fitted?: boolean }) | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const n = el.clientWidth <= NARROW
      setNarrow(n)
      setCw(n ? el.clientWidth : Math.max(MIN_W, el.clientWidth))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // a popover that would stick out of the window is centred instead
  useLayoutEffect(() => {
    const el = popRef.current
    if (!pop || pop.fitted || !el) return
    const r = el.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight, m = 8
    const inside = r.left >= m && r.top >= m && r.right <= vw - m && r.bottom <= vh - m
    setPop(inside ? { ...pop, fitted: true } : { ...pop, fitted: true, x: Math.max(m, (vw - r.width) / 2), y: Math.max(m, (vh - r.height) / 2) })
  }, [pop])
  // a popover that grows later (a drawer opens in the card) moves up to stay in view
  useKeepInView(popRef, pop?.id, top => setPop(p => p && { ...p, y: top }))
  // close the popover on outside click, Escape or a real scroll
  useEffect(() => {
    if (!pop) return
    // any tap outside the card closes it, also one on a performance: that tap opens no card (`closedAt`)
    const down = (e: PointerEvent) => { if (!popRef.current?.contains(e.target as Node)) { closedAt.current = performance.now(); setPop(null) } }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setPop(null) }
    const b = box.current, y0 = window.scrollY, x0 = b?.scrollLeft ?? 0
    const close = () => { if (Math.abs(window.scrollY - y0) > SCROLL_CLOSE || Math.abs((b?.scrollLeft ?? 0) - x0) > SCROLL_CLOSE) setPop(null) }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    window.addEventListener('scroll', close, { passive: true })
    b?.addEventListener('scroll', close, { passive: true })
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); window.removeEventListener('scroll', close); b?.removeEventListener('scroll', close) }
  }, [pop])

  const nDays = daysBetween(p.from, p.to) + 1
  // desktop: zoomed like the day timeline; phones: no gutter, scrolls sideways at DAY_PX per day
  const L = narrow ? 12 : GUTTER
  const Z = narrow ? 1 : Math.min(MAX_ZOOM, Math.max(1, cw / BASE_W))
  const W = narrow ? Math.max(cw, L + nDays * DAY_PX + R) : cw / Z
  const k = (W - L - R) / nDays // px per day
  const xd = (day: string) => L + (daysBetween(p.from, day) + 0.5) * k
  // a mark is at most one day wide, so performances on consecutive days never overlap
  const mw = Math.max(2.5, Math.min(9, k - 1.5))
  const head = narrow ? TITLE_ROW : 0

  /* rows: city → organizer → venue → one lane per production */
  const layout = useMemo(() => {
    const { F } = typeAt(Z)
    const prods = productions(p.items)
    const rows: Row[] = [], laneY = new Map<string, number>()
    /** Per production: the performance at each day index (the last of a day, as it is drawn on top). */
    const at = new Map<string, Map<number, Item>>()
    for (const pr of prods) at.set(pr.key, new Map(pr.dates.map(d => [daysBetween(p.from, d.day), d])))
    let y = TOP
    for (const { city, organizers } of groupVenues(p.venues)) {
      const os = organizers
        .map(o => ({ o, vs: o.venues
          .map(({ v, label }) => ({ v, label, ps: prods.filter(pr => pr.venue.id === v.id).sort((a, b) => a.dates[0].day.localeCompare(b.dates[0].day) || a.title.localeCompare(b.title)) }))
          .filter(r => r.ps.length) }))
        .filter(r => r.vs.length)
      if (!os.length) continue
      rows.push({ kind: 'city', label: city, text: city.toUpperCase(), y, h: 30 }); y += 30
      for (const { o, vs } of os) {
        rows.push({ kind: 'organizer', label: o.organizer, text: fitText(o.organizer, W - 24, F.ui), y, h: 22, back: Math.min(width(o.organizer, F.ui), W - 24) + 8 }); y += 22
        for (const { label, ps } of vs) {
          if (label) { rows.push({ kind: 'venue', label, text: fitText(label, W - 24, F.text), y, h: 18, back: Math.min(width(label, F.text), W - 24) + 8 }); y += 18 }
          ps.forEach((pr, i) => {
            const h = head + LANE
            // phones: the title starts at the first performance, so it scrolls along with its marks
            const x = narrow ? Math.max(L, xd(pr.dates[0].day) - mw / 2) : 20
            rows.push({ kind: 'lane', label: pr.title, text: fitText(pr.title, narrow ? W - R - x : L - 40, F.title), y, h, alt: i % 2 === 1, x, key: pr.key })
            laneY.set(pr.key, y + head); y += h
          })
          y += 4
        }
      }
      y += 6
    }
    return { rows, prods, laneY, at, H: Math.max(y + 20, TOP + 120) }
    // xd and mw follow from W, L and the range
  }, [p.items, p.venues, head, narrow, W, L, Z, p.from, p.to, measured])
  const H = layout.H

  const selId = pop?.id

  /*
   * The chart, cached: a hover tooltip or a popover position does not draw it again. Each production is
   * one hit area (`data-lane`) and one <path> per mark style, not some elements per performance: with
   * months of dates, thousands of small elements made each render and each DOM change slow.
   */
  const chart = useMemo(() => {
    const { T, F } = typeAt(Z)
    /* axis: month starts (labelled) and Mondays (dashed) */
    const months: { x: number; label: string }[] = [], mondays: number[] = []
    for (let i = 0; i < nDays; i++) {
      const d = shiftDate(p.from, i), x = L + i * k
      if (i === 0 || d.endsWith('-01')) {
        // drop the previous label when it has no room (the range starts a few days before a new month)
        if (months.length && x - months[months.length - 1].x < 70) months.pop()
        const m = +d.slice(5, 7)
        months.push({ x, label: t.months[m - 1] + (m === 1 || i === 0 ? ' ' + d.slice(0, 4) : '') })
      }
      if (weekday(d) === 1) mondays.push(x)
    }
    /** One mark as a path segment, centred on (x, y). */
    const box = (x: number, y: number) => `M${r2(x - mw / 2)} ${r2(y - MARK_H / 2)}h${r2(mw)}v${MARK_H}h${r2(-mw)}z`
    return (
      <svg ref={svg} width={W * Z} height={H * Z} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t.seasonLabel}>
        {/* grid */}
        {mondays.map(x => <line key={x} x1={x} x2={x} y1={TOP - 8} y2={H - 12} stroke={RULE_FAINT} strokeDasharray="2 3" />)}
        {months.map(m => <g key={m.x}>
          <line x1={m.x} x2={m.x} y1={TOP - 26} y2={H - 12} stroke={RULE} />
          <text x={m.x + 5} y={TOP - 14} {...T.label} letterSpacing={TRACK}>{m.label.toUpperCase()}</text>
        </g>)}
        {!narrow && <line x1={L - 10} x2={L - 10} y1={TOP - 26} y2={H - 12} stroke={INK} />}

        {/* rows */}
        {layout.rows.map((r, i) => r.kind === 'city'
          ? <Fragment key={i}>
              <line x1={12} x2={W - R} y1={r.y + 24} y2={r.y + 24} stroke={INK} strokeWidth={1.5} />
              <text x={12} y={r.y + 18} {...T.label} letterSpacing={TRACK}>{r.text}</text>
            </Fragment>
          : r.kind === 'organizer' || r.kind === 'venue'
            // headings run across the gutter line: a card-coloured backing keeps them readable
            ? <Fragment key={i}>
                <rect x={8} y={r.y + 3} width={r.back} height={r.h - 5} fill={CARD} />
                {r.kind === 'organizer'
                  ? <text x={12} y={r.y + 16} {...T.ui}>{r.text}</text>
                  : <text x={12} y={r.y + 13} {...T.text} fill={GREY}>{r.text}</text>}
              </Fragment>
            : <Fragment key={i}>
                {r.alt && <rect x={0} y={r.y} width={W} height={r.h} fill={INK} opacity={0.035} />}
                <text x={r.x} y={r.y + (narrow ? 13 : 17)} {...T.title}>{r.text}</text>
                {/* the title opens the card of the production's first performance here (`hitAt`): a bigger target than a square */}
                <rect data-title={r.key} x={r.x! - 4} y={r.y} width={width(r.text, F.title) + 8} height={narrow ? head : r.h} fill="transparent" />
              </Fragment>)}
        {!layout.rows.length && (
          <text x={W / 2} y={TOP + 60} textAnchor="middle" {...T.text} fill={GREY}>
            {wrapText(t.seasonEmpty, Math.min(W, cw) - 40, F.text).map((line, i) => <tspan key={i} x={Math.min(W, cw) / 2} dy={i ? 19 : 0}>{line}</tspan>)}
          </text>
        )}

        {/* runs and performances: the hit area takes all pointer input (`hitAt`), the marks take none */}
        {layout.prods.map(pr => {
          const y = layout.laneY.get(pr.key)! + LANE / 2, cat = CAT[pr.category]
          const first = daysBetween(p.from, pr.dates[0].day), last = daysBetween(p.from, pr.dates[pr.dates.length - 1].day)
          // picked: solid ink (the lane already names the category); open card: a 2 px ink outline; else plain, outlined
          // in the category's dark colour: an ink outline on every square made daily runs read as black bricks, and
          // the light colours (opera, dance: 2.1 : 1 on the card) still get a clear edge (CAT_DARK: 5.5 : 1 or more)
          let plain = '', strong = '', picked = ''
          for (const it of pr.dates) {
            const x = xd(it.day), planned = p.planIds.has(it.id)
            if (planned) picked += box(x, y); else if (it.id === selId) strong += box(x, y); else plain += box(x, y)
          }
          return <Fragment key={pr.key}>
            <rect data-lane={pr.key} x={L + first * k - REACH} y={y - LANE / 2} width={(last - first + 1) * k + 2 * REACH} height={LANE} fill="transparent" />
            <line x1={xd(pr.dates[0].day)} x2={xd(pr.dates[pr.dates.length - 1].day)} y1={y} y2={y} stroke={INK} strokeWidth={1} opacity={0.45} pointerEvents="none" />
            {plain && <path d={plain} fill={cat.color} stroke={CAT_DARK[pr.category]} strokeWidth={1} pointerEvents="none" />}
            {strong && <path d={strong} fill={cat.color} stroke={INK} strokeWidth={2} pointerEvents="none" />}
            {picked && <path d={picked} fill={INK} stroke={INK} strokeWidth={2} pointerEvents="none" />}
          </Fragment>
        })}
      </svg>
    )
    // xd and mw follow from W, L, k and the range
  }, [layout, p.planIds, selId, W, H, Z, L, k, nDays, narrow, cw, t, p.from])

  /**
   * The performance under the pointer, or none. The hit area names the production; the pointer's x,
   * in chart units (`getScreenCTM()`: the zoom and the scroll position), names the day. A production's title
   * names its first performance in the range.
   */
  const hitAt = (e: { target: EventTarget; clientX: number; clientY: number }): Item | undefined => {
    const title = (e.target as Element).getAttribute?.('data-title')
    if (title) return layout.prods.find(pr => pr.key === title)?.dates[0]
    const key = (e.target as Element).getAttribute?.('data-lane'), m = svg.current?.getScreenCTM()
    if (!key || !m) return
    const x = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()).x
    // the nearest performance within REACH screen pixels (m.a: screen pixels per chart unit)
    const day = (x - L) / k - 0.5, reach = REACH / m.a / k
    let best: Item | undefined, gap = Infinity
    for (const [d, it] of layout.at.get(key) ?? []) { const g = Math.abs(d - day); if (g <= Math.max(reach, 0.5) && g < gap) { best = it; gap = g } }
    return best
  }

  const near = (cx: number, cy: number, w = 340, h = 200): Float => ({
    x: cx > window.innerWidth - w - 20 ? cx - w - 12 : cx + 14,
    y: cy > window.innerHeight - h - 20 ? cy - h - 12 : cy + 14,
  })
  const summary = (it: Item) => <>
    <div className="x-tt">{it.ev.title}</div>
    <div className="x-tm">{t.wd[weekday(it.day)]} {dayLabel(it.day)} · {timeRange(it, t)}<br />{ownName(it.venue) && <>{it.venue.organizer}<br /></>}{it.venue.name} · {it.venue.city}{it.ev.price && <> · {it.ev.price}</>}
      {p.planIds.has(it.id) && <><br /><span className="x-hl">{t.inLater}</span></>}</div>
  </>
  const popItem = pop ? p.items.find(i => i.id === pop.id) : undefined

  return (
    // no drag-to-pan here: the chart always uses the native sideways scroll, so touch must keep it (x-overflow)
    // one set of handlers for all marks (event delegation): `hitAt` finds the performance
    <div className="x-chart x-overflow" ref={box}
      onPointerMove={e => {
        const it = hitAt(e)
        // the cursor is set directly: a React state change here would render on every mouse move
        if (svg.current) svg.current.style.cursor = it ? 'pointer' : ''
        // the hover tooltip is for a mouse only: phones fire hover on a long press, and a tap opens the card
        if (e.pointerType !== 'mouse' || pop) return
        if (it?.id !== tip?.it.id) setTip(it ? { ...near(e.clientX, e.clientY), it } : null)
      }}
      onPointerLeave={() => setTip(null)}
      onContextMenu={e => { if (hitAt(e)) e.preventDefault() }}
      onClick={e => {
        if (performance.now() - closedAt.current < TAP_CLOSE_MS) return
        const it = hitAt(e)
        // a click in a lane between two performances only closes the popover
        if (!it) { if ((e.target as Element).closest?.('[data-lane]')) setPop(null); return }
        const sel = pop?.id === it.id
        setTip(null); if (!sel) track('bar-open', it, { from: 'season' }); setPop(sel ? null : { id: it.id, ...near(e.clientX, e.clientY, 340, 370) })
      }}>
      {chart}

      {tip && !pop && <div className="x-tip" style={{ left: tip.x, top: tip.y }}>{summary(tip.it)}</div>}
      {pop && popItem && (
        <div className="x-pop" ref={popRef} role="dialog" aria-label={popItem.ev.title} style={{ left: pop.x, top: pop.y }}>
          <EventCard key={popItem.id} it={popItem} onToggle={id => { p.onToggle(id); setPop(null) }} onClose={() => setPop(null)} />
        </div>
      )}
    </div>
  )
}
