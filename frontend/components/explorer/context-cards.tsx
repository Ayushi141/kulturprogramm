'use client'
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import type { Context } from '@/lib/types'
import type { Item } from '@/lib/plan'
import type { Lang } from '@/lib/i18n'
import { dayLabel, fmt, weekday } from '@/lib/time'
import { CAT } from '@/lib/colors'
import { track } from '@/lib/track'
import { useLang, useT } from '../i18n'
import { Narrator } from './mascots'

/** Time in milliseconds until the row moves on by one card, counted from the last touch, click or scroll. */
const INTERVAL = 6000
/** A mouse that moves this many pixels with the button down drags the row instead of clicking a card. */
const DRAG_START = 5
/** A teaser has at least this many characters: it adds sentences until it is this long. */
const MIN_TEASER = 70
/** A teaser has at most this many characters; a longer sentence is cut at a word, with "…". */
const MAX_TEASER = 110
/** The row shows at most this many cards, the best by score: "later" has notes for months of productions. */
const MAX_CARDS = 20

type Props = {
  /** The performances to show, in order: the reading view's list, or the next day with notes (see `guide.tsx`). */
  items: Item[]
  /** The selected day (or the "later" range); a card on another day shows its date. */
  day: string
  /** The cards are from the next day with notes, because the selected one has none (left). */
  next: boolean
  contexts: Record<string, Context>
  /** Opens the event card of a performance with its context drawer open. */
  onOpen: (it: Item) => void
}

/**
 * The context cards: a row of small cards above the day strip, one per production with a note (title
 * with its narrator, and the note's first sentences). A tap opens the event card with the full note.
 * The kicker names the organizer (the producing house, not the room: many have a "Kleines Haus") and the start time. It adds the date only for a card on another day than the selected one ("later", or the
 * next day with notes): the day strip below already says which day it is.
 * The order is by score (`byScore`): the best production first, then the best one of another category, then the rest.
 * Only the first `MAX_CARDS` show.
 *
 * The row is a normal horizontal scroll area with scroll snap: swipe, trackpad and the arrow
 * buttons move it. A mouse can drag it too (`drag`): the browser does not do that for a scroll area. Every `INTERVAL` without input it moves on by one card; after the last card
 * it goes back to the first. It does not move while the mouse or the keyboard focus is on it,
 * after the pause button, with "reduced motion", or when all cards fit.
 */
