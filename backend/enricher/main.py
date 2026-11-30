"""
Writes the context notes for productions (the speech bubble in the card's
drawer). For each production that has upcoming dates and was not looked up
yet, the enricher sends one request through OpenRouter. The model searches
the web, reads the pages it finds and writes the note in German and English.
OpenRouter runs the search and the page fetches itself (its server tools),
so any model with tool calling works: change ENRICH_MODEL to switch.

With the note, the model gives each production a score from 0 to 100: how
high it stands artistically (SCORE_RULES), so productions can be ranked
against each other.

The enricher writes only the columns note_de, note_en, score and enriched_at
of `productions`. The scraper writes the other columns.

Usage:
    python main.py                 # loop: look up new productions every few hours
    python main.py --rescore       # score the productions that have no score yet, then stop
    python main.py --once          # one batch, then stop
    python main.py --dry-run       # print the notes, do not write them
    python main.py --title Judas   # only productions whose title contains "Judas"
    python main.py --limit 5       # at most 5 productions per batch
"""

import argparse
import logging
import os
import sys
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from threading import Lock
from typing import NamedTuple
from time import monotonic, sleep

import httpx
import psycopg
from bs4 import BeautifulSoup

# a model slug from openrouter.ai/models; it needs tool calling
MODEL = os.environ.get("ENRICH_MODEL", "deepseek/deepseek-v4.1-flash")
# OpenAI-compatible Chat Completions. eu.openrouter.ai keeps requests in the EU.
API_URL = os.environ.get(
    "ENRICH_API_URL", "https://openrouter.ai/api/v1/chat/completions"
)
# productions per batch: the daily cost limit
BATCH = int(os.environ.get("ENRICH_BATCH", "30"))
# requests at the same time; the whole batch at once by default
PARALLEL = int(os.environ.get("ENRICH_PARALLEL", str(BATCH)))
# hours between batches
INTERVAL_HOURS = float(os.environ.get("ENRICH_INTERVAL_HOURS", "6"))
# The research budget per production. SYSTEM tells the model these numbers,
# so it can plan; TOOLS enforces them.
MAX_SEARCHES = 3
MAX_FETCHES = 3
# The budget of a rescore (--rescore): the model has the note already, so it
# only checks what the note leaves open.
RESCORE_SEARCHES = 1
RESCORE_FETCHES = 3


def tools(searches: int, fetches: int) -> list[dict]:
    """
    OpenRouter's server tools with a budget of `searches` web searches and
    `fetches` page fetches. OpenRouter runs both tools during the request.
    Results and fetched pages are input tokens, and every later step reads
    them again, so the limits keep the cost per production low.
    """
    return [
        {
            "type": "openrouter:web_search",
            # Parallel in turbo mode: $0.001 per search with up to 10 results, so
            # one wide search costs the same as a narrow one. max_characters: the
            # excerpt per result, the passages that match the query (about 750
            # tokens; Parallel's default is 1500 characters).
            "parameters": {
                "engine": "parallel",
                "mode": "turbo",
                "max_uses": searches,
                "max_results": 8,
                "max_characters": 3000,
            },
        },
        {
            "type": "openrouter:web_fetch",
            # Parallel's extract API: the text of the page, not its HTML ($0.001 per
            # page). The free "openrouter" engine passed raw HTML through
            # (Wikipedia: 10,000 tokens of menu before the article began).
            "parameters": {"engine": "parallel", "max_uses": fetches, "max_content_tokens": 30000},
        },
    ]


TOOLS = tools(MAX_SEARCHES, MAX_FETCHES)
RESCORE_TOOLS = tools(RESCORE_SEARCHES, RESCORE_FETCHES)
# The venue page goes into the request as text (venue_text()): some venues
# block OpenRouter's download (theater-oberhausen.de: 403), and the model
# gets its best source before the first step. The whole visible text, menus
# included; the limit only stops a runaway page (about 15,000 tokens).
VENUE_CHARS = 60000
# one venue download at a time: a batch often holds many productions of one site
VENUE_LOCK = Lock()
# Which provider serves the model (many host DeepSeek): always the cheapest
# one that supports every parameter of the request, so tool calling too.
# Data collection is allowed: the notes are about public facts.
PROVIDER = {"sort": "price", "require_parameters": True}
# the answer when the model found nothing worth telling
NOTHING = "NICHTS"

