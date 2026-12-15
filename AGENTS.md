# AGENTS.md

Repository notes for coding agents. Verify operational details against the server before relying on them.

## Purpose and layout

This project collects cultural events from venue websites, stores them in PostgreSQL, and displays upcoming events in a Next.js frontend.

```text
kulturprogramm/
├── backend/
│   ├── deploy/       # Docker Compose and database initialization SQL
│   ├── enricher/     # writes the context notes through OpenRouter (main.py, Dockerfile)
│   └── scraper/      # Python scraper and its Dockerfile
├── docs/             # documentation for specific tasks (scrapers.md, analytics.md), README images
├── frontend/         # Next.js frontend
└── pyproject.toml    # uv project for local scraper development (with uv.lock)
```

## Runtime and services

- `backend/deploy/compose.yaml` defines PostgreSQL, scraper, enricher, frontend, pgAdmin and Umami services
  (paths relative to `backend/deploy/`; run Compose there, project `deploy`).
- PostgreSQL uses `postgres:18`; the configured database and user are both `kultur`.
- Scraper and enricher use `python:3.15-slim` with unpinned `httpx`, `beautifulsoup4`, `psycopg[binary]` 3
  (scraper also `pillow`).
- The frontend is a Next.js application (`node:22-alpine` image, `frontend/Dockerfile`). `getProgramme()`
  (`frontend/lib/get-programme.ts`) reads the events from 6 hours ago to 183 days ahead and maps
  `theater`, `oper`, `tanz`, `konzert`, `film` to `theatre`, `opera`, `dance`, `concerts`, `movies`.
  Without `PGPASSWORD_FILE` it shows a demo programme. Data contract: `frontend/lib/types.ts`.
- Timeline rows: city → organizer → venue (`groupVenues` in `lib/plan.ts`); a frontend `Venue` is one
  organizer at one venue. A venue named like its organizer gets no line of its own. The day strip shows
  7 days plus a "later" button for days 8–183; the 7 hour sparklines share one scale. Phones (chart ≤ 700 px,
  `NARROW`): the day timeline is the whole day at a fixed scale (`PX_PER_H`, 80 px per hour) that the reader swipes
  sideways (native scrolling, `.x-tlscroll`); the row labels lie over it in an SVG of their own (`.x-tllabels`, no
  pointer events). There the whole-day strip only shows and moves the view: a tap or drag jumps to that time; it
  never sets the view's length. The view goes to the page (`onWindow`) when the scrolling stops. The page opens on today; with nothing left today in the saved cities, on
  tomorrow (a shared link opens on its own day). "Later": without tails (a production that plays in the strip and has no later date beyond its first 3 days, `TAIL_DAYS`:
  the rest of a cinema week); one line per production with one square per performance, outlined in its `CAT_DARK` colour
  (`season-timeline.tsx`) or the overview by month. The season timeline draws each production
  as one hit area (`data-lane`) and one `<path>` per mark style, never elements per performance (thousands made each
  click slow); `hitAt()` finds the performance from the pointer's x; a production's title (`data-title`) opens its first one. The lists it gets are cached (`useMemo` in
  `guide.tsx`): a new array on each render makes it lay out again. Picks are saved under the day of
  each performance; "Merkzettel" (`plan-panel.tsx`) lists all of them from today on, by day, each as a
  short event card without a frame (a category line at the left edge; title: the full card; the overview's date strip,
  `date-strip.tsx`: the card with its dates drawer open; the filled bookmark in the corner removes it). Each fact shows once: the day
  header holds only the date; the city only when the picks lie in more than one city and the venue name lacks it. One mark says "picked": in the
  day timeline an ink line under the bar (start dot, hollow end dot), in the season timeline an ink square; the
  thicker outline marks the open card. The print-shop grid (`main#top`) shows only where an element has no
  background: the Merkzettel and the overview's list rows have one.
  Touch screens get a one-time tap hint (`tap-hint.tsx`) under the top bar in view with a note (else the top bar); "Alles klar" or any bar
  tap closes it for good (localStorage `kulturprogramm.hint.v1`).
