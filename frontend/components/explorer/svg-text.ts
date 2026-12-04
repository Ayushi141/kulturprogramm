import { useEffect, useState } from 'react'
/**
 * Text in the SVG charts (day timeline and season timeline): the type styles
 * and canvas-based measurement, since SVG has no text-overflow.
 */

export const MONO = "'Courier Prime', 'Courier New', monospace"  // as --mono in globals.css
export const SANS = 'Arial, Helvetica, sans-serif'
export const DISPLAY = 'Poster, Impact, sans-serif'

/**
 * Type styles at the chart's zoom `Z`: the same system as the page (see "Type system" in explorer.css).
 * The chart draws in logical px and scales everything by Z. Each size is rounded so that it is a
 * whole number of screen pixels, as the page rounds `--zs` sizes up: a fractional size renders soft.
 * `F`: the same sizes as canvas fonts, for text measurement (`width`, `fitText`, `wrapText`).
 */
export function typeAt(Z: number) {
  /** Logical size for base size `n`: on screen, `n * Z` rounded up to a whole pixel. */
  const px = (n: number) => Math.ceil(n * Z - 1e-6) / Z
  const label = px(11), mark = px(11), text = px(12), ui = px(13), title = px(15)
  return {
    T: {
      label: { fontFamily: MONO, fontSize: label, fontWeight: 700 }, // labels, axis times, badges
      mark: { fontFamily: MONO, fontSize: mark }, // small marks: overview ticks, times in bars
      text: { fontFamily: MONO, fontSize: text }, // sentences
      ui: { fontFamily: SANS, fontSize: ui, fontWeight: 700 }, // venue names
      title: { fontFamily: DISPLAY, fontSize: title }, // bar and production titles
    },
    F: {
      label: `bold ${label}px ${MONO}`, mark: `${mark}px ${MONO}`, text: `${text}px ${MONO}`,
      ui: `bold ${ui}px ${SANS}`, title: `${title}px ${DISPLAY}`,
    },
  } as const
}
/** Tracking for uppercase labels (.08em). */
export const TRACK = 0.88

let ctx: CanvasRenderingContext2D | null = null
/**
 * False until a chart has hydrated. The server cannot measure text, so it estimates (7 px per character); the
 * browser's first render must give the same text, or React's hydration fails. `useMeasure()` turns real measuring on.
 */
let measuring = false

/**
 * Turns real text measuring on after the first render and renders again; once more when the web fonts are in.
 * The returned number changes each time: put it into the dependencies of a `useMemo` that measures text.
 */
export function useMeasure() {
  const [n, setN] = useState(0)
  useEffect(() => {
    measuring = true
    setN(1)
    document.fonts?.ready.then(() => setN(2))
  }, [])
  return n
}

/** Width of `s` in px when drawn in `font`. */
export function width(s: string, font: string) {
  if (!measuring || typeof document === 'undefined') return s.length * 7
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return s.length * 7
  ctx.font = font
  return ctx.measureText(s).width
}

/** `s`, shortened with "…" to at most `max` px. */
export function fitText(s: string, max: number, font: string) {
  if (width(s, font) <= max) return s
  let t = s
  while (t.length > 1 && width(t + '…', font) > max) t = t.slice(0, -1)
  return t.trimEnd() + '…'
}

/** Splits text into lines no wider than `max` px. */
export function wrapText(s: string, max: number, font: string) {
  const lines: string[] = []
  let line = ''
  for (const word of s.split(' ')) {
    const next = line ? line + ' ' + word : word
    if (line && width(next, font) > max) { lines.push(line); line = word } else line = next
  }
  return line ? [...lines, line] : lines
}