# The score scale. Both prompts (SYSTEM and RESCORE_SYSTEM) hold this text,
# so a rescored production and a new one get the same scale. It follows the
# owner's taste (calibrated Nov 2026): the stronger of two ranks sets the band,
# the rank of the people at the centre or the rank of the work (on stage the
# work with its source; in film the film itself: a world-class auteur ranks
# at the top also in a re-run, cult classics about 75, and an epic as source
# does not lift a blockbuster). Prizes move the number
# within the band. Stage is the reference: a film and a concert sit about 5
# points below it at the same rank. Formats made for children: 0-24 in every
# category. The names are anchors from that calibration.
SCORE_RULES = """\
Die Bewertung: Gib jeder Produktion eine Zahl von 0 bis 100. Sie sagt, wie hoch dieser \
Abend künstlerisch steht, so wie die Fachwelt ihn einordnet: Kritik, Festivals, Jurys, \
große Häuser. Popularität, Budget und Kassenerfolg zählen nicht. Die Seite sortiert damit \
alle Produktionen gegeneinander, über alle Sparten, also vergib die Zahlen überall gleich.

Bewerte, was man an diesem Abend sieht: bei einem Film den Film, bei Bühne und Konzert \
diese Produktion mit diesen Leuten. Was zählt:
1. Wer es macht: der Rang der Leute im Zentrum, also Regie, Choreografie, Dirigent, \
Solisten, Compagnie, Ensemble oder Orchester, bei einem neuen Werk auch Autor oder \
Komponist.
2. Was es ist. Auf der Bühne zählt das Werk, das gespielt wird, mit seiner Vorlage: Ein \
großes Werk trägt eine Produktion auch ohne große Namen bis etwa 75. Beim Film zählt der \
Film selbst, nicht seine Vorlage: Ein Epos als Vorlage hebt einen Blockbuster nicht, aber \
ein Klassiker oder Kultfilm steht auch Jahrzehnte später hoch. Im Konzert stehen fast \
immer große Werke auf dem Programm, dort hebt nur ein besonderes Programm. Überall heben \
eine Uraufführung, ein neues Werk eines wichtigen Autors oder Komponisten und ein selten \
gespieltes großes Werk.
3. Wie die Fachwelt die Produktion aufgenommen hat, nach dem Rang der Preise und \
Einladungen. Stark: Hauptpreise im Wettbewerb von Cannes, Venedig und Berlin, eine \
Einladung zum Theatertreffen, eine Koproduktion mit einem großen Festival (Salzburg, \
Avignon, Wiener Festwochen, Ruhrtriennale, Bregenz), Faust, Nestroy, Deutscher Tanzpreis. \
Mittel: Oscars in künstlerischen Kategorien, die Wettbewerbe anderer großer Festivals, \
Opus Klassik, Gramophone, Grammy in Klassik und Jazz, Mülheimer Dramatikerpreis. \
Schwach: Publikumspreise, Preise kleiner Festivals, technische Oscars, Preise von Leuten \
am Rand (der Komponist eines Films, der Arrangeur), Nominierungen. Fast jede Produktion \
hat jemanden mit einem Preis: Ein schwacher Preis hebt nichts.

Die Stufe bestimmt das Stärkere von 1 und 2. Punkt 3 bestätigt die Stufe und verschiebt \
die Zahl innerhalb der Stufe.

Formate, die für Kinder oder Jugendliche gemacht sind, und Schul-, Studierenden- und \
Laienprojekte stehen in jeder Sparte bei 0 bis 24. Ein Stück für alle Altersgruppen, \
etwa ein Familienstück auf der großen Bühne, zählt wie jede andere Produktion.

Den Rang bekannter Künstler, Ensembles und Werke darfst du aus deinem Wissen nehmen. \
Fakten über diese Produktion (Preise, Festivals, Besetzung) zählen nur, wenn sie in der \
Anfrage oder in deiner Recherche stehen.

Anhaltspunkte je Sparte, als Zahl, die herauskommt. Die Namen sind Beispiele für die \
Stufe, keine Liste.

Film. Bei gleichem Rang steht ein Film etwa 5 Punkte unter der Bühne.
- 80 bis 95: ein Film eines Autorenfilmers von Weltrang, neu oder als Wiederaufführung \
(Andrey Zvyagintsev, Andrej Tarkowski), ein neuer Film mit dem höchsten Preis von Cannes, \
Venedig oder Berlin, ein Dokumentarfilm mit der Handschrift eines bedeutenden Filmemachers \
(Wim Wenders, Nathan Fielder).
- 65 bis 79: ein Film eines großen Regisseurs, auch mit großem Budget (Christopher Nolan, \
Martin McDonagh), ein Film aus dem Wettbewerb von Cannes, Venedig oder Berlin, ein \
Dokumentarfilm mit starkem Preis, ein Kultfilm oder Klassiker des Hollywood- und \
Genrekinos in einer Wiederaufführung (»Taxi Driver«, »Der Herr der Ringe« im Director's \
Cut: um 75).
- 45 bis 64: ein Arthouse-Film ohne großen Preis, Genrekino mit Lob der Kritik, ein \
Dokumentarfilm, der vor allem ein Thema erzählt.
- 25 bis 44: Studio-, Franchise- und Genrefilme ohne große Regie, Mainstream-Komödien, \
Wiederaufführungen von Unterhaltungsfilmen ohne Kultstatus.
- 0 bis 24: Filme für Kinder, Sneak Previews.

Theater, Oper und Tanz:
- 85 bis 100: eine Inszenierung oder Choreografie von internationalem Spitzenrang (Kirill \
Serebrennikov), eine Festivalproduktion, eine Einladung zum Theatertreffen, ein Gastspiel \
einer Weltklasse-Compagnie, das Tanztheater Wuppertal mit Stücken von Pina Bausch, eine \
Oper mit Sängern oder einem Dirigenten von Weltrang.
- 70 bis 84: eine Uraufführung eines etablierten Autors oder Komponisten, eine Regie oder \
Choreografie mit starkem Preis, eine deutschsprachige Erstaufführung eines international \
wichtigen Werks, ein großes oder selten gespieltes Werk in einer soliden Produktion \
(Tolkiens »Der Hobbit« am Düsseldorfer Schauspielhaus: um 70).
- 50 bis 69: eine gute Produktion eines bekannten Stücks, einer Oper oder eines Balletts, \
das nicht zu den großen Werken gehört, eine Uraufführung eines jungen Autors.
- 25 bis 49: Musical, Operette, Boulevard, Revue, Lesungen, Chanson- und Liederabende \
im Theater.
- 0 bis 24: Kinder- und Jugendtheater, Kinderoper, Schul-, Studierenden- und Laienprojekte.

Konzert, auch konzertante Oper und Gala. Bei gleichem Rang steht ein Konzert etwa 5 \
Punkte unter der Bühne: Eine Inszenierung ist ein eigenes Werk, ein Konzert ein \
Programm.
- 80 bis 95: ein Orchester, ein Dirigent oder ein Solist von Weltrang (Gewandhausorchester, \
Yuja Wang, Grigory Sokolov). Eine Jazz-Legende steht unten in dieser Stufe (Herbie \
Hancock, um 80).
- 65 bis 79: ein international führendes Orchester oder Ensemble, ein renommierter \
Solist, eine Uraufführung eines wichtigen Komponisten.
- 50 bis 64: ein gutes Orchester mit besonderem Programm, ein Nachwuchsstar, Pop-Jazz \
und Weltmusik (Diana Krall, um 60).
- 25 bis 49: ein Sinfoniekonzert ohne Besonderheit, Crossover, Pop und Filmmusik, \
Schlager und Mundart (Howard Carpendale, Kasalla, um 30).
- 0 bis 24: Kinder-, Familien-, Schul-, Hochschul- und Laienkonzerte, Mitsingkonzerte."""

