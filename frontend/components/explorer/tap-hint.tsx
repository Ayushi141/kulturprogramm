'use client'
import { useEffect, useRef, useState } from 'react'
import type { Item } from '@/lib/plan'
import { track } from '@/lib/track'
import { useT } from '../i18n'

/** Set when the visitor dismissed the hint; the hint never shows again in this browser. */
const STORE = 'kulturprogramm.hint.v1'
/** Width of the sticker in CSS px; `.x-taphint` in explorer.css has no width of its own. */
const HINT_W = 250

/**
 * Whether the tap hint is due: a touch screen (no hover, so nothing else shows that a bar opens)
 * that has not dismissed it yet. False on the server and until the first effect, because it
 * needs `matchMedia` and localStorage.
 * `dismiss` hides it for good: `via` is "button" ("Alles klar") or "bar" (any bar tap).
 */
export function useTapHint(): [boolean, (via: 'button' | 'bar', it: Item) => void] {
  const [due, setDue] = useState(false)
  useEffect(() => {
    try { setDue(matchMedia('(pointer: coarse)').matches && !localStorage.getItem(STORE)) } catch { /* storage blocked: no hint */ }
  }, [])
  const dismiss = (via: 'button' | 'bar', it: Item) => {
    if (!due) return
    setDue(false)
    try { localStorage.setItem(STORE, '1') } catch { /* storage blocked: the hint comes back next visit */ }
    track('hint-dismiss', it, { via })
  }
  return [due, dismiss]
}

/**
 * The tap hint: a dashed ring around one bar and a sticker below it. `bar` is the bar's box in
 * CSS px inside `.x-chart`; `chartW` is the chart's width, so the sticker stays inside it.
 * The ring lets taps through to the bar. A tap on the sticker never starts a pan (timeline.tsx).
 */
export function TapHint({ it, bar, chartW, onOk }: {
  it: Item
  bar: { x: number; y: number; w: number; h: number }
  chartW: number
  onOk: () => void
}) {
  const t = useT()
  // one `hint-shown` per page view, also when the hint moves to another bar
  const counted = useRef(false)
  useEffect(() => {
    if (counted.current) return
    counted.current = true
    track('hint-shown', it)
  }, [it])
  const left = Math.max(8, Math.min(bar.x, chartW - HINT_W - 12))
  // the arrow points at the bar's start (its title), kept on the sticker's top edge
  const arrow = Math.max(14, Math.min(HINT_W - 32, bar.x + Math.min(bar.w, 60) / 2 - left - 9))
  return <>
    <div className="x-hintring" aria-hidden="true" style={{ left: bar.x - 4, top: bar.y - 4, width: bar.w + 8, height: bar.h + 8 }} />
    <div className="x-taphint" role="note" style={{ left, top: bar.y + bar.h + 14, width: HINT_W }}>
      <svg width="18" height="11" viewBox="0 0 18 11" aria-hidden="true" style={{ left: arrow }}>
        <path d="M1 10.5 L9 1.5 L17 10.5" />
      </svg>
      <b>{t.tapHintHead}</b>
      <p>{t.tapHintBody}</p>
      <button onClick={onOk}>{t.tapHintOk}</button>
    </div>
  </>
}
