'use client'
import { useContext } from 'react'
import type { Item } from '@/lib/plan'
import type { Category } from '@/lib/types'
import { dayLabel, daysBetween, shiftDate } from '@/lib/time'
import { CAT } from '@/lib/colors'
import { useT } from '../i18n'
import { CardContext } from './event-card'

/** Width and height of the date strip, in SVG units (it scales with the type, see `.x-ovspark`). */
const SPARK_W = 132, SPARK_H = 12

/** The date strips' common axis: its first day, its length in days, and the month ticks under it (drawn once). */
export type Strip = { from: string; days: number; months: string; range?: readonly [string, string] }

/** The x position of a day on the date strip, from `from` (left edge) to the last day of the horizon (right edge). */
const sparkX = (from: string, days: number) => (day: string) =>
  (Math.max(0, Math.min(days - 1, daysBetween(from, day))) / (days - 1)) * (SPARK_W - 2) + 1

/** The month ticks under the axis: the same for every entry, so the overview computes them once. */
export function monthTicks(from: string, days: number) {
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
 * before it are grey. The label says how many dates and until when. The Merkzettel shows it too, without
 * `range` (no selection there): no band, all dates in the category colour.
 * One `<path>` per mark style, never an element per performance.
 */
export function Dates({ it, all: fallback, strip }: { it: Item; all?: Item[]; strip: Strip }) {
  const t = useT(), data = useContext(CardContext)
  const shown = it, category: Category = shown.category
  const all = data?.dates(shown) ?? fallback ?? [shown]
  const x = sparkX(strip.from, strip.days)
  // dates before the selection grey (behind what you browse: in "later" the first week, on a day the days
  // up to it); from the selection on in the category colour
  let inside = '', outside = ''
  for (const d of all) {
    if (d.id === shown.id) continue
    const tick = `M${x(d.day).toFixed(1)} 3V${SPARK_H - 2}`
    if (!strip.range || d.day >= strip.range[0]) inside += tick; else outside += tick
  }
  const sx = x(shown.day).toFixed(1), last = all[all.length - 1]
  return (
    <span className="x-ovdates">
      <svg className="x-ovspark" viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} aria-hidden="true">
        {strip.range && <Band range={strip.range} strip={strip} />}
        <path d={`M0 ${SPARK_H - 2.5}H${SPARK_W}`} stroke="var(--grey)" strokeWidth="1" />
        <path d={strip.months} stroke="var(--grey)" strokeWidth="1" />
        <path d={outside} stroke="var(--grey)" strokeWidth="1.6" opacity=".45" />
        <path d={inside} stroke={CAT[category].color} strokeWidth="1.6" />
        <path d={`M${sx} 0V${SPARK_H - 2}`} stroke="var(--ink)" strokeWidth="2.4" />
      </svg>
      <span>{all.length > 1 ? t.ovDates(all.length, dayLabel(last.day)) : t.ovLast}</span>
    </span>
  )
}

/** The selection on the date strip's axis: a faint red band, as the day buttons mark what the timeline shows. At least 2 units wide (one day is less). */
function Band({ range, strip }: { range: readonly [string, string]; strip: Strip }) {
  const x = sparkX(strip.from, strip.days), x0 = x(range[0]) - 1, x1 = x(range[1]) + 1
  return <rect x={x0} y={0} width={Math.max(2, x1 - x0)} height={SPARK_H - 2.5} fill="var(--red)" opacity=".16" />
}
