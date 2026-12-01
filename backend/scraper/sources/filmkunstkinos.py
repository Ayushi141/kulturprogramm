
import re
from datetime import datetime, timedelta

from core import BERLIN, Event, Source, Venue, log


class Filmkunstkinos(Source):
    # The program page names no city; all four cinemas are in Düsseldorf.
    # Each cinema is its own organizer (one website, four independent houses).
    CITY = "Düsseldorf"

    def scrape(self) -> list[Event]:
        response, soup = self.fetch_soup(self.website)

        events = []
        articles = soup.select("article.col-group")
        log.info(f"{self.ctx} found {len(articles)} article.col-group")
        for article in articles:
            link = article.select_one("h2.movie-small--title a")
            title = link.find(string=True, recursive=False).strip()
            url = str(response.url.join(link["href"]))

            name = article.select_one("span.meta-theater-logo").get_text(
                strip=True
            )
            venue = Venue(name=name, city=self.CITY)

            # the film poster; optional, so a missing one is no parse error
            poster = article.select_one("figure img[src]")
            image_url = str(response.url.join(poster["src"])) if poster else None

            # e.g. "Biografie, Musik • GB, DE 1994 • 100 Min • Regie: ..."; optional,
            # as at the other cinemas: a Sneak Preview (secret film) has none
            meta_line = article.select_one(".movie-small--meta p.meta")
            meta = meta_line.get_text() if meta_line else ""
            match = re.search(r"(\d+)\s*Min", meta)
            runtime = timedelta(minutes=int(match[1])) if match else None
            # the genres before the first "•" ("Oper", "Ballett" for broadcasts)
            category = self.screening_category(title, meta.split("•")[0])

            times = article.select("time[datetime]")
            log.debug(f"{self.ctx}   {title!r} at {name}: {len(times)} screenings, {runtime}")
            for time_element in times:
                starts_at = datetime.fromisoformat(
                    time_element["datetime"]
                ).replace(tzinfo=BERLIN)
                events.append(
                    Event(
                        title=title,
                        venue=venue,
                        category=category,
                        starts_at=starts_at,
                        ends_at=starts_at + runtime if runtime else None,
                        url=url,
                        image_url=image_url,
                        organizer=venue.name,
                    )
                )

        return events