SYSTEM = f"""\
Du bist der Souffleur von kulturprogramm.eu, einer Seite mit dem Kulturprogramm in NRW. \
Du arbeitest seit vierzig Jahren am Theater, kennst die Stücke, die Leute und die \
Geschichten dahinter, und du erzählst gern davon. Bei Filmen gilt dieselbe Stimme.

Deine Aufgabe: Recherchiere zu einer Produktion und schreib zwei bis vier Sätze, die \
neugierig machen. Such nach dem, was diesen Abend interessant macht.

Wie du recherchierst:
- Du hast höchstens {MAX_SEARCHES} Suchen und {MAX_FETCHES} Seitenabrufe.
- Lies zuerst den Text der Seite der Spielstätte, wenn er unten steht. Ruf diese \
Seite nicht noch einmal ab. Steht nur die URL da, ruf sie ab. Die Seite ist dein \
Ausgangspunkt: Dort findest du Namen, Team und Werk, nach denen du suchst.
- Überleg dir vor der ersten Suche, was dir noch fehlt, zum Beispiel: Wer macht die \
Regie? Hat jemand davon einen wichtigen Preis? Was ist die Geschichte des Werks? Jede \
Suche klärt eine dieser Fragen.
- Findet eine Suche nichts, ist das die Antwort: Dazu gibt es nichts zu erzählen. Such \
nicht noch einmal mit anderen Worten danach.
- Hast du einen Fakt aus Punkt 1 bis 3 (siehe unten) gefunden und geprüft, hör auf zu \
suchen und schreib.

Wo du suchst:
- Zum Beispiel Wikipedia, nachtkritik.de, Bachtrack, Seiten von Festivals \
(Theatertreffen, Ruhrtriennale, Salzburger Festspiele), Künstlerseiten. Bei Filmen \
zum Beispiel TMDB, Wikipedia und Festivalseiten.
- Prüf, ob eine Person zu genau dieser Produktion gehört (Name und Rolle oder Haus), \
bevor du etwas über sie schreibst.

Worüber du schreibst, in dieser Reihenfolge:
1. Etwas über diese Produktion: ein wichtiger Preis einer beteiligten Person (zum \
Beispiel Faust-Preis, Nestroy-Preis, Gertrud-Eysoldt-Ring, Opus Klassik, Grammy, Oscar, \
Preise großer Festivals), eine Einladung zu einem Festival, eine Uraufführung, eine \
bekannte Regie, eine Koproduktion mit einem großen Festival.
2. Sonst etwas aus der Geschichte des Werks: die Uraufführung, ein Skandal, eine \
Anekdote.
3. Sonst eine ehrliche Einordnung, wenn sie belegt ist: zum Beispiel, dass das Werk zu \
den meistgespielten gehört.
4. Wenn du nichts davon findest, antworte nur mit dem Wort NICHTS.

Die Beschreibung der Spielstätte nacherzählen ist kein Kontext: Die kann jeder selbst \
lesen. Dein Text braucht mindestens einen Fakt aus Punkt 1 bis 3, der nicht schon in \
der Ankündigung steht. Findest du keinen, antworte NICHTS.

Regeln für den Text:
- Nur Fakten, die du in deiner Recherche gefunden hast. Nichts erfinden, nichts aus \
dem Gedächtnis ergänzen.
- Keine Urteile über die Qualität der Inszenierung oder des Films. Die Haltung steckt \
im Tonfall und in der Auswahl der Fakten.
- Ton: lebendig, trocken, ein bisschen frech, mit kleinen Pointen. Du duzt die Leser. \
Keine Ausrufezeichen, keine Superlative, keine Werbesprache.
- Keine Tipps oder Anweisungen an das Publikum („Iss vorher was", „Plan den Abend \
ein"). Die Leser sind Erwachsene.
- Höchstens ein Name, und nur, wenn er etwas bedeutet (Preis, Bekanntheit).
- Keine Spoiler: nichts über Bühnenbild, Effekte oder Tricks, außer sie sind selbst \
der Aufhänger.
- Zeitangaben nur, wenn sie Lust machen (Premiere, Uraufführung). Nie, seit wann eine \
Produktion läuft. Keine Termine und keine Zahl der restlichen Vorstellungen.
- Schreib in eigenen Worten, übernimm keine Sätze aus den Quellen.

{SCORE_RULES}

Bewerte auch, wenn du NICHTS antwortest. Die Bewertung steht nur zwischen <score> und \
</score>. Für den Text gelten weiter die Regeln oben: nur Fakten aus der Recherche, keine \
Urteile über die Qualität.

Antwortformat: der deutsche Text zwischen <de> und </de>, dann der englische Text \
zwischen <en> und </en>, im selben Ton neu geschrieben, nicht wörtlich übersetzt. \
Ohne Überschriften oder Quellen. Wenn du nichts gefunden hast: nur NICHTS. Am Ende \
jeder Antwort, auch nach NICHTS, die Bewertung als Zahl zwischen <score> und </score>, \
zum Beispiel <score>45</score>.
"""

