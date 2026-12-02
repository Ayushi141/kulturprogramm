'use client'
import { useContext, useState, type CSSProperties } from 'react'
import { ArrowUpRight, Bookmark } from 'lucide-react'
import { timeRange, type Item } from '@/lib/plan'
import { dayLabel, fmt, weekday } from '@/lib/time'
import { useT } from '../i18n'
import { CardContext } from './event-card'
import { Dates, monthTicks, type Strip } from './date-strip'

/**
 * "Merkzettel": every saved performance from today on, whatever day is selected, grouped by day.
 * Within a day the steps show the breaks and overlaps between them. `picks` is in date and time
 * order; `suggestion` (a performance of the selected day) fills the empty panel.
 * A step is a short form of the event card, without a frame: a category-coloured line at its left edge,
 * kicker, title, place, the date strip (`Dates`, the overview's), "Tickets", and the filled bookmark in the
 * corner, which removes the pick. The title opens the full card; the date strip opens it with its dates
 * drawer open.
 * Each fact shows once: the day header holds only the date, the step its time. The city shows only
 * when the picks lie in more than one city, and not when the venue's name already holds it.
 */
type Props = {
  picks: Item[]
  today: string
  /** Length of the date strips' axis in days, from today (as in the overview). */
  horizon: number
  suggestion?: Item
  onToggle: (id: string) => void
  /** Opens the event card of a performance; `'dates'`: with its dates drawer open. */
  onOpen: (it: Item, open?: 'dates') => void
}

export function PlanPanel({ picks, today, horizon, suggestion, onToggle, onOpen }: Props) {
  const t = useT(), data = useContext(CardContext)
  /** The other upcoming dates of the production, as the event card counts them. */
  const others = (it: Item) => (data?.dates(it).length ?? 1) - 1
  const [copied, setCopied] = useState('')
  const byDay = new Map<string, Item[]>()
  picks.forEach(it => byDay.set(it.day, [...(byDay.get(it.day) ?? []), it]))
  const dayName = (d: string) => (d === today ? t.today : t.wd[weekday(d)].toUpperCase()) + ' ' + dayLabel(d)
  const manyCities = new Set(picks.map(s => s.venue.city)).size > 1
  const place = (s: Item) => manyCities && !s.venue.name.includes(s.venue.city) ? `${s.venue.name} · ${s.venue.city}` : s.venue.name
  // one axis for all date strips: today to the horizon, no selection band
  const strip: Strip = { from: today, days: horizon, months: monthTicks(today, horizon) }
  const heading = <h2>{t.pickList}<span className="period">.</span></h2>

  if (!picks.length) return (
    <section className="x-plan" id="my-evening">
      {heading}
      <p className="x-sum">{t.empty}</p>
      <p className="x-emptyplan">{t.emptyText}{suggestion && <>{t.emptyTry}<button onClick={() => onToggle(suggestion.id)}>{t.at(suggestion.ev.title, fmt(suggestion.s))}</button>{t.emptyTryEnd}</>}</p>
    </section>
  )

  const copy = async () => {
    const txt = [...byDay].map(([d, plan]) => `${t.dateline(t.wdl[weekday(d)], dayLabel(d))}\n` + plan.map(s =>
      `${timeRange(s, t)}  ${s.ev.title} (${s.venue.name}, ${s.venue.city})${s.ev.url ? '\n             ' + s.ev.url : ''}`).join('\n')).join('\n\n')
    try { await navigator.clipboard.writeText(txt); setCopied(t.copied) } catch { setCopied(t.copyBlocked) }
    setTimeout(() => setCopied(''), 1400)
  }
  return (
    <section className="x-plan" id="my-evening">
      {heading}
      <p className="x-sum">{t.laterSum(picks.length, byDay.size)}</p>
      {[...byDay].map(([d, plan]) => {
        return (
          <div className="x-planday" key={d}>
            <p><b>{dayName(d)}</b></p>
            <div className="x-steps">
              {plan.map((s, i) => {
                // minutes between this end (estimated when not announced) and the next start
                const nx = plan[i + 1], gap = nx ? nx.s - s.e : 0
                const leg = gap < 0 && s.endKnown ? ' x-bad' : '' // red only for a certain overlap
                return [
                  <div className="x-step" key={s.id} style={{ '--cat': `var(--cat-${s.category})` } as CSSProperties}>
                    <div>
                      <small>{t.cat[s.category].tag} / {s.endKnown ? timeRange(s, t) : `${t.from} ${fmt(s.s)}`}</small>
                      <h3><button onClick={() => onOpen(s)} aria-label={t.detailsFor(s.ev.title)}>{s.ev.title}</button></h3>
                      <p>{place(s)}{s.ev.price ? ' · ' + s.ev.price : ''}</p>
                      {others(s) > 0
                        ? <button className="x-stepdates" onClick={() => onOpen(s, 'dates')}><Dates it={s} strip={strip} /></button>
                        : <Dates it={s} strip={strip} />}
                      {s.ev.url && <a className="x-steptix" href={s.ev.url} target="_blank" rel="noopener noreferrer">{t.tickets}<ArrowUpRight size={15} /></a>}
                    </div>
                    <button className="x-unpick" onClick={() => onToggle(s.id)} aria-label={t.removeShort} title={t.removeShort}><Bookmark size={18} fill="currentColor" /></button>
                  </div>,
                  nx && <div className={'x-leg' + leg} key={s.id + '-leg'}>
                    <b>→</b>{!s.endKnown
                      ? t.endNotAnnounced + (gap < 0 ? ' – ' + t.mayOverlapShort : '')
                      : (gap < 0 ? t.overlapsBy(-gap) : gap === 0 ? t.backToBack : t.breakOf(gap))}
                  </div>,
                ]
              })}
            </div>
          </div>
        )
      })}
      <div className="x-planbtns"><button onClick={copy}>{copied || t.copyPlan}</button></div>
    </section>
  )
}