- Cities: a setting in the header (`city-picker.tsx`), which cities' events the page shows. It is saved in
  localStorage (`kulturprogramm.cities.v1`, a list; no entry: all cities, so new cities show up). One
  predicate, `shown` in `guide.tsx`, applies cities and categories everywhere; picks always stay visible.
  Category and city buttons work like shop filters: none pressed shows all; pressed ones show only themselves (`cats`;
  cities: all on counts as none pressed, so the first tap shows only that city; the last one off shows all).
  "Nur ★" switch (`top`, not saved): only starred productions (`starred`): per category the best 15 % of the loaded
  programme's scored productions (`STAR_SHARE`), each with `score` 65 or more (`STAR_MIN`); unscored ones hide too.
  "In focus" (both views, so the header does not change with the view): the upcoming performance with the highest `score` on the selected day (or in "later"); ties: the
  earlier one; nothing scored left: no card. It ignores the categories but not the cities. With a note, it shows the note's start under the title
  (`teaser()`, two lines) and opens the event card with the context drawer open.
- Event card: framed blocks (`.x-door`: a label, a preview; a door to a drawer has the overview's yellow arrow tab). Dates
  (`CardContext`, `guide.tsx`), always shown; the label: „N Termine", „· zum letzten Mal" on the last, „Nur dieser Termin".
  All dates within 14 days (`SHORT_DAYS`, most films) or one date: the week grid in the card (`DayGrid`: whole weeks, Monday first, from the first date's week to the last's, two or three weeks), no drawer.
  Longer: the next three months in the grid's style (`ThreeMonths`, a square per day), a door to the drawer with the times as one rule (`timeRule()`: the usual time, then the weekdays
  that differ) and one small calendar per month (an even number). A tap on a day switches the card in place. Kontext (only with a note): the note's first sentences (`teaser()`); the drawer shows the note as a whispered
  speech bubble: its narrator speaks (`NARRATOR` in `mascots.tsx`: Opernglas for opera, Ticket for films, else Souffleur); without a note a fixed line from `i18n.ts`. Buttons, in this order also in the
  overview: "Tickets" (filled), "Merken" (bookmark; "Entfernen" when picked), "Teilen". Phones (`IN_CARD`, ≤ 700 px): a drawer opens inside the card (`.x-inset`) between
  details and buttons, the card scrolls to its kicker (poster one scroll up; Kontext: to the card's bottom), the buttons stay at its bottom edge (sticky); the drawer's
  dashed top line is a ticket perforation, two notches cut by a mask at `--cut` (`placeCut()`), shadow as `drop-shadow` on `.x-cardwrap`.
  The photo is a square cut from the poster's centre (at most 62 % of the screen height); its sticker „Anzeigen" (tap icon) shows the whole poster. More than 120 px of page scrolling closes
  the card, in the dialog as in the timelines' popover (`SCROLL_CLOSE`, `event-card.tsx`); any tap outside only closes it,
  also on a bar (`TAP_CLOSE_MS`).
  "Teilen" shares `/e/<id>` (`components/share-page.tsx`) and warms its preview `/e/<id>/preview.jpg`
  (`lib/og-image.tsx`: JPEG, photos via sharp, last 300 kept in memory).
- Context cards (`context-cards.tsx`): small cards above the day strip (both views), one card per
  production of the selected day, also those that already started (`readItems`; kicker: organizer · time, the category only as colour bar, narrator and screen-reader text; title + the note's first sentences, `teaser()`), by score (`byScore()`: the best,
  then the best of another category, then the rest; no score: last; at most 20, `MAX_CARDS`; never the production "In focus", which is already on the page); when that day has no note, the next day with notes (`cardItems` in
  `guide.tsx`; dates in the kicker, a head line says so). A tap opens the event card with the context drawer open. A scroll-snap row: swipe, mouse drag or arrows; after 6 s without input it moves on by one card.
  It stops on hover, focus, its pause button and with "reduced motion". Umami event `kontext-card` (`track()`).
- "Übersicht" view (`overview.tsx`, `#overview`; old links `#poster`, `#context` open it): follows the day strip; one
  entry per production (`productions()`) at its first performance (time: that one only); in three sections by `score` (not shown): "Ganz oben" (the best 3: "Der
  Abend" large left with "Tickets" and "Merken", 2 and 3 right), "Lohnt sich" (the next 3, cards in a row; not on phones, there they join the list),
  "Auch heute" (or "morgen", the weekday; "later": one section per month, "Dezember 2026"): the rest and the unscored,
  by time, a two-column list). The first two show the whole note; the list cuts it to three lines plus "Weiterlesen", and opens the card on
  "Kontext". A tap anywhere opens the event card (a cover button's `::after`); tap cues: an arrow tab (yellow, black
  arrow) in each card's corner, a grey arrow at each row's right edge, cards sink into their shadow while pressed. Images: one format for all,
  portrait DIN A 1 : √2 (`.x-ovposter`; most productions have film posters), others cut from the centre. NEU:
  `imported_at` under 7 days old. Umami event `overview-open`. Date strip on every entry (`Dates`, `date-strip.tsx`): each upcoming
  performance as a tick on one axis for all entries (today to the horizon), one `<path>` per mark style; a faint red
  band marks the selection, dates before it are grey.
- Interface texts: `frontend/lib/i18n.ts`, German at `/` (default), English at `/en`; data untranslated.
- Search engines: the server renders the full programme of the opening day (`start` prop of `Guide`, the server's
  `cultureDay()`); the browser then applies its clock and saved cities. Chart text is estimated until hydration
  (`useMeasure()`, `svg-text.ts`), so server and client HTML match. `app/robots.ts`, `app/sitemap.ts`; JSON-LD in
  `lib/json-ld.tsx` (site on `/`, `/en`; one event on `/e/<id>`). An unknown `/e/<id>` answers 404.
  Plain server pages from the same programme (`lib/productions.ts`; addresses in `lib/slug.ts`): one per production
  with upcoming dates, `/veranstaltung/<source>/<title>` (EN `/en/event/…`; key `UNIQUE (source, title)`, survives a
  refill), and one per city, `/koeln` (EN `/en/koeln`). Both are in the sitemap; the footer links the cities.
- Caddy runs on the host (`backend/deploy/Caddyfile`, copied to `/etc/caddy/Caddyfile`): HTTPS (no HTTP/3), the site
  on `localhost:3000`, Umami (visitor statistics) on `localhost:3001` at `stats.kulturprogramm.eu`. The site
  loads the Umami tracker from its own domain: `/k/s.js` and events `/k/e` (`root-layout.tsx`); the recorder
  (replays, heatmaps) `/k/r.js`, sends to `/k/api/…`, not with Do Not Track (`umami-recorder.tsx`).
  Click events: `track()` in `lib/track.ts`. What is counted, how to read it, how to add an event:
  [`docs/analytics.md`](docs/analytics.md).
- Legal pages: `/impressum`, `/datenschutz` (EN `/en/imprint`, `/en/privacy`), texts in `lib/legal.tsx`; update the
  privacy text with any new data processing. The imprint's contact form stores into `messages` (`/api/contact`).
- Installable (PWA): `frontend/app/manifest.ts`, starts at `/`; icons from `public/icon.svg`, maskable one with the star in the safe zone.
- Compose expects the host password file at `/etc/kulturprogramm/pg_password` (not `/run`, emptied
  at boot). All services restart with the host (`unless-stopped`).

## Database

The schema, in short (full: `backend/deploy/init.sql`):

```sql
-- images (key: first 32 hex digits of the bytes' sha256, source_url, content_type, data,
-- fetched_at), served at /img/<key>; messages (contact form)
CREATE TABLE productions (  -- one per title per source (Source.name)
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source      text NOT NULL,  -- the website's key (Source.name)
    title       text NOT NULL,
    category    text NOT NULL CHECK (category IN ('film', 'theater', 'oper', 'konzert', 'tanz')),
    image_key   text REFERENCES images (key),
    imported_at timestamptz NOT NULL DEFAULT now(),  -- first save; never updated (order: id)
    note_de     text,          -- context note (enricher); NULL with enriched_at set: nothing found
    note_en     text,
    score       smallint,      -- 0–100, artistic standing (enricher, `SCORE_RULES`)
    enriched_at timestamptz,   -- NULL: not looked up yet
    UNIQUE (source, title)
);

CREATE TABLE events (  -- one dated performance or screening
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    production_id bigint      NOT NULL REFERENCES productions (id),
    organizer     text        NOT NULL,  -- who hosts it, in full ("Tanztheater Wuppertal Pina Bausch")
    venue         text        NOT NULL,  -- stage or building; a production can play at several
    city          text        NOT NULL,
    starts_at     timestamptz NOT NULL,
    ends_at       timestamptz,
    url           text,
    updated_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (production_id, venue, city, starts_at)
);
CREATE INDEX events_starts_at ON events (starts_at);  -- the frontend's window
CREATE INDEX events_production_id ON events (production_id);
```

`init.sql` runs when PostgreSQL initializes an empty data volume; changing it does not update an
existing database. Recreate the database (`docker compose down -v`, then start PostgreSQL and run
the scraper; it refills everything in minutes). No migration files.

Title, category and image live once per production; events hold date, organizer and place. `save()`
upserts new images, then productions (category, `image_key` kept when the new lookup
found none), then events (`ends_at`, `url`, `updated_at` on a conflict). Two writers share
`productions`: the scraper and the enricher each update only their own columns, never whole rows.
Events that disappear from a program are not removed, so cancelled or expired rows can remain.

## Frontend typography

All text styles are in the "Type system" block at the end of `frontend/app/explorer.css`; the
timeline SVGs use them through `typeAt(Z)` in `svg-text.ts`. Use one of these seven, no new sizes or weights:

| Style | Font | Use |
|---|---|---|
| label | mono 700 11, tracked `.08em` | tags, badges, kickers, axis times |
| mark | mono 400 11 | small timeline marks only (overview ticks, times in bars) |
| text | mono 400 12 | every sentence and meta line; the context note in IBM Plex Mono (sturdier) |
| ui | Arial 700 13 | buttons, controls, venue names |
| title-s | Poster 15 | timeline bar titles |
| title-m | Poster 22 | card, step and tooltip titles |
| title-l | Poster 32 | section headings |

- Sizes are `calc(N * var(--zs))`; `--zs` scales 1–1.15px with the page, like the timeline's zoom `Z` (`MAX_ZOOM`,
  change both together). The base sizes are for phones; wide screens get at most 1.15×. Every size is
  rounded up to a whole screen pixel (CSS `--fs-*` with `round()`, charts `typeAt(Z)`): fractional sizes render soft.
