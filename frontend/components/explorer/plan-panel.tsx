'use client'
import { useContext, useState } from 'react'
import { ArrowRight, ArrowUpRight, Bookmark } from 'lucide-react'
import { timeRange, type Item } from '@/lib/plan'
import { dayLabel, fmt, weekday } from '@/lib/time'
import { useT } from '../i18n'
import { CAT } from '@/lib/colors'
import { CardContext } from './event-card'

/**
 * "Merkzettel": every saved performance from today on, whatever day is selected, grouped by day.
 * Within a day the steps show the breaks and overlaps between them. `picks` is in date and time
 * order; `suggestion` (a performance of the selected day) fills the empty panel.
 * A step is a short form of the event card, in the same order: kicker, title, place, "+N" button,
 * buttons. The title opens the full card; "+N" opens it with its dates drawer open.
 * Each fact shows once: the day header holds only the date, the step its time. The city shows only
 * when the picks lie in more than one city, and not when the venue's name already holds it.
 */
type Props = {
  picks: Item[]
  today: string
  suggestion?: Item
  onToggle: (id: string) => void
  /** Opens the event card of a performance; `'dates'`: with its dates drawer open. */
  onOpen: (it: Item, open?: 'dates') => void
}

export function PlanPanel({ picks, today, suggestion, onToggle, onOpen }: Props) {
  const t = useT(), data = useContext(CardContext)
  /** The other upcoming dates of the production, as the event card counts them. */
  const others = (it: Item) => (data?.dates(it).length ?? 1) - 1
  const [copied, setCopied] = useState('')
  const byDay = new Map<string, Item[]>()
  picks.forEach(it => byDay.set(it.day, [...(byDay.get(it.day) ?? []), it]))
  const dayName = (d: string) => (d === today ? t.today : t.wd[weekday(d)].toUpperCase()) + ' ' + dayLabel(d)
  const manyCities = new Set(picks.map(s => s.venue.city)).size > 1
  const place = (s: Item) => manyCities && !s.venue.name.includes(s.venue.city) ? `${s.venue.name} · ${s.venue.city}` : s.venue.name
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
                  <div className="x-step" key={s.id}>
                    <small>{t.cat[s.category].tag} / {timeRange(s, t)}</small>
                    <h3><button onClick={() => onOpen(s)} aria-label={t.detailsFor(s.ev.title)}>{s.ev.title}</button></h3>
                    <p><i style={{ background: CAT[s.category].color }} /><span>{place(s)}{s.ev.price ? ' · ' + s.ev.price : ''}</span></p>
                    {others(s) > 0 && (
                      <div className="x-tags">
                        <button className="x-more" onClick={() => onOpen(s, 'dates')}>{t.moreDates(others(s))} <ArrowRight size={13} /></button>
                      </div>
                    )}
                    <div className="x-popbtns">
                      <button onClick={() => onToggle(s.id)}><Bookmark size={15} fill="currentColor" />{t.removeShort}</button>
                      {s.ev.url && <a href={s.ev.url} target="_blank" rel="noopener noreferrer">{t.tickets}<ArrowUpRight size={15} /></a>}
                    </div>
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