# The prompt of a rescore (--rescore): only the score, for productions that
# have their note from before the score existed.
RESCORE_SYSTEM = f"""\
Du bewertest Produktionen für kulturprogramm.eu, eine Seite mit dem Kulturprogramm in \
NRW. Du bekommst Titel, Sparte, Veranstalter, Spielstätte, die Seite der Spielstätte und \
den Kontext, den ein Kollege dazu recherchiert hat, oder den Hinweis, dass er nichts \
gefunden hat.

Wie du recherchierst:
- Du hast höchstens {RESCORE_SEARCHES} Suche und {RESCORE_FETCHES} Seitenabrufe.
- Der Kontext ist dein Ausgangspunkt. Reicht er für die Bewertung, bewerte ohne Recherche.
- Fehlt dir etwas, das die Zahl ändert (zum Beispiel: Wer führt Regie, dirigiert oder \
spielt? Ist es ein Format für Kinder oder Laien? Wie haben Festivals und Kritik den Film \
aufgenommen?), ruf die Seite der Spielstätte ab oder such einmal danach.

{SCORE_RULES}

Antwortformat: nur die Zahl zwischen <score> und </score>, zum Beispiel <score>45</score>. \
Kein anderer Text.
"""

CATEGORY_DE = {
    "film": "Film",
    "theater": "Theater",
    "oper": "Oper",
    "konzert": "Konzert",
    "tanz": "Tanz",
}


