'use client'
import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Venue } from '@/lib/types'
import { CATEGORIES } from '@/lib/types'
import { clashes, groupVenues, ownName, spanLabel, surelyOverlap, upcoming, type Item, type Window } from '@/lib/plan'
import { DAY0, DAY1, fmt } from '@/lib/time'
import type { Dict } from '@/lib/i18n'
import { useLang, useT } from '../i18n'
import { CAT, PALETTE } from '@/lib/colors'
import { CardContext, EventCard, SCROLL_CLOSE, TAP_CLOSE_MS } from './event-card'
import { TapHint, useTapHint } from './tap-hint'
import { track } from '@/lib/track'
import { edgeDots, halftone, openOutline, splitPoint, wedge } from './open-end'
import { fitText, TRACK, typeAt, width, wrapText } from './svg-text'
import { useKeepInView } from './keep-in-view'

/* Geometry (px) */
const GUTTER = 200, R = 20, OV_Y = 38, OV_H = 44, TOP = 134, LANE = 28, BAR = 24, AIR = 3  // AIR: space above the first and below the last bar in a venue row
/**
 * The chart is drawn at a logical width of about BASE_W px and scaled up to the
 * available width, by at most MAX_ZOOM. Wide screens get bigger text and bars
 * instead of only more space between the hours. Below MIN_W it scrolls sideways.
 */
/** MAX_ZOOM is also the upper end of --zs in explorer.css: change both together. */
export const BASE_W = 1000, MAX_ZOOM = 1.15, MIN_W = 960
/** Up to this container width (phones) the chart has no label gutter and shows the whole day at a fixed
    scale, PX_PER_H, swiped sideways with native scrolling. The whole-day strip then only shows and moves the view. */
export const NARROW = 700, PX_PER_H = 80
/** Phones: height of the part above the scrolling chart (the whole-day strip and its zoom lines). */
const HEAD = 120
const VENUE_HEAD = 18, ORG_H = 22
/** Phones: the hour labels and the city labels share the left edge, so the rows start one label line lower. */
const AXIS_ROOM = 12
const { ink: INK, paper: PAPER, card: CARD, red: RED, grey: GREY, rule: RULE, ruleFaint: RULE_FAINT } = PALETTE
/** Event id usable inside an SVG id and url(#…). */
const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '_')
const snap = (t: number) => Math.max(DAY0, Math.min(DAY1, Math.round(t / 30) * 30))

type OpenEnd = { xm: number; xe: number; fill: string; dots: string; outline: string }
/** Everything needed to draw one bar. `open` is set when the end was not announced. */
type BarGeo = { it: Item; y: number; x0: number; w: number; sw: number; lpad: number; time: string; labelW: number; avail: number; open?: OpenEnd }

/** "overlaps A · may overlap B", or "" when nothing overlaps. */
function overlapText(it: Item, clash: Item[], t: Dict) {
  const names = (xs: Item[]) => xs.map(c => c.ev.title).join(', ')
  const sure = clash.filter(c => surelyOverlap(it, c)), maybe = clash.filter(c => !surelyOverlap(it, c))
  return [sure.length ? t.overlaps(names(sure)) : '', maybe.length ? t.mayOverlap(names(maybe)) : ''].filter(Boolean).join(' · ')
}

type Row = { kind: 'city' | 'organizer' | 'venue'; label: string; y: number; h: number }
type Float = { x: number; y: number } | null

export type TimelineProps = {
  venues: Venue[]
  /** Items of the selected day that pass the category filter, plus planned items. */
  items: Item[]
  /** Items for the whole-day overview strip (category filter applied). */
  overviewItems: Item[]
  /** The part of the day the main timeline shows. */
  win: Window
  /** Minutes now, on today; null on other days. */
  nowMin: number | null
  /** Picked items of the day, in time order. */
  plan: Item[]
  planIds: Set<string>
  onToggle: (id: string) => void
  onWindow: (w: Window) => void
}

/** One line that says how an item relates to the picks of its day, or null if there is nothing to say. */
export function relation(it: Item, plan: Item[], planIds: Set<string>, nowMin: number | null, t: Dict): { text: string; strong: boolean } | null {
  const overlap = overlapText(it, clashes(it, plan), t)
  if (planIds.has(it.id)) return { text: overlap ? `${t.onYourList} · ${overlap}` : t.onYourList, strong: true }
  // say only what is sure: an unannounced end may or may not have passed
  if (!upcoming(it, nowMin)) return { text: it.endKnown && nowMin !== null && nowMin >= it.e ? t.alreadyOver : t.startedAt(fmt(it.s)), strong: false }
  if (overlap) return { text: t.clashWithPlan(overlap), strong: false }
  return null
}

