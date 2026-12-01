'use client'
import type { Item, Window } from '@/lib/plan'
import { CATEGORIES } from '@/lib/types'
import { DAY0, dayLabel, weekday } from '@/lib/time'
import { useT } from '../i18n'
import { CAT, PALETTE } from '@/lib/colors'

type Props = {
  days: string[]
  selected: string
  win: Window
  /** Items per day, category filter applied. */
  itemsOf: (day: string) => Item[]
  /** How many items are still to come on that day. */
  countOf: (day: string) => number
  /** How many of those are starred ("Nur ★"). */
  starsOf: (day: string) => number
  onSelect: (day: string) => void
  /** The "later" button: everything after the seven days. `weekly` = performances per week; `stars` = starred ones in all. */
  later: { key: string; until: string; count: number; stars: number; weekly: number[] }
}

/**
 * Seven day buttons, each with a 24-bar sparkline of how much is on per hour (the red band marks
 * the part the timeline shows), and one "later" button for the months after them, with one bar per week.
 * The seven sparklines share one scale (the busiest hour of the seven days), so a quiet day looks quiet next
 * to a full one. Each bar is stacked by category (in `CATEGORIES` order, from the bottom), so a card also shows
 * what is on. The "later" sparkline counts per week, a different unit: one colour, its own scale.
 * The top line of each card shows "★ n", the starred performances still to come (none: no mark).
 */
export function DayStrip({ days, selected, win, itemsOf, countOf, starsOf, onSelect, later }: Props) {
  const t = useT()
  const wmax = Math.max(1, ...later.weekly), bw = 96 / Math.max(1, later.weekly.length)
  const wa = (win[0] - DAY0) / 60 * 4, wb = (win[1] - DAY0) / 60 * 4
  // shows running at the middle of each hour, per day and category; one maximum (of the hour totals) for all seven days
  const counts = days.map(d => {
    const items = itemsOf(d)
    return Array.from({ length: 24 }, (_, h) => {
      const t = DAY0 + h * 60 + 30, on = items.filter(it => it.s <= t && it.e > t)
      return CATEGORIES.map(c => on.filter(it => it.category === c).length)
    })
  })
  const max = Math.max(1, ...counts.flat().map(cs => cs.reduce((a, b) => a + b, 0)))
  const stars = (n: number) => n > 0 && <span title={t.starCount(n)} aria-label={t.starCount(n)}>★{n}</span>
  return (
    <div className="x-days" role="group" aria-label={t.dayGroup}>
      {days.map((d, i) => {
        const cnt = counts[i]
        // stacked segments of one hour: y from the baseline (22) up, 20 units for the busiest hour of the week
        const segs = (cs: number[], h: number) => {
          let y = 22
          return CATEGORIES.map((c, k) => {
            if (!cs[k]) return null
            const ht = cs[k] / max * 20
            y -= ht
            return <rect key={`${h}-${c}`} x={h * 4 + 0.4} y={y} width={3.2} height={ht} fill={CAT[c].color} />
          })
        }
        return (
          <button key={d} className="x-day" aria-pressed={d === selected} onClick={() => onSelect(d)}>
            {/* days without a label keep an empty line, so all dates line up */}
            <small><span>{i === 0 ? t.today : i === 1 ? t.tomorrow : ' '}</span>{stars(starsOf(d))}</small>
            <strong>{t.wd[weekday(d)]} {dayLabel(d)}</strong>
            <span>{t.events(countOf(d))}</span>
            <svg viewBox="0 0 96 22" preserveAspectRatio="none" aria-hidden="true">
              <rect x={wa} y={0} width={wb - wa} height={22} fill={PALETTE.red} opacity={0.28} />
              {cnt.map(segs)}
              <line x1={0} x2={96} y1={21.6} y2={21.6} stroke="currentColor" strokeWidth={0.8} />
            </svg>
          </button>
        )
      })}
      <button className="x-day x-later" aria-pressed={selected === later.key} onClick={() => onSelect(later.key)}>
        <small><span>{t.later}</span>{stars(later.stars)}</small>
        <strong>{t.until(dayLabel(later.until))}</strong>
        <span>{t.shows(later.count)}</span>
        <svg viewBox="0 0 96 22" preserveAspectRatio="none" aria-hidden="true">
          {later.weekly.map((c, w) => c ? <rect key={w} x={w * bw + 0.3} y={22 - c / wmax * 20} width={Math.max(0.8, bw - 0.9)} height={c / wmax * 20} fill="currentColor" /> : null)}
          <line x1={0} x2={96} y1={21.6} y2={21.6} stroke="currentColor" strokeWidth={0.8} />
        </svg>
      </button>
    </div>
  )
}