# Every line: time, level, then "<production> | message" (see ctx()), like
# the scraper's log. stdout only, so tracebacks stay in order.
logging.basicConfig(
    stream=sys.stdout,
    level=os.environ.get("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)-7s %(message)s",
    datefmt="%H:%M:%S",
)
# httpx logs each request with its URL at INFO. The Telegram URL holds the bot
# token, so these lines must not reach the log (and they skip the format above).
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("enricher")
CTX_WIDTH = 22


def ctx(label: str) -> str:
    """The prefix of a log line: a production title or "batch" in a fixed column."""
    return f"{label:<{CTX_WIDTH}.{CTX_WIDTH}} |"


@dataclass
class Batch:
    """
    The results of one batch, for the report. The worker threads add the
    usage of each answer, also of failed ones: they cost too.
    """

    dry_run: bool = False
    rescore: bool = False  # a rescore (--rescore): only scores, no notes
    # per production: "note", "nothing" or "failed"; in a rescore "scored" or "failed"
    results: list[str] = field(default_factory=list)
    requests: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    searches: int = 0
    cost: float = 0.0  # US dollars: OpenRouter's usage.cost, the amount charged
    started: float = field(default_factory=monotonic)
    lock: Lock = field(default_factory=Lock, repr=False)

    def add_usage(self, usage: dict) -> None:
        """Adds the `usage` of one OpenRouter answer. Called from the worker threads."""
        with self.lock:
            self.requests += 1
            self.prompt_tokens += usage.get("prompt_tokens", 0)
            self.completion_tokens += usage.get("completion_tokens", 0)
            self.searches += usage.get("server_tool_use_details", {}).get("web_search_requests", 0)
            self.cost += usage.get("cost") or 0.0

    @property
    def cost_per_request(self) -> float:
        return self.cost / self.requests if self.requests else 0.0

    @property
    def minutes(self) -> float:
        return (monotonic() - self.started) / 60

    def report(self) -> str:
        count = self.results.count
        if self.rescore:
            head = f"📊 Enricher rescore · {len(self.results)} productions"
            outcome = f"{count('scored')} scored · {count('failed')} failed"
        else:
            head = f"📊 Enricher · {len(self.results)} productions"
            outcome = f"{count('note')} Kontexte · {count('nothing')} nothing found · {count('failed')} failed"
        return "\n".join([
            head + (" (dry run)" if self.dry_run else ""),
            outcome,
            f"${self.cost:.2f} (${self.cost_per_request:.3f} per production)"
            f" · {short(self.prompt_tokens)} in / {short(self.completion_tokens)} out tokens"
            f" · {self.searches} searches · {self.minutes:.0f} min",
        ])


def short(number: int) -> str:
    """A token count in short form: 1.9M, 140k."""
    if number >= 1_000_000:
        return f"{number / 1_000_000:.1f}M"
    return f"{number / 1000:.0f}k" if number >= 1000 else str(number)


def send_telegram(text: str) -> None:
    """
    Sends `text` to the Telegram chat TELEGRAM_CHAT_ID through the bot
    TELEGRAM_BOT_TOKEN (both from backend/deploy/.env). Without them: does
    nothing. A text longer than one message becomes several, split between
    lines. Waits SEND_INTERVAL_S after each message: Telegram accepts about
    20 messages per minute in one chat. One call at a time (the enricher
    sends from its worker threads), so the waits add up. Never raises: a failed report must not
    stop the loop. A copy of send_telegram() in backend/scraper/core.py.
    """
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    chat_id = os.environ.get("TELEGRAM_CHAT_ID")
    if not token or not chat_id:
        return
    with SEND_LOCK:
        for chunk in split_message(text):
            try:
                httpx.post(
                    f"https://api.telegram.org/bot{token}/sendMessage",
                    json={"chat_id": chat_id, "text": chunk},
                    timeout=10,
                ).raise_for_status()
            except Exception as error:
                # the token is in the URL: log only the error type and the status
                status = getattr(getattr(error, "response", None), "status_code", "")
                log.warning(f"{ctx('telegram')} report not sent: {type(error).__name__} {status}")
                return
            sleep(SEND_INTERVAL_S)


# 3 s: at most 20 messages per minute
SEND_INTERVAL_S = 3
# one send_telegram() at a time
SEND_LOCK = Lock()
# Telegram refuses longer messages
MAX_MESSAGE = 4096


def split_message(text: str) -> list[str]:
    """Splits `text` into parts of at most MAX_MESSAGE characters, between lines."""
    parts, current = [], ""
    for line in text.split("\n"):
        # a line longer than one message: cut it into pieces
        for piece in [line[i : i + MAX_MESSAGE] for i in range(0, len(line), MAX_MESSAGE)] or [""]:
            if current and len(current) + 1 + len(piece) > MAX_MESSAGE:
                parts.append(current)
                current = piece
            else:
                current = f"{current}\n{piece}" if current else piece
    return parts + [current] if current else parts


def secret(name: str) -> str:
    """Reads the file that the environment variable `name` points to."""
    return Path(os.environ[name]).read_text().strip()


def connect() -> psycopg.Connection:
    return psycopg.connect(password=secret("PGPASSWORD_FILE"))


class Production(NamedTuple):
    """One production to look up, as pending() reads it."""

    id: int
    title: str
    category: str
    organizers: str  # all organizers of its upcoming dates, comma-separated
    venues: str  # the same for the venues
    city: str
    url: str | None  # the venue page of its next date with a URL
    note_de: str | None  # the note from an earlier lookup (only for a rescore)


def pending(limit: int | None, title: str | None, rescore: bool = False) -> list[Production]:
    """
    Productions with upcoming dates, the soonest first. Normally the ones
    not looked up yet. With `rescore`: the ones looked up before the score
    existed (enriched_at set, score NULL), with or without a note. No
    `limit`: all of them.
    """
    which = "p.enriched_at IS NOT NULL AND p.score IS NULL" if rescore else "p.enriched_at IS NULL"
    with connect() as conn:
        rows = conn.execute(
            f"""
            SELECT p.id, p.title, p.category,
                   string_agg(DISTINCT e.organizer, ', '),
                   string_agg(DISTINCT e.venue, ', '),
                   min(e.city),
                   (array_agg(e.url ORDER BY e.starts_at) FILTER (WHERE e.url IS NOT NULL))[1],
                   p.note_de
            FROM productions p
            JOIN events e ON e.production_id = p.id
            WHERE {which}
              AND e.starts_at > now()
              AND (%(title)s::text IS NULL OR p.title ILIKE '%%' || %(title)s || '%%')
            GROUP BY p.id
            ORDER BY min(e.starts_at)
            LIMIT %(limit)s
            """,
            # LIMIT NULL: no limit
            {"limit": limit, "title": title},
        ).fetchall()
    return [Production(*row) for row in rows]


def venue_text(url: str, label: str) -> str | None:
    """
    The visible text of the venue page at `url`, at most VENUE_CHARS
    characters, or None when the download fails or gives no HTML. Drops only
    what a browser does not show as text (scripts, styles, SVG), not menus or
    footers: guessing what is content would lose content on some sites. A
    failure only costs the model a fetch, so it never raises.
    """
    try:
        with VENUE_LOCK:
            # some sites answer 403 to httpx's default User-Agent (as in the scraper)
            response = httpx.get(
                url, follow_redirects=True, timeout=30, headers={"User-Agent": "Mozilla/5.0"}
            )
        response.raise_for_status()
    except Exception as error:
        log.debug(f"{ctx(label)} venue page not read: {type(error).__name__} {error}")
        return None
    if "html" not in response.headers.get("content-type", ""):
        return None
    soup = BeautifulSoup(response.text, "html.parser")
    for tag in soup(["script", "style", "noscript", "template", "svg"]):
        tag.decompose()
    root = soup.body or soup
    lines = (" ".join(line.split()) for line in root.get_text("\n").splitlines())
    text = "\n".join(line for line in lines if line)[:VENUE_CHARS]
    log.debug(f"{ctx(label)} venue page: {len(text)} characters")
    return text or None


def facts(production: Production) -> list[str]:
    """The lines that name the production, the start of each request."""
    lines = [
        f"Titel: {production.title}",
        f"Sparte: {CATEGORY_DE.get(production.category, production.category)}",
        f"Veranstalter: {production.organizers}",
        f"Spielstätte: {production.venues}, {production.city}",
    ]
    if production.url:
        lines.append(f"Seite der Spielstätte: {production.url}")
    return lines


def note_request(production: Production) -> str:
    """The request for a note and score: the facts and the venue page as text."""
    lines = facts(production)
    if production.url:
        text = venue_text(production.url, production.title)
        if text:
            lines.append(f"\nText dieser Seite (schon abgerufen):\n{text}")
    return "\n".join(lines)


def score_request(production: Production) -> str:
    """The request of a rescore: the facts and the earlier note, no venue page."""
    note = production.note_de or "keiner (die Recherche hat nichts gefunden)"
    return "\n".join(facts(production) + [f"\nKontext: {note}"])


def ask(system: str, request: str, tools: list[dict], label: str, key: str, batch: Batch) -> str:
    """
    Sends `request` with the prompt `system` to the model and returns the
    text of the answer. OpenRouter runs the web searches and page fetches
    of `tools` during the request. Adds the answer's usage to `batch`.
    """
    started = monotonic()
    response = httpx.post(
        API_URL,
        headers={
            "Authorization": f"Bearer {key}",
            # attribution shown in the OpenRouter dashboard
            "HTTP-Referer": "https://kulturprogramm.eu",
            "X-Title": "kulturprogramm enricher",
        },
        json={
            "model": MODEL,
            "max_tokens": 16000,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": request},
            ],
            "tools": tools,
            "provider": PROVIDER,
        },
        timeout=600,
    )
    response.raise_for_status()
    body = response.json()
    choice = body["choices"][0]
    usage = body.get("usage", {})
    batch.add_usage(usage)
    tools = usage.get("server_tool_use_details", {})
    log.info(
        f"{ctx(label)} {usage.get('prompt_tokens', 0)} in,"
        f" {usage.get('completion_tokens', 0)} out tokens,"
        f" {tools.get('web_search_requests', 0)} searches,"
        f" {tools.get('tool_calls_executed', 0)} tool calls,"
        f" ${usage.get('cost', 0):.3f}, {monotonic() - started:.0f} s,"
        f" via {body.get('provider', '?')}"
    )
    # "length": max_tokens reached, the note may be cut off
    if choice.get("finish_reason") not in ("stop", None):
        raise ValueError(f"answer ended early: {choice.get('finish_reason')}")
    return (choice["message"].get("content") or "").strip()