export function ContextCards({ items, day, next, contexts, onOpen }: Props) {
  const t = useT(), lang = useLang()
  const rail = useRef<HTMLDivElement>(null)
  const [paused, setPaused] = useState(false) // the pause button
  const [held, setHeld] = useState(false) // mouse or focus on the row
  const [still, setStill] = useState(false) // "reduced motion"
  const [overflow, setOverflow] = useState(false) // more cards than fit
  /** Changes with each input on the row; this restarts the countdown. */
  const [touched, setTouched] = useState(0)
  const touch = () => setTouched(n => n + 1)
  /**
   * A mouse drag: where it started. It counts as a drag only after `DRAG_START` pixels, so a plain
   * click still opens a card. The pointer is captured only then, because a captured pointer sends
   * its click to the row and not to the card.
   */
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null)
  /** True from the end of a drag until its click: that click must not open a card. */
  const dragged = useRef(false)
  const [dragging, setDragging] = useState(false)

  // the first performance per production with a note; a Map keeps the order of `items`
  const firsts = new Map<string, Item>()
  for (const it of items) {
    const id = it.ev.productionId
    if (contexts[id]?.[lang] && !firsts.has(id)) firsts.set(id, it)
  }
  // the teaser is made only for the cards that show: it splits the note into sentences, which takes time
  const entries = byScore([...firsts].map(([id, it]) => ({ id, it, score: contexts[id].score }))).slice(0, MAX_CARDS)
    .map(e => ({ ...e, text: teaser(contexts[e.id][lang]!, lang) }))
  const key = entries.map(e => e.id).join(' ')

  useEffect(() => {
    const m = matchMedia('(prefers-reduced-motion: reduce)')
    const set = () => setStill(m.matches)
    set(); m.addEventListener('change', set)
    return () => m.removeEventListener('change', set)
  }, [])
  // a new selection starts at the first card
  useEffect(() => {
    const r = rail.current
    if (!r) return
    r.scrollLeft = 0
    const ro = new ResizeObserver(() => setOverflow(r.scrollWidth > r.clientWidth + 2))
    ro.observe(r)
    return () => ro.disconnect()
  }, [key])

  /** Moves the row by one card; past either end, it goes to the other end. */
  const step = (dir: 1 | -1) => {
    const r = rail.current, card = r?.firstElementChild as HTMLElement | null
    if (!r || !card) return
    const width = card.offsetWidth + parseFloat(getComputedStyle(r).columnGap || '0')
    const behavior = still ? 'auto' : 'smooth'
    const end = r.scrollWidth - r.clientWidth
    if (dir > 0 && r.scrollLeft >= end - 2) r.scrollTo({ left: 0, behavior })
    else if (dir < 0 && r.scrollLeft <= 2) r.scrollTo({ left: end, behavior })
    else r.scrollBy({ left: dir * width, behavior })
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !overflow) return
    drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    if (!d.moved) {
      if (Math.abs(dx) < DRAG_START) return
      d.moved = true
      setDragging(true)
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    e.currentTarget.scrollLeft = d.left - dx
  }
  // the end of a drag: snap is on again, so the browser moves the row to the nearest card
  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    if (!d?.moved) return
    setDragging(false)
    dragged.current = true
    setTimeout(() => { dragged.current = false }) // no click came (the pointer left the window)
    touch()
  }

  const moving = overflow && !paused && !held && !still
  useEffect(() => {
    if (!moving) return
    const id = setTimeout(() => { step(1); touch() }, INTERVAL)
    return () => clearTimeout(id)
  }, [moving, touched])

  if (!entries.length) return null
  return (
    <section className="x-ctx" aria-label={t.cardsLabel} aria-roledescription="carousel"
      onPointerEnter={e => { if (e.pointerType === 'mouse') setHeld(true) }}
      onPointerLeave={e => { if (e.pointerType === 'mouse') setHeld(false) }}
      onFocus={() => setHeld(true)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false) }}>
      <div className="x-ctxhead">
        <b>{t.contextHead}</b>
        <p>{next ? `${t.cardsAhead} ${t.readAi}` : t.readAi}</p>
        {overflow && (
          <div className="x-ctxnav">
            <button onClick={() => { step(-1); touch() }} aria-label={t.cardsPrev}><ChevronLeft size={16} /></button>
            {!still && (
              <button onClick={() => setPaused(p => !p)} aria-pressed={paused} aria-label={paused ? t.cardsPlay : t.cardsPause}>
                {paused ? <Play size={13} fill="currentColor" /> : <Pause size={13} fill="currentColor" />}
              </button>
            )}
            <button onClick={() => { step(1); touch() }} aria-label={t.cardsNext}><ChevronRight size={16} /></button>
          </div>
        )}
      </div>
      <div className="x-ctxrail" ref={rail} data-drag={dragging || undefined} onTouchStart={touch} onWheel={touch} onKeyDown={touch}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onClickCapture={e => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); dragged.current = false } }}>
        {entries.map(({ id, it, text }) => (
          <button key={id} className="x-ctxcard" style={{ '--cat': CAT[it.category].color } as React.CSSProperties}
            onClick={() => { track('kontext-card', it); onOpen(it) }}>
            {/* the organizer, not the category: it says more and mostly implies the category, which the left bar's colour
                and the narrator show; screen readers still hear the category. A long name is cut, the time stays. */}
            <small><span className="x-sr">{t.cat[it.category].label}, </span><span className="x-ctxplace">{it.venue.organizer}</span>
              <span>&nbsp;· {it.day !== day && `${t.wd[weekday(it.day)]} ${dayLabel(it.day)} `}{fmt(it.s)}</span></small>
            {/* the narrator right after the title: no column of its own, so the note gets the full width */}
            <span className="x-ctxtitle"><span>{it.ev.title}</span><Narrator category={it.category} width={30} tight /></span>
            <span className="x-ctxnote">{text}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

/**
 * The order of the cards, by `Context.score` (highest first):
 * 1. the production with the highest score;
 * 2. the production with the highest score in another category, so the row starts with two categories;
 * 3. all others by score.
 * Productions without a score come last. Equal scores keep the given order (by start time).
 */
function byScore<T extends { it: Item; score: number | null }>(list: T[]): T[] {
  // `sort` is stable: equal scores keep the given order
  const out = [...list].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
  const other = out.findIndex(e => e.it.category !== out[0].it.category)
  if (other > 1) out.splice(1, 0, ...out.splice(other, 1))
  return out
}

/**
 * The start of a note, short enough to read at a glance: whole sentences until it has `MIN_TEASER`
 * characters. Above `MAX_TEASER`, it is cut at the last space before that, with "…".
 * `Intl.Segmenter` finds the sentences, so "z. B." or "1791." in a sentence do not end it.
 */
export function teaser(note: string, lang: Lang): string {
  let out = ''
  for (const { segment } of new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(note.trim())) {
    out += segment
    if (out.trim().length >= MIN_TEASER) break
  }
  out = out.trim()
  if (out.length <= MAX_TEASER) return out
  const cut = out.slice(0, MAX_TEASER)
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:–-]+$/, '') + ' …'
}
