# Ideas for later

Ideas that were built or designed once and then left out. Each entry says what it is, why it was left
out, and where the code is.

## Date strip per production

**What:** a small timeline on each entry of the overview ("Übersicht"). It shows every upcoming
performance of the production as one tick, with a label as "12 Termine bis 14.03." or "Nur dieser
Termin angekündigt". The shown performance is ink and taller; months are faint ticks under the axis.

**Why it works:** all strips use the same axis (today to the end of the horizon, 183 days). So the
strips compare at a glance (small multiples, after Edward Tufte): a film that runs for the next two
weeks is a short cluster on the left, a repertoire piece is ticks across the whole season, a production
with its last date is one tick.

**Why it was left out:** the overview was simplified to the owner's mockup (November 2026). The strip
did not fit the calmer cards.

**Code:** commit `3ea16ab` (branch `uebersicht`, pull request #104), `frontend/components/explorer/overview.tsx`:
the `Dates` component and `monthTicks()`. It draws one SVG per entry with one `<path>` per mark style
(never an element per performance). It reads the dates from `CardContext` (`data.dates(it)`), so it
also shows dates outside the selected day.

**Where it could go:** the event card, beside "+N weitere Termine"; or the "Auch heute" list, under the
place line.