- Secondary text is grey (`--grey`), never smaller or lighter. Colours: only in `lib/colors.ts`
  (palette, `CAT`, `CAT_DARK`); CSS reads them as `var(--ink)`, `var(--cat-opera)`, `var(--cat-dark-opera)`.
- Fixed sizes: logo, hero headline, view toggle and category buttons (Poster 18px, upper case, 15px
  on phones), day-card dates (Poster 24px), small day-card and "In focus" lines (mono 11px), context cards
  (`.x-ctx*`: kicker mono 11px, title Poster 17px, note Plex Mono 12px), hint,
  "Stand" and zoom-hint lines (mono 12px). `globals.css` holds the `@font-face` rules and v0 leftovers; set no fonts there.

## Tone of voice

Interface texts (`i18n.ts`, `legal.tsx`, alt texts, share texts) read as if a native-speaking copywriter at
a top German design agency wrote them: confident, warm, with charisma and a wink. Test: would a friend
with good taste say it like this, out loud?

- Spoken German, not office German: „nichts los", not „läuft nichts mehr"; „Probier's", „Verschieb"
  are fine. Verbs, not nouns. Flat and correct is not enough: a line may have attitude or a joke.
- Concrete: an instruction says where and how („Mit dem Lesezeichen landet sie in ‚Merkzettel'").
- One word per thing, one verb per action, everywhere.
- Address the reader as "du". English is its own idiomatic text with the same attitude, never a
  word-for-word translation.
- No marketing clichés („entdecke", „erlebe", „unvergesslich") and no boasting superlatives.
- German typography: „…" quotes, a spaced en dash ( – ), the ellipsis character "…".
- Narrators (`narrator` in `i18n.ts`): one sentence, place plus action, as „Sitzt vorn an der
  Bühne und flüstert, was man wissen sollte."

## Configuration and secrets

Compose sets `PGHOST`, `PGUSER`, `PGDATABASE`, `PGPASSWORD_FILE` (frontend also `PGPORT`). libpq
ignores `PGPASSWORD_FILE`: scraper, enricher and frontend read the file and pass the password on.
Telegram: `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` from `backend/deploy/.env` (as Umami's
values); empty or missing: no reports. All receive the `pg_password` Compose secret at `/run/secrets/pg_password`; PostgreSQL bind-mounts
the host file to that path and reads it through `POSTGRES_PASSWORD_FILE`. Do not put credentials in
the repository. PostgreSQL and frontend ports are bound to `127.0.0.1` on the host.

## Scraper

`backend/scraper/`: `core.py` (data model, images, saving, the `Source` base class), `sources/` (one
module per website, named after its key; `sources/__init__.py` lists them in run order), `main.py`
(the run loop), `snapshot.py` (test, not in the image). Before
you add or change a source, read [`docs/scrapers.md`](docs/scrapers.md): code model, rules, naming,
and the notes per source.

- Logging (scraper and enricher): `log.info(f"{self.ctx} …")`, every line `time LEVEL <source or
  production, fixed column> | message`, stdout only. INFO: a few lines per source; per-event detail
  is `log.debug` (`LOG_LEVEL=DEBUG`). Keep this format; no `print()`.
- Telegram reports, sent when they happen: after each source's save, what is new there
  (`Saved.message()`: new productions, new dates of known ones); after each failed source or enricher
  batch, the error type and text; after each new note, the note (German);
  after a scraper run or enricher batch, the summary (`Run`, `Batch`). `send_telegram()` (a copy in
  `core.py` and in `enricher/main.py`) sends one text at a time (a lock: the enricher's threads), splits
  long texts and waits 3 s per message (Telegram: about 20 per minute). After a database refill, every
  production is new. The log does not go to Telegram; the `httpx` logger is at WARNING, because its
  INFO lines hold the request URL, and the Telegram URL holds the bot token.

## Common operations

Run these commands from `backend/deploy/`. Start PostgreSQL: `docker compose up -d postgres`.

Run the scraper image, rebuilt from the current source (the loop never exits; stops with Ctrl+C):

```bash
docker compose run --rm --build scraper
```

Query the database (`docker compose exec postgres psql -U kultur -d kultur`), for example event
times in Berlin time:

```sql
SELECT p.title, e.starts_at AT TIME ZONE 'Europe/Berlin'
FROM events e JOIN productions p ON p.id = e.production_id
ORDER BY e.starts_at;
```

`docker compose down -v` deletes the PostgreSQL data volume and its data.

Enricher (`backend/enricher/main.py`): for productions with upcoming dates and `enriched_at` NULL,
one request through OpenRouter with its server tools (`TOOLS`: search via Parallel turbo, fetch via
Parallel's extract API; budget `MAX_SEARCHES`, `MAX_FETCHES`, also told to the model in `SYSTEM`; model
`ENRICH_MODEL`, default `deepseek/deepseek-v4.1-flash`). The request holds the venue page as text
(`venue_text()`, downloaded by the enricher: some venues block OpenRouter's fetch). The answer is
`<de>…</de><en>…</en>` (text outside is dropped) or `NICHTS`, and always `<score>0–100</score>`
(scale in `SCORE_RULES`; a missing score fails the answer). The prompt (`SYSTEM`) holds the Souffleur's voice and rules. Once: put an
OpenRouter key into `/etc/kulturprogramm/openrouter_api_key`. Try it: `docker compose run --rm
--build enricher python main.py --dry-run --limit 5`. Run: `docker compose up -d --build enricher`
(30 every 6 hours, sent at once; `ENRICH_PARALLEL`). Look up again: `UPDATE productions SET enriched_at = NULL WHERE …`.
Score only (`--rescore`): one pass over the productions with upcoming dates, `enriched_at` set and `score` NULL
(looked up before the score existed). It sends the facts and the earlier note, not the venue page (`RESCORE_SYSTEM`,
budget `RESCORE_SEARCHES`, `RESCORE_FETCHES`), writes only `score`, then stops. Both prompts hold the same scale
(`SCORE_RULES`). Run: `docker compose run --rm --build enricher python main.py --rescore`.
The scale is the owner's taste: the stronger of the people's rank and the work's rank sets the band (on stage the
work with its source; in film the film itself, so cult classics rank high), prizes (strong, middle, weak) move the
number in the band; formats made for children 0–24 everywhere; anchors per category with names from his calibration;
film and concert about 5 points below stage at the same rank. After a change: `UPDATE productions SET score = NULL`, then `--rescore`.

pgAdmin (database admin in the browser) listens only on the server, `127.0.0.1:5050`; never publish
it (it has had remote-code-execution bugs for logged-in users). Once: `sudo install -o 5050 -g 5050
-m 600 /dev/null /etc/kulturprogramm/pgadmin_password` (5050: the container user), write a password
into it, `docker compose -p deploy up -d pgadmin`. Use: `ssh -L 5050:127.0.0.1:5050 <user>@<server>`,
`http://localhost:5050`, login `admin@kulturprogramm.eu`; connection "kulturprogramm" asks for the
`kultur` password. Update: `docker compose -p deploy pull pgadmin`, then `up -d pgadmin` again.

## Deployment

The server's `~/aggregator` is a git clone (read-only deploy key). The systemd timer
`aggregator-deploy.timer` (files in `backend/deploy/systemd/`) runs `backend/deploy/update.sh` a
minute after each run: when `main` has new commits, it resets the clone to them and rebuilds the
frontend (project `deploy`); logs: `journalctl -u aggregator-deploy`. Scraper and enricher are not
redeployed (they loop forever): rebuild them by hand after changes.

## Working in this repository

These rules are for every task. Each chat starts without memory of earlier chats: this file and
`docs/` are the shared knowledge. Add what a later chat needs to know; remove what is out of date.

- A question is not a request to change code. Answer it, then ask before you change anything.
- Keep changes within the scope of the request.
- Prefer one simple, consistent model over source-specific patches when the
  sources support it.
- Hard limit: `AGENTS.md` must not exceed 350 lines. Condense or remove
  outdated content before adding more.
- Keep documentation direct: Simplified Technical English (ASD-STE100) and the Google developer
  documentation style. Explain each term that a reader can not know.
- Root files only for what tools load or GitHub shows (`README.md`, `AGENTS.md`, `CLAUDE.md`);
  other documentation goes into `docs/`, linked from here.
- HTML samples supplied as text may be Python `repr()` output (a leading quote,
  literal `\r\n`): decode them with `ast.literal_eval` before parsing.

### Git and pull requests

- Never commit to `main`. For each task: a new branch from a fresh `origin/main`, one pull request.
- Do not push to the branch of a merged pull request: GitHub does not show the new commits in it.
  Open a new branch and pull request.
- Do not base a branch on another unmerged branch unless asked: merging it also merges the other.
- Push with `git -c push.negotiate=true push -u origin <branch>`. Open the pull request with
  `gh api repos/Ayushi141/kulturprogramm/pulls -f title=… -f head=<branch> -f base=main -f body=…`.
- The description says what changed, why, and what to do after the merge (see below).

### Testing

- Frontend: `cd frontend && pnpm install && pnpm dev -p 3000` shows the demo programme (no
  `PGPASSWORD_FILE`, no database). Before each pull request: `npx tsc --noEmit -p .` in `frontend/`.
- Look at each visual change: take screenshots with Playwright (`playwright-core` with an installed
  Chrome) at desktop (1600×1000) and phone (390×844) width, and send them to the user. The demo
  notes are short: to test a long note, replace the note text in the page with a long text.
- Scraper refactor: record and check with the snapshot test ([`docs/scrapers.md`](docs/scrapers.md#snapshot-test)).
- Scraper or SQL: use a local PostgreSQL with the schema from `init.sql`. If the cluster encoding is
  not UTF-8, set `PGCLIENTENCODING=UTF8`, else psycopg returns `bytes`.
- CSS trap: the CSS reset sets `[hidden]` to `display: none !important`. To hide an element and keep
  its space, use your own attribute (as `data-off` in `event-card.tsx`) with `visibility: hidden`.
- CSS trap: in a flex row, each text piece between elements (`{a} · {b}`) is its own flex item and
  wraps by itself. Put the text into one `<span>`.
- CSS trap: `globals.css` sets `filter` on `button:hover`. A filter makes the element the containing block of its
  absolute children, so a button whose `::after` covers a card (`.x-ovopen`) needs `filter: none` on hover.
- `npx tsc` before the first `pnpm dev` fails with "Cannot find name 'RouteContext'": Next.js
  generates that type. Start `pnpm dev` once (or run `npx next typegen`), then run `tsc`.
- Screenshot scripts: the demo programme uses real times, so late in the day "today" can be empty.
  Select a later day (`.x-day` buttons) before you pick events. Overview entries: click `.x-ovopen` (the card) or
  `.x-ovbtn` (the lead's buttons).

### After a merge

- Frontend only: nothing to do. The deploy timer rebuilds it in a few minutes (see "Deployment").
- `Caddyfile`: `sudo cp backend/deploy/Caddyfile /etc/caddy/Caddyfile && sudo systemctl reload caddy`.
- Umami settings in `compose.yaml`: `docker compose -p deploy up -d umami`.
- Scraper or enricher: on the server, `cd ~/aggregator && git pull && docker compose -p deploy up -d
  --build --force-recreate scraper` (or `enricher`).
- `init.sql`: an existing database does not change (see "Database").
- One-time commands (as `shrink_stored()`): write them into the pull request description.

## Open implementation questions

- `Event` inherits from `ABC` without abstract methods: make it a dataclass? Remove cancelled events?
