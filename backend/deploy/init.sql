-- Event images, downloaded by the scraper in their original form. Served by the frontend
-- at /img/<key>, so visitors never load images from the venues' servers.
CREATE TABLE images (
    key          text PRIMARY KEY,  -- sha256 of the image bytes (first 32 hex digits)
    source_url   text        NOT NULL,
    content_type text        NOT NULL,
    data         bytea       NOT NULL,
    fetched_at   timestamptz NOT NULL DEFAULT now()
);

-- What people go to see, whatever the date: a staging, a film's run at a
-- cinema, a concert programme. One row per title per source (the scraper's
-- Source.name). Two writers share this table, and each one updates only its
-- own columns: never replace whole rows.
CREATE TABLE productions (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- written by the scraper. source: the key of the website it came from (Source.name).
    source      text NOT NULL,
    title       text NOT NULL,
    -- the values of the scraper's Category enum
    category    text NOT NULL CHECK (category IN ('film', 'theater', 'oper', 'konzert', 'tanz')),
    image_key   text REFERENCES images (key),
    -- set once, when the scraper first saves the production (its upsert
    -- never writes it); the id gives the same order
    imported_at timestamptz NOT NULL DEFAULT now(),
    -- written by the enricher: the context note in the card's drawer.
    -- enriched_at NULL: not looked up yet. Set with NULL notes: nothing found.
    note_de     text,
    note_en     text,
    -- written by the enricher with the note: how high the production stands
    -- artistically, 0 to 100 (SCORE_RULES in backend/enricher/main.py), to rank
    -- productions against each other. Set also when nothing was found; NULL:
    -- not looked up yet, or looked up before the score existed.
    score       smallint CHECK (score BETWEEN 0 AND 100),
    enriched_at timestamptz,
    UNIQUE (source, title)
);

-- One dated performance or screening of a production: who hosts it (organizer,
-- written out in full, "Tanztheater Wuppertal Pina Bausch") and where it takes
-- place, a stage or building (venue) in a city. A production can play at
-- several venues and organizers (a film in three of the Filmkunstkinos, a
-- staging in Krefeld and in Mönchengladbach), so these belong to the date.
CREATE TABLE events (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    production_id bigint      NOT NULL REFERENCES productions (id),
    organizer     text        NOT NULL,
    venue         text        NOT NULL,
    city          text        NOT NULL,
    starts_at     timestamptz NOT NULL,
    ends_at       timestamptz,
    url           text,
    updated_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (production_id, venue, city, starts_at)
);

-- The frontend reads a window of start times. Rows are never deleted, and
-- sources list whole seasons, so the table keeps growing.
CREATE INDEX events_starts_at ON events (starts_at);
-- all dates of one production (the enricher's "has upcoming dates")
CREATE INDEX events_production_id ON events (production_id);

-- Productions shown in the "In focus" card. The card shows the next
-- performance of one of them; `until` (inclusive) ends the feature, NULL
-- keeps it until the row is deleted. The scraper never touches this table.
CREATE TABLE featured (
    production_id bigint PRIMARY KEY REFERENCES productions (id) ON DELETE CASCADE,
    until         date,
    added_at      timestamptz NOT NULL DEFAULT now()
);

-- Messages from the contact form (/impressum, /en/imprint). Read them in pgAdmin; delete a
-- message when it is answered (the privacy page promises this, at the latest after six months).
CREATE TABLE messages (
    id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sent_at timestamptz NOT NULL DEFAULT now(),
    name    text,
    email   text,
    message text NOT NULL
);