export function Timeline(p: TimelineProps) {
  const t = useT(), lang = useLang()
  const cards = useContext(CardContext)
  const [hintDue, dismissHint] = useTapHint()
  // prefix for SVG ids (clip paths); only characters that are safe inside url(#…)
  const uid = 'x' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const box = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  // phones: the element that scrolls sideways, and the last window it reported (see the sync effect)
  const scroller = useRef<HTMLDivElement>(null)
  const reported = useRef<Window | null>(null)
  const popRef = useRef<HTMLDivElement>(null)
  /** When a tap outside closed the card (`performance.now()`); see `TAP_CLOSE_MS`. */
  const closedAt = useRef(-Infinity)
  const [cw, setCw] = useState(1100) // CSS px available for the chart
  const [narrow, setNarrow] = useState(false)
  // the chart is wider than its box (MIN_W) and scrolls natively; touch then keeps that scroll
  const [overflow, setOverflow] = useState(false)
  const [, setFontsReady] = useState(0)
  const [tip, setTip] = useState<(Float & { body: ReactNode }) | null>(null)
  // `fitted` is set once the popover has been measured and, if needed, moved on screen
  const [pop, setPop] = useState<(Float & { id: string; fitted?: boolean }) | null>(null)
  const [preview, setPreview] = useState<Window | null>(null)
  const drag = useRef<{ p0: number; moved: boolean } | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const n = el.clientWidth <= NARROW
      setNarrow(n)
      setOverflow(!n && el.clientWidth < MIN_W)
      setCw(n ? el.clientWidth : Math.max(MIN_W, el.clientWidth))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => { document.fonts?.ready.then(() => setFontsReady(n => n + 1)) }, [])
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
  // close the detail popover on outside click, Escape or scroll
  useEffect(() => {
    if (!pop) return
    // any tap outside the card closes it, also one on a bar: that tap opens no card (`closedAt`)
    const down = (e: PointerEvent) => { if (!popRef.current?.contains(e.target as Node)) { closedAt.current = performance.now(); setPop(null) } }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setPop(null) }
    // close only on a real scroll; small or late scroll events (e.g. after a click) keep it open
    const b = scroller.current ?? box.current, y0 = window.scrollY, x0 = b?.scrollLeft ?? 0
    const close = () => { if (Math.abs(window.scrollY - y0) > SCROLL_CLOSE || Math.abs((b?.scrollLeft ?? 0) - x0) > SCROLL_CLOSE) setPop(null) }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    window.addEventListener('scroll', close, { passive: true })
    b?.addEventListener('scroll', close, { passive: true })
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); window.removeEventListener('scroll', close); b?.removeEventListener('scroll', close) }
  }, [pop])

  // On phones there is no gutter: venue names are headings above their lanes instead.
  const L = narrow ? 12 : GUTTER, head = narrow ? VENUE_HEAD : 0
  const Z = Math.min(MAX_ZOOM, Math.max(1, cw / BASE_W)), W = cw / Z // zoom and logical width
  const { T, F } = typeAt(Z)
  // phones: the chart is the whole day at PX_PER_H, PW wide, and the screen shows a part of it
  const [A, B] = narrow ? [DAY0, DAY1] : p.win
  const PW = narrow ? L + (DAY1 - DAY0) * PX_PER_H / 60 + R : W
  const k = (PW - L - R) / (B - A), ko = (W - L - R) / (DAY1 - DAY0)
  const x = (m: number) => L + (Math.max(A, Math.min(B, m)) - A) * k
  const xo = (m: number) => L + (Math.max(DAY0, Math.min(DAY1, m)) - DAY0) * ko
  const fromXo = (px: number) => DAY0 + (px - L) / ko

  /* Lanes: overlapping items of a venue are packed into lanes over the whole day, not
     just the view, so an item keeps its lane while the view moves. */
  const lanes = useMemo(() => {
    const lane = new Map<string, number>(), count = new Map<string, number>()
    for (const v of p.venues) {
      const ends: number[] = []
      p.items.filter(i => i.venue.id === v.id).sort((a, b) => a.s - b.s).forEach(it => {
        let li = ends.findIndex(end => end <= it.s)
        if (li < 0) { li = ends.length; ends.push(0) }
        ends[li] = it.e; lane.set(it.id, li)
      })
      count.set(v.id, ends.length)
    }
    return { lane, count }
  }, [p.items, p.venues])

  /* Rows: city → organizer → venue; a venue is shown when it has an item in the view */
  const layout = useMemo(() => {
    // phones: every item of the day, so rows do not come and go while the view moves
    const inWin = narrow ? p.items : p.items.filter(it => it.s < p.win[1] && it.e > p.win[0])
    const rows: Row[] = [], ys = new Map<string, number>()
    let y = TOP + (narrow ? AXIS_ROOM : 0)
    for (const { city, organizers } of groupVenues(p.venues)) {
      const os = organizers
        .map(o => ({ o, vs: o.venues.map(({ v, label }) => ({ v, label, its: inWin.filter(i => i.venue.id === v.id) })).filter(r => r.its.length) }))
        .filter(r => r.vs.length)
      if (!os.length) continue
      rows.push({ kind: 'city', label: city, y, h: 22 }); y += 22
      for (const { o, vs } of os) {
        rows.push({ kind: 'organizer', label: o.organizer, y, h: ORG_H }); y += ORG_H
        vs.forEach(({ v, label, its }) => {
          // phones: the venue's name is a heading above its lanes, when it has one
          const vh = label ? head : 0
          its.forEach(it => ys.set(it.id, y + vh + AIR + lanes.lane.get(it.id)! * LANE))
          const h = vh + (lanes.count.get(v.id)! - 1) * LANE + BAR + 2 * AIR
          rows.push({ kind: 'venue', label, y, h }); y += h
        })
      }
      y += 2
    }
    return { rows, ys, inWin, H: Math.max(y + 24, TOP + 120) }
  }, [p.items, p.venues, p.win, head, narrow, lanes])
  const H = layout.H

  /* Bar geometry. Memoised so hover (which re-renders for the tooltip) does not rebuild the halftone paths. */
  const popId = pop?.id
  const bars = useMemo(() => {
    const geo = new Map<string, BarGeo>()
    for (const it of layout.inWin) {
      const y = layout.ys.get(it.id)!, planned = p.planIds.has(it.id), sw = planned || popId === it.id ? 3 : 1.5
      const x0 = x(it.s) + 1, lpad = it.s < A ? 14 : 7, time = fmt(it.s)
      const labelW = width(it.ev.title, F.title) + 7 + width(time, F.mark)
      if (it.endKnown) {
        const w = Math.max(4, x(it.e) - 1 - x0)
        geo.set(it.id, { it, y, x0, w, sw, lpad, time, labelW, avail: w - lpad - 8 })
        continue
      }
      // the estimated end is not clamped to the view; the drawing is clipped to the plot area instead
      const xe = Math.max(x0 + 4, L + (it.e - A) * k - 1), vx1 = PW - R
      const xm = splitPoint(x0, xe, x0 + lpad + labelW + 12)
      geo.set(it.id, {
        it, y, x0, w: xe - x0, sw, lpad, time, labelW, avail: xm - x0 - lpad - 12,
        open: { xm, xe, fill: halftone(xm, xe, y, BAR, L, vx1), dots: edgeDots(xm, xe, y, BAR, sw, L, vx1), outline: openOutline(x0, xm, y, BAR) },
      })
    }
    return geo
  }, [layout, A, k, PW, L, p.planIds, popId])

  /* Whole-day overview: stacked counts per 15 minutes */
  const overview = useMemo(() => {
    const step = 15, cols: { t: number; cnt: Record<string, number> }[] = []
    let max = 1
    for (let t = DAY0; t < DAY1; t += step) {
      const mid = t + step / 2, cnt: Record<string, number> = {}
      let tot = 0
      for (const it of p.overviewItems) if (it.s <= mid && it.e > mid) { cnt[it.category] = (cnt[it.category] ?? 0) + 1; tot++ }
      cols.push({ t, cnt }); max = Math.max(max, tot)
    }
    return { cols, max, step }
  }, [p.overviewItems])

  const opacity = (it: Item) => (upcoming(it, p.nowMin) || p.planIds.has(it.id) ? 1 : 0.22)

  const near = (cx: number, cy: number, w = 340, h = 190): Float => ({
    x: cx > window.innerWidth - w - 20 ? cx - w - 12 : cx + 14,
    y: cy > window.innerHeight - h - 20 ? cy - h - 12 : cy + 14,
  })
  const itemSummary = (it: Item) => {
    const r = relation(it, p.plan, p.planIds, p.nowMin, t)
    return <>
      <div className="x-tt">{it.ev.title}</div>
      <div className="x-tm">{t.cat[it.category].label} · {spanLabel(it, t)}<br />{ownName(it.venue) && <>{it.venue.organizer}<br /></>}{it.venue.name} · {it.venue.city}{it.ev.price && <> · {it.ev.price}</>}
        {r && <><br /><span className={r.strong ? 'x-hl' : undefined}>{r.text}</span></>}</div>
    </>
  }

  /* Phones: the view is the scroll position. span: minutes on screen; viewAt: the window at a scroll position. */
  const span = (cw - L - R) * 60 / PX_PER_H
  // in whole 5 minutes: the window is only shown as a label (and on the day strip on wider screens)
  const viewAt = (left: number): Window => { const a = DAY0 + left * 60 / PX_PER_H; return [Math.round(a / 5) * 5, Math.round((a + span) / 5) * 5] }
  // let the view start at a time (on a quarter hour), at the chart's limits as near as possible
  const viewFrom = (a: number, smooth: boolean) =>
    scroller.current?.scrollTo({ left: (Math.round(a / 15) * 15 - DAY0) * PX_PER_H / 60, behavior: smooth ? 'smooth' : 'auto' })
  const jumpTo = (m: number, smooth: boolean) => viewFrom(m - span / 2, smooth)
  // a window from outside (first render, or a resize from desktop width): all of it if it fits, else its
  // last hours (the default 15:00–21:30 opens on the evening)
  useLayoutEffect(() => {
    if (!narrow || !scroller.current || p.win === reported.current) return
    reported.current = p.win
    viewFrom(Math.max(p.win[0], p.win[1] - span), false)
  })
  // tell the page where the view is when the scrolling stops (it keeps the window when the width changes)
  const settle = useRef(0)
  const onScroll = () => {
    clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      const el = scroller.current
      if (!el) return
      const w = viewAt(el.scrollLeft)
      reported.current = w
      live.current.onWindow(w)
    }, 150)
  }

  /* Overview brush: drag draws a new window, a click moves the current one; on phones both only move the view */
  // pointer position in chart units (the SVG is scaled by Z)
  const localX = (e: React.PointerEvent | React.MouseEvent) => (e.clientX - (svg.current?.getBoundingClientRect().left ?? 0)) / Z
  const onDown = (e: React.PointerEvent) => { drag.current = { p0: localX(e), moved: false }; (e.target as Element).setPointerCapture(e.pointerId); setTip(null); setPop(null) }
  const onMove = (e: React.PointerEvent) => {
    const px = localX(e), d = drag.current
    if (d) {
      if (narrow) { if (Math.abs(px - d.p0) > 5) d.moved = true; if (d.moved) jumpTo(fromXo(px), false); return }
      if (Math.abs(px - d.p0) > 5) {
        d.moved = true
        let a = snap(fromXo(Math.min(px, d.p0))), b = snap(fromXo(Math.max(px, d.p0)))
        if (b - a < 60) { b = Math.min(DAY1, a + 60); a = b - 60 }
        setPreview([a, b])
      }
      return
    }
    const at = Math.floor(fromXo(px) / 15) * 15
    if (at < DAY0 || at >= DAY1) return
    const on = p.overviewItems.filter(it => it.s <= at && it.e > at)
    const by = CATEGORIES.map(c => [t.cat[c].label, on.filter(i => i.category === c).length] as [string, number]).filter(r => r[1])
    setTip({ ...near(e.clientX, e.clientY, 340, 90)!, body: <><div className="x-tt">{fmt(at)}</div><div className="x-tm">{t.running(on.length, by)}<br /><span className="x-hl">{t.stripHint}</span></div></> })
  }
  // the browser took the gesture over (e.g. to scroll): drop the half-drawn window
  const onCancel = () => { drag.current = null; setPreview(null) }
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (narrow) { if (!d.moved) jumpTo(fromXo(localX(e)), true); return }
    if (d.moved && preview) p.onWindow(preview)
    else {
      const w = B - A
      let a = snap(fromXo(localX(e)) - w / 2)
      a = Math.max(DAY0, Math.min(DAY1 - w, a))
      p.onWindow([a, a + w])
    }
    setPreview(null)
  }

  /* Panning: a sideways drag on the chart or a horizontal scroll (trackpad, shift + wheel)
     moves the view through the day; the window keeps its length. */
  const live = useRef({ win: p.win, k, Z, narrow, onWindow: p.onWindow })
  useLayoutEffect(() => { live.current = { win: p.win, k, Z, narrow, onWindow: p.onWindow } })
  // minutes as a float, so slow scrolling adds up; the view itself moves in whole minutes
  const panTo = (a: number) => {
    const { win: [a0, b0], onWindow } = live.current, w = b0 - a0
    const next = Math.round(Math.max(DAY0, Math.min(DAY1 - w, a)))
    if (next === a0) return
    live.current.win = [next, next + w]
    onWindow([next, next + w])
  }
  const pan = useRef<{ cx: number; cy: number; a: number; moved: boolean } | null>(null)
  const panned = useRef(false) // swallow the click that ends a drag
  const onPanDown = (e: React.PointerEvent) => {
    panned.current = false
    if (narrow || e.button !== 0 || (e.target as Element).closest('.x-brush, .x-pop, .x-taphint')) return
    pan.current = { cx: e.clientX, cy: e.clientY, a: p.win[0], moved: false }
  }
  const onPanMove = (e: React.PointerEvent) => {
    const d = pan.current
    if (!d) return
    const dx = e.clientX - d.cx, dy = e.clientY - d.cy
    if (!d.moved) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { pan.current = null; return } // a vertical gesture
      if (Math.abs(dx) < 6) return
      d.moved = true; setTip(null); setPop(null)
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    }
    panTo(d.a - dx / Z / k)
  }
  const onPanEnd = () => { if (pan.current?.moved) panned.current = true; pan.current = null }
  useEffect(() => {
    const el = box.current
    if (!el) return
    let acc: number | null = null, t0 = 0
    const wheel = (e: WheelEvent) => {
      const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0
      const { win: [a, b], k, Z, narrow } = live.current
      if (narrow || !dx || b - a >= DAY1 - DAY0) return // phones scroll natively; nothing to pan: leave the event to the page
      e.preventDefault()
      setTip(null); setPop(null)
      if (acc === null || e.timeStamp - t0 > 200) acc = a
      t0 = e.timeStamp
      acc = Math.max(DAY0, Math.min(DAY1 - (b - a), acc + (dx * (e.deltaMode === 1 ? 16 : 1)) / Z / k))
      panTo(acc)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  /* Axis ticks adapt to zoom */
  const pxPerH = 60 * k
  // an hour label needs AXIS_LABEL_W plus some air; the first and last ones sit at the edges
  const labelEvery = pxPerH >= 56 ? 60 : pxPerH >= 28 ? 120 : 180
  const minor = pxPerH >= 90 ? 30 : 60
  const ticks: number[] = []
  for (let m = Math.ceil(A / minor) * minor; m <= B; m += minor) ticks.push(m)

  /* "now" badge on the main axis: sized to its text; hour labels under it are hidden */
  const nowOnAxis = p.nowMin !== null && p.nowMin > A && p.nowMin < B
  const nowText = p.nowMin !== null ? `${t.now} ${fmt(p.nowMin)}` : ''
  const nowW = width(nowText, F.label) + 12, nowX = nowOnAxis ? x(p.nowMin!) : 0
  // centred on the now line, but kept inside the chart area
  const nowLeft = Math.max(L, Math.min(PW - R - nowW, nowX - nowW / 2))
  const AXIS_LABEL_W = 42 // "00:00" at 11.5px bold mono, plus a little air
  const underNow = (m: number) => nowOnAxis && x(m) + AXIS_LABEL_W / 2 > nowLeft && x(m) - AXIS_LABEL_W / 2 < nowLeft + nowW
  /* labels at the chart edges start or end there instead of hanging over the divider */
  const anchorAt = (px: number, x0: number, x1: number) => (px <= x0 + 1 ? 'start' : px >= x1 - 1 ? 'end' : 'middle')


  const popItem = pop ? p.items.find(i => i.id === pop.id) : undefined

  /* The tap hint (touch screens, once): at the top bar in view, a production with a note first,
     so the first tap shows the context. It follows the view and the day until it is dismissed. */
  const hintTarget = !hintDue ? undefined : (() => {
    // phones: a bar that starts on screen, with some of it in view
    const live = layout.inWin.filter(it => upcoming(it, p.nowMin) && (!narrow || (it.s >= p.win[0] && it.s <= p.win[1] - 45))).map(it => bars.get(it.id)!)
      .sort((a, b) => a.y - b.y || a.x0 - b.x0)
    return live.find(g => cards?.context(g.it)?.[lang]) ?? live[0]
  })()

  const defs = (
    <defs>
      {/* open-end bars may reach past the view; they are clipped to the plot area */}
      <clipPath id={`${uid}plot`}><rect x={L} y={0} width={PW - L - R} height={H} /></clipPath>
    </defs>
  )
  const strip = <>
    {/* overview */}
    <g>
      {overview.cols.map(col => {
        let y = OV_Y + OV_H
        return CATEGORIES.map(c => {
          const h = (col.cnt[c] ?? 0) * OV_H / overview.max
          if (!h) return null
          y -= h
          return <rect key={col.t + c} x={xo(col.t) + 0.3} y={y} width={Math.max(1, overview.step * ko - 0.8)} height={Math.max(0, h - 0.8)} fill={CAT[c].color} />
        })
      })}
      <line x1={L} x2={W - R} y1={OV_Y + OV_H + 0.5} y2={OV_Y + OV_H + 0.5} stroke={INK} strokeWidth={1.5} />
      {(narrow ? [0, 1, 2, 3, 4].map(i => DAY0 + i * 360) : Array.from({ length: 9 }, (_, i) => DAY0 + i * 180)).map(m => (
        <g key={m}>
          <line x1={xo(m)} x2={xo(m)} y1={OV_Y + OV_H} y2={OV_Y + OV_H + 4} stroke={INK} />
          <text x={xo(m)} y={OV_Y + OV_H + 16} textAnchor={anchorAt(xo(m), L, W - R)} {...T.mark} fill={GREY}>{fmt(m)}</text>
        </g>
      ))}
      {!narrow && <>
        <text x={12} y={OV_Y + 14} {...T.label} letterSpacing={TRACK}>{t.wholeDay}</text>
        <text x={12} y={OV_Y + 29} {...T.mark} fill={GREY}>{t.onAtOnce}</text>
        <text x={12} y={OV_Y + 43} {...T.mark} fill={GREY}>{t.dragToZoom}</text>
      </>}
      {p.nowMin !== null && <>
        {/* the label sits above the window frame (whose top edge is at OV_Y - 8) */}
        <line x1={xo(p.nowMin)} x2={xo(p.nowMin)} y1={OV_Y - 22} y2={OV_Y + OV_H} stroke={RED} strokeWidth={2} />
        {(() => {
          const nx = xo(p.nowMin!), right = nx > W - R - 50
          return <text x={right ? nx - 4 : nx + 4} y={OV_Y - 13} textAnchor={right ? 'end' : 'start'} {...T.label} fill={RED}>{t.now}</text>
        })()}
      </>}
    </g>
    <ViewFrame win={preview ?? p.win} scroller={narrow ? scroller : undefined} viewAt={viewAt} xo={xo} L={L} W={W} R={R} T={T} />
  </>
  const rows = <>
    {/* rows */}
    <g>
      {layout.rows.map((r, i) => r.kind === 'city'
        ? <g key={i}>
            <line x1={12} x2={W - R} y1={r.y + 20} y2={r.y + 20} stroke={INK} strokeWidth={1.5} />
          </g>
        : r.kind === 'organizer' ? null
        : <g key={i}>
            {!narrow && <GutterLabel label={r.label} y={r.y + AIR + BAR / 2} max={L - 30} type={{ T, F }} />}
          </g>)}
    </g>
  </>
  const axis = <>
    {/* main axis */}
    <g>
      {ticks.map(m => {
        const major = m % labelEvery === 0
        return <g key={m}>
          <line x1={x(m)} x2={x(m)} y1={TOP + 10} y2={H - 14} stroke={major ? RULE : RULE_FAINT} strokeDasharray={major ? undefined : '2 3'} />
          {major && !underNow(m) && <text x={x(m)} y={TOP + 4} textAnchor={anchorAt(x(m), L, PW - R)} {...T.label}>{fmt(m)}</text>}
        </g>
      })}
      {!narrow && <line x1={L - 10} x2={L - 10} y1={OV_Y} y2={H - 14} stroke={INK} />}
    </g>
  </>
  const barMarks = <>
    {/* bars */}
    <g>
      {layout.inWin.map(it => {
        const g = bars.get(it.id)!, { y, x0, w, sw, lpad, time, labelW, avail, open } = g, cat = CAT[it.category]
        const showTime = labelW <= avail
        // the › marker sits on the halftone (paper) when the solid part ends inside the view
        const moreInk = open && open.xm < PW - R ? INK : cat.ink
        return (
          // the hover tooltip is for a mouse only: phones fire hover on a long press, and a tap opens the card
          <g key={it.id} data-bar="" opacity={opacity(it)} style={{ cursor: 'pointer' }}
            onPointerEnter={e => { if (e.pointerType === 'mouse' && !pop) setTip({ ...near(e.clientX, e.clientY)!, body: itemSummary(it) }) }}
            onPointerMove={e => { if (e.pointerType === 'mouse' && !pop) setTip({ ...near(e.clientX, e.clientY)!, body: itemSummary(it) }) }}
            onPointerLeave={() => setTip(null)}
            onContextMenu={e => e.preventDefault()}
            onClick={e => { if (performance.now() - closedAt.current < TAP_CLOSE_MS) return; setTip(null); dismissHint('bar', it); if (pop?.id !== it.id) track('bar-open', it, { from: 'timeline' }); setPop(pop?.id === it.id ? null : { id: it.id, ...near(e.clientX, e.clientY, 340, 380)! }) }}>
            {open ? (
              <g clipPath={`url(#${uid}plot)`}>
                {/* hit area: the gaps between dots still belong to the bar */}
                <rect x={x0} y={y} width={w} height={BAR} fill="transparent" />
                {open.fill && <>
                  <clipPath id={`${uid}b${safeId(it.id)}`}><rect x={open.xm} y={y} width={open.xe - open.xm} height={BAR} /></clipPath>
                  <rect x={open.xm} y={y} width={open.xe - open.xm} height={BAR} fill={CARD} />
                </>}
                {/* the solid part reaches 1 px under the full-size dots, so anti-aliasing shows no seam */}
                <rect x={x0} y={y} width={Math.max(0, Math.min(open.xm + 1, open.xe) - x0)} height={BAR} fill={cat.color} />
                {open.fill && <path d={open.fill} fill={cat.color} clipPath={`url(#${uid}b${safeId(it.id)})`} />}
                <path d={open.outline} fill="none" stroke={INK} strokeWidth={sw} />
                {open.dots && <path d={open.dots} fill={INK} />}
              </g>
            ) : <>
              <rect x={x0} y={y} width={w} height={BAR} fill={cat.color} stroke={INK} strokeWidth={sw} />
            </>}
            {it.s < A && <text x={x0 + 4} y={y + 17} {...T.label} fill={cat.ink}>‹</text>}
            {it.e > B && <text x={(open ? PW - R : x0 + w) - 4} y={y + 17} textAnchor="end" {...T.label} fill={moreInk}>›</text>}
            {avail > 16 && (
              <text x={x0 + lpad} y={y + 17.5} {...T.title} fill={cat.ink}>
                {showTime ? it.ev.title : fitText(it.ev.title, avail, F.title)}
                {showTime && <tspan {...T.mark} dx={7} opacity={0.85}>{time}</tspan>}
              </text>
            )}
          </g>
        )
      })}
    </g>

    {/* the planned evening: thick line under each pick, the only mark that says "picked" (the 3 px
        outline also marks the bar whose card is open). With an open end it is a wedge that tapers
        to a point, and there is no end dot. */}
    <g pointerEvents="none">
      {p.plan.filter(s => layout.ys.has(s.id)).map(s => {
        const yb = layout.ys.get(s.id)! + BAR + 0.5, open = bars.get(s.id)?.open
        return <g key={s.id}>
          {open
            ? <path d={wedge(x(s.s), open.xm, open.xe, yb - 2.5, 5)} fill={INK} clipPath={`url(#${uid}plot)`} />
            : <line x1={x(s.s)} x2={x(s.e)} y1={yb} y2={yb} stroke={INK} strokeWidth={5} />}
          <circle cx={x(s.s)} cy={yb} r={4.5} fill={INK} />
          {!open && <circle cx={x(s.e)} cy={yb} r={4.5} fill={PAPER} stroke={INK} strokeWidth={2} />}
        </g>
      })}
    </g>

  </>
  const past = <>
    {/* past part of today */}
    {p.nowMin !== null && p.nowMin > A && (
      <g pointerEvents="none">
        <rect x={L} y={TOP + 12} width={x(p.nowMin) - L} height={H - TOP - 26} fill={PAPER} opacity={0.6} />
        {p.nowMin < B && <>
          <line x1={x(p.nowMin)} x2={x(p.nowMin)} y1={TOP + 12} y2={H - 14} stroke={RED} strokeWidth={2} />
          <rect x={nowLeft} y={TOP - 11} width={nowW} height={17} fill={RED} />
          <text x={nowLeft + nowW / 2} y={TOP + 1} textAnchor="middle" {...T.label} fill="#fff">{nowText}</text>
        </>}
      </g>
    )}

  </>
  const labels = <>
    {/* Labels in the chart area: city, organizer and (phones) venue names. Above the axis lines and
        the past-time overlay, so neither crosses nor fades them; their rows hold no bars. */}
    <g pointerEvents="none">
      {layout.rows.map((r, i) => r.kind === 'city'
        ? <text key={i} x={12} y={r.y + 15} {...T.label} letterSpacing={TRACK}>{r.label.toUpperCase()}</text>
        : r.kind === 'organizer'
        ? <g key={i}>
            <rect x={8} y={r.y + 2} width={Math.min(width(r.label, F.ui), W - 24) + 8} height={ORG_H - 4} fill={CARD} />
            <text x={12} y={r.y + 15} {...T.ui}>{fitText(r.label, W - 24, F.ui)}</text>
          </g>
        : narrow && r.label
        ? <text key={i} x={12} y={r.y + 13} {...T.text} fill={GREY}>{fitText(r.label, W - 24, F.text)}</text>
        : null)}
    </g>

    {/* nothing in view: centred in the chart area, wrapped to fit, above the past-time overlay */}
    {!layout.rows.length && (
      <text x={L + (W - L - R) / 2} y={TOP + 60} textAnchor="middle" {...T.text} fill={GREY}>
        {wrapText(narrow ? t.overviewEmpty : t.nothingInView, W - L - R - 40, F.text).map((line, i) => <tspan key={i} x={L + (W - L - R) / 2} dy={i ? 19 : 0}>{line}</tspan>)}
      </text>
    )}

  </>

  /* Phones: the strip on top; under it the day as a sideways scroller (its own SVG, the whole day wide); over
     the scroller the row labels in a third SVG that does not scroll and lets taps through. All three use
     the chart's coordinates; the lower two start at y = HEAD. */
  if (narrow) return <>
    <div className="x-chart x-swipe" ref={box}>
      <svg ref={svg} width={cw} height={HEAD} viewBox={`0 0 ${W} ${HEAD}`} aria-hidden="true">{strip}</svg>
      <div className="x-tlscroll" ref={scroller} onScroll={onScroll}>
        <svg width={PW} height={H - HEAD} viewBox={`0 ${HEAD} ${PW} ${H - HEAD}`} role="img" aria-label={t.timelineLabel}>
          {defs}{axis}{barMarks}{past}
        </svg>
        {hintTarget && (
          <TapHint it={hintTarget.it} chartW={(p.win[0] - DAY0) * PX_PER_H / 60 + cw} onOk={() => dismissHint('button', hintTarget.it)}
            bar={{ x: hintTarget.x0, y: hintTarget.y - HEAD, w: Math.min(hintTarget.w, PW - R - hintTarget.x0), h: BAR }} />
        )}
      </div>
      <svg className="x-tllabels" style={{ top: HEAD }} width={cw} height={H - HEAD} viewBox={`0 ${HEAD} ${W} ${H - HEAD}`} aria-hidden="true">
        {rows}{labels}
      </svg>

      {/* Brush hit area over the whole-day strip. An HTML element, not an SVG one: mobile browsers
          honour touch-action only on HTML elements. pan-y keeps vertical page scrolling; a sideways
          drag draws the window (phones: moves the view) instead of scrolling the chart. */}
      <div className="x-brush" style={{ left: L * Z, top: (OV_Y - 12) * Z, width: (W - L - R) * Z, height: (OV_H + 32) * Z }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}
        onMouseLeave={() => { if (!drag.current) setTip(null) }} />

      {tip && !pop && <div className="x-tip" style={{ left: tip.x, top: tip.y }}>{tip.body}</div>}
      {pop && popItem && (
        <div className="x-pop" ref={popRef} role="dialog" aria-label={popItem.ev.title} style={{ left: pop.x, top: pop.y }}>
          <EventCard key={popItem.id} it={popItem} onToggle={id => { p.onToggle(id); setPop(null) }} onClose={() => setPop(null)} />
        </div>
      )}
    </div>
    <div className="x-key"><span>{t.keySwipe}</span></div>
  </>

  return <>
    <div className={'x-chart' + (overflow ? ' x-overflow' : '')} ref={box}
      onPointerDown={onPanDown} onPointerMove={onPanMove} onPointerUp={onPanEnd} onPointerCancel={onPanEnd}
      onClickCapture={e => { if (panned.current) { e.stopPropagation(); panned.current = false } }}>
      <svg ref={svg} width={cw} height={H * Z} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t.timelineLabel}>
        {defs}{strip}{rows}{axis}{barMarks}{past}{labels}
      </svg>

      {/* Brush hit area over the whole-day strip. An HTML element, not an SVG one: mobile browsers
          honour touch-action only on HTML elements. pan-y keeps vertical page scrolling; a sideways
          drag draws the window (phones: moves the view) instead of scrolling the chart. */}
      <div className="x-brush" style={{ left: L * Z, top: (OV_Y - 12) * Z, width: (W - L - R) * Z, height: (OV_H + 32) * Z }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}
        onMouseLeave={() => { if (!drag.current) setTip(null) }} />

      {hintTarget && (
        <TapHint it={hintTarget.it} chartW={cw} onOk={() => dismissHint('button', hintTarget.it)}
          bar={{ x: hintTarget.x0 * Z, y: hintTarget.y * Z, w: Math.min(hintTarget.w, W - R - hintTarget.x0) * Z, h: BAR * Z }} />
      )}
      {tip && !pop && <div className="x-tip" style={{ left: tip.x, top: tip.y }}>{tip.body}</div>}
      {pop && popItem && (
        <div className="x-pop" ref={popRef} role="dialog" aria-label={popItem.ev.title} style={{ left: pop.x, top: pop.y }}>
          <EventCard key={popItem.id} it={popItem} onToggle={id => { p.onToggle(id); setPop(null) }} onClose={() => setPop(null)} />
        </div>
      )}
    </div>
    <div className="x-key"><span>{t.keyZoom}</span></div>
  </>
}

/** The view's frame on the whole-day strip, with its zoom lines and time label. On phones it follows the
    scroll position by itself, so that scrolling re-renders only the frame, not the bars. */
function ViewFrame({ win, scroller, viewAt, xo, L, W, R, T }: {
  win: Window
  scroller?: React.RefObject<HTMLDivElement | null>
  viewAt: (left: number) => Window
  xo: (m: number) => number
  L: number; W: number; R: number
  T: ReturnType<typeof typeAt>['T']
}) {
  const [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    const el = scroller?.current
    if (!el) { setLeft(null); return }
    let raf = 0
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setLeft(el.scrollLeft)) }
    on()
    el.addEventListener('scroll', on, { passive: true })
    return () => { el.removeEventListener('scroll', on); cancelAnimationFrame(raf) }
  }, [scroller])
  const frame = scroller && left !== null ? viewAt(left) : win
  const fa = xo(frame[0]), fb = xo(frame[1])
  const frameLabel = `${fmt(frame[0])}–${fmt(frame[1])}`, flw = frameLabel.length * 6.6 + 12
  const flx = Math.max(L + flw / 2, Math.min(W - R - flw / 2, (fa + fb) / 2))
  return <g pointerEvents="none">
    <rect x={L} y={OV_Y - 8} width={Math.max(0, fa - L)} height={OV_H + 8} fill={CARD} opacity={0.72} />
    <rect x={fb} y={OV_Y - 8} width={Math.max(0, W - R - fb)} height={OV_H + 8} fill={CARD} opacity={0.72} />
    <rect x={fa} y={OV_Y - 8} width={fb - fa} height={OV_H + 8} fill="none" stroke={RED} strokeWidth={2.5} />
    <path d={`M${fa},${OV_Y + OV_H} L${L},${TOP - 14} M${fb},${OV_Y + OV_H} L${W - R},${TOP - 14}`} stroke={RED} strokeWidth={1} opacity={0.55} fill="none" />
    <rect x={flx - flw / 2} y={OV_Y + OV_H + 21} width={flw} height={17} fill={RED} />
    <text x={flx} y={OV_Y + OV_H + 33} textAnchor="middle" {...T.label} fill="#fff">{frameLabel}</text>
  </g>
}

/** A venue's name in the gutter: up to two lines, centred on the first lane. */
function GutterLabel({ label, y, max, type: { T, F } }: { label: string; y: number; max: number; type: ReturnType<typeof typeAt> }) {
  const words = wrapText(label, max, F.text)
  const lines = words.length > 2 ? [words[0], fitText(words.slice(1).join(' '), max, F.text)] : words
  return (
    <text x={12} y={y + 4 - (lines.length - 1) * 6.5} {...T.text} fill={GREY}>
      {lines.map((l, i) => <tspan key={i} x={12} dy={i ? 13 : 0}>{l.length && width(l, F.text) > max ? fitText(l, max, F.text) : l}</tspan>)}
    </text>
  )
}