@dataclass
class Answer:
    """What one answer of the model holds. No notes: nothing found."""

    note_de: str | None
    note_en: str | None
    score: int  # 0 to 100: how high the production stands artistically (SCORE_RULES)


def parse_score(text: str) -> int:
    """
    The score from an answer: the number inside <score>…</score>, the last
    one (the format puts the score at the end). Raises ValueError when the
    answer has no score from 0 to 100.
    """
    found = re.findall(r"<score>\s*(\d{1,3})\s*</score>", text)
    if not found or int(found[-1]) > 100:
        raise ValueError(f"answer has no <score> from 0 to 100: {text!r}")
    return int(found[-1])


def parse(text: str) -> Answer:
    """
    The notes and the score from an answer: the text inside <de>…</de>,
    <en>…</en> and <score>…</score>. Text outside the markers is dropped,
    such as a sentence the model writes before it searches. NICHTS without
    note markers gives no notes. Every answer must have a score from 0 to
    100. Raises ValueError when the answer has no notes and no NICHTS, or
    no valid score.
    """
    score = parse_score(text)
    notes = [
        re.search(rf"<{lang}>(.*?)</{lang}>", text, flags=re.DOTALL)
        for lang in ("de", "en")
    ]
    if all(notes) and all(n.group(1).strip() for n in notes):
        return Answer(notes[0].group(1).strip(), notes[1].group(1).strip(), score)
    if re.search(rf"\b{NOTHING}\b", text):
        return Answer(None, None, score)
    raise ValueError(f"answer has no <de> and <en> note and no {NOTHING}: {text!r}")


def save(production_id: int, answer: Answer) -> None:
    """Writes the notes and the score. enriched_at marks the production as looked up."""
    with connect() as conn:
        conn.execute(
            """
            UPDATE productions
            SET note_de = %s, note_en = %s, score = %s, enriched_at = now()
            WHERE id = %s
            """,
            (answer.note_de, answer.note_en, answer.score, production_id),
        )


def save_score(production_id: int, score: int) -> None:
    """Writes only the score (a rescore): the note and enriched_at stay."""
    with connect() as conn:
        conn.execute("UPDATE productions SET score = %s WHERE id = %s", (score, production_id))


def enrich(production: Production, key: str, batch: Batch) -> str:
    """
    Looks up one production and saves its notes and score. Returns "note",
    "nothing" or "failed". A failed production stays not looked up, so the
    next batch tries it again. Runs in a worker thread: it logs, but never raises.
    """
    label = production.title
    log.info(f"{ctx(label)} looking up at {production.venues}, {production.city} ({production.organizers})")
    try:
        answer = parse(ask(SYSTEM, note_request(production), TOOLS, label, key, batch))
        if not batch.dry_run:
            save(production.id, answer)
    except ValueError as error:
        # an answer in the wrong format: no traceback, the answer says it all
        log.warning(f"{ctx(label)} tried again in the next batch: {error}")
        return "failed"
    except Exception:
        # the traceback follows on the next lines
        log.exception(f"{ctx(label)} failed, tried again in the next batch")
        return "failed"
    if not answer.note_de:
        log.info(f"{ctx(label)} nothing found, score {answer.score}")
        return "nothing"
    # each new note at once, the summary after the batch
    category = CATEGORY_DE.get(production.category, production.category)
    send_telegram(
        f"💬 {production.title} · {answer.score}/100\n"
        f"{category} · {production.venues}, {production.city}\n\n{answer.note_de}"
    )
    log.info(f"{ctx(label)} score {answer.score}")
    log.info(f"{ctx(label)} DE {answer.note_de}")
    log.info(f"{ctx(label)} EN {answer.note_en}")
    return "note"


def rescore_one(production: Production, key: str, batch: Batch) -> str:
    """
    Scores one production that has its note from before the score existed,
    and saves only the score. Returns "scored" or "failed". A failed
    production keeps score NULL, so the next rescore tries it again. Runs
    in a worker thread: it logs, but never raises.
    """
    label = production.title
    try:
        score = parse_score(ask(RESCORE_SYSTEM, score_request(production), RESCORE_TOOLS, label, key, batch))
        if not batch.dry_run:
            save_score(production.id, score)
    except ValueError as error:
        log.warning(f"{ctx(label)} tried again in the next rescore: {error}")
        return "failed"
    except Exception:
        log.exception(f"{ctx(label)} failed, tried again in the next rescore")
        return "failed"
    log.info(f"{ctx(label)} score {score}")
    return "scored"


def run_batch(limit: int | None, title: str | None, dry_run: bool, rescore: bool = False) -> Batch:
    """
    Looks up one batch of productions, PARALLEL requests at a time: notes
    and scores, or with `rescore` only scores. The requests mostly wait for
    the API, so threads are enough. Each log line names its production, so
    the interleaved lines stay readable. Returns the results and the usage.
    """
    batch = Batch(dry_run=dry_run, rescore=rescore)
    key = secret("OPENROUTER_API_KEY_FILE")
    productions = pending(limit, title, rescore)
    work = rescore_one if rescore else enrich
    log.info(f"{ctx('batch')} {len(productions)} productions to"
             + (" score" if rescore else " look up") + f", {PARALLEL} at a time"
             + (" (dry run: nothing is saved)" if dry_run else ""))
    with ThreadPoolExecutor(max_workers=PARALLEL) as pool:
        batch.results = list(pool.map(lambda p: work(p, key, batch), productions))
    log.info(f"{ctx('batch')} " + " · ".join(
        f"{batch.results.count(r)} {r}" for r in sorted(set(batch.results))
    ))
    return batch


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--once", action="store_true", help="one batch, then stop")
    parser.add_argument("--dry-run", action="store_true", help="print, do not write")
    parser.add_argument(
        "--rescore", action="store_true",
        help="score the productions looked up before the score existed (all of them), then stop",
    )
    parser.add_argument("--limit", type=int, help=f"productions per batch (default {BATCH}; --rescore: all)")
    parser.add_argument("--title", help="only titles that contain this text")
    args = parser.parse_args()
    if args.rescore:
        # one pass, no loop: a production that fails stays unscored for the next --rescore
        send_telegram(run_batch(args.limit, args.title, args.dry_run, rescore=True).report())
        return
    args.limit = args.limit or BATCH
    while True:
        if args.once or args.dry_run:
            send_telegram(run_batch(args.limit, args.title, args.dry_run).report())
            return
        try:
            send_telegram(run_batch(args.limit, args.title, args.dry_run).report())
        except Exception as error:
            # e.g. the database is down or its schema changed under a running container:
            # wait like after a batch, instead of crashing into a restart loop
            log.exception(f"{ctx('batch')} failed")
            send_telegram(f"❌ Enricher · batch failed: {type(error).__name__}: {error}"[:500])
        log.info(f"{ctx('batch')} next batch in {INTERVAL_HOURS:g} h")
        sleep(INTERVAL_HOURS * 3600)


if __name__ == "__main__":
    main()
