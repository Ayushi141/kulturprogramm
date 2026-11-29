/**
 * Demo fixture. Generates half a year of plausible programme from weekly
 * venue rules, starting today: cinemas two weeks ahead, stage productions in
 * runs of a few weeks (RUNS). Times, prices and most titles are invented; event
 * links point to the venue home pages.
 * Used by `getProgramme()` when no database is configured.
 */
import type { Category, Context, Event, Programme, Venue } from './types'
import { cultureDay, fromCultureDay, shiftDate, weekday } from './time'

// north to south: Duisburg → Düsseldorf → Köln
const VENUES: (Venue & { url: string })[] = [
  { id: 'theater-du', organizer: 'Theater Duisburg', name: 'Theater Duisburg', city: 'Duisburg', url: 'https://www.theater-duisburg.de/' },
  { id: 'filmforum', organizer: 'filmforum Duisburg', name: 'filmforum', city: 'Duisburg', url: 'https://www.filmforum.de/' },
  { id: 'kom', organizer: 'Kom(m)ödchen', name: 'Kom(m)ödchen', city: 'Düsseldorf', url: 'https://www.kommoedchen.de/' },
  { id: 'blackbox', organizer: 'Filmmuseum Düsseldorf', name: 'Black Box Kino', city: 'Düsseldorf', url: 'https://www.duesseldorf.de/filmmuseum' },
  { id: 'oper', organizer: 'Deutsche Oper am Rhein', name: 'Opernhaus Düsseldorf', city: 'Düsseldorf', url: 'https://www.operamrhein.de/' },
  { id: 'schauspiel', organizer: 'Düsseldorfer Schauspielhaus', name: 'Schauspielhaus', city: 'Düsseldorf', url: 'https://www.dhaus.de/' },
  { id: 'bambi', organizer: 'Filmkunstkinos Düsseldorf', name: 'Bambi', city: 'Düsseldorf', url: 'https://filmkunstkinos.de/' },
  { id: 'atelier', organizer: 'Filmkunstkinos Düsseldorf', name: 'Atelier im Savoy', city: 'Düsseldorf', url: 'https://filmkunstkinos.de/' },
  { id: 'fft', organizer: 'FFT Düsseldorf', name: 'FFT im KAP1', city: 'Düsseldorf', url: 'https://www.fft-duesseldorf.de/' },
  { id: 'tanzhaus', organizer: 'tanzhaus nrw', name: 'tanzhaus nrw', city: 'Düsseldorf', url: 'https://www.tanzhaus-nrw.de/' },
  { id: 'metropol', organizer: 'Filmkunstkinos Düsseldorf', name: 'Metropol', city: 'Düsseldorf', url: 'https://filmkunstkinos.de/' },
  { id: 'tonhalle', organizer: 'Tonhalle Düsseldorf', name: 'Tonhalle', city: 'Düsseldorf', url: 'https://www.tonhalle.de/' },
  { id: 'schauspiel-k', organizer: 'Schauspiel Köln', name: 'Schauspiel Köln', city: 'Köln', url: 'https://www.schauspiel.koeln/' },
  { id: 'philharmonie-k', organizer: 'Kölner Philharmonie', name: 'Kölner Philharmonie', city: 'Köln', url: 'https://www.koelner-philharmonie.de/' },
  { id: 'oper-k', organizer: 'Oper Köln', name: 'Oper Köln', city: 'Köln', url: 'https://www.oper.koeln/' },
  { id: 'odeon', organizer: 'Odeon Köln', name: 'Odeon', city: 'Köln', url: 'https://www.odeon-koeln.de/' },
]
const FILMS: [string, number][] = [
  ['Butterfly: Rückkehr nach Gran Canaria', 100], ['Ein Sommer in Łódź', 125], ['Die Nacht am Fluss', 118],
  ['Kurzfilmrolle', 90], ['Das stille Haus', 112], ['Nordlicht', 98], ['Am Ende des Sommers', 131],
]
const CLASSICS = ['Metropolis (Stummfilm + Live-Klavier)', 'Der Himmel über Berlin', 'Nosferatu (Stummfilm + Live-Klavier)', 'M — Eine Stadt sucht einen Mörder']
/** Concert programmes change every week: week n plays CONCERTS[n % length]. */
const CONCERTS = ['Sinfoniekonzert: Brahms 4', 'Mahler 5', 'Kammermusik am Abend', 'Beethoven: Klavierkonzerte', 'Jazz-Orchester: Big Band Night']
const IMAGES: Partial<Record<Category, string>> = { theatre: '/images/theatre.webp', concerts: '/images/music.webp', movies: '/images/cinema.webp' }
/** A portrait film poster, for the classics and every second film (most real films have one). */
const POSTER = '/images/film-poster.webp'

/** Run of each stage production in weeks from today [first, last]. Titles not listed run all season. */
const RUNS: Record<string, [number, number]> = {
  'Der Hobbit': [0, 16], 'Der Hobbit · Familienvorstellung': [0, 8], 'Die Physiker · Kleines Haus': [0, 10],
  'Stadt ohne Autos (Performance)': [0, 6], 'Gravity Lines (Tanz)': [0, 4], 'Ballett am Rhein: b.52': [10, 20],
  'Don Giovanni': [8, 18], 'Die Zauberflöte': [6, 20], 'La Bohème': [0, 9], 'Tosca': [0, 12],
  'Carmen': [4, 26], 'Die Fledermaus': [4, 12], 'Der Rosenkavalier': [12, 26], 'Hänsel und Gretel': [0, 6],
}
/** Cinemas publish about two weeks ahead. */
const CINEMA_DAYS = 14
/** Days of demo programme: half a year, as getProgramme() loads from the database. */
const HORIZON = 183

/** "01:30" → 1530 (before 06:00 counts as after midnight). */
const tm = (s: string) => { let [h, m] = s.split(':').map(Number); if (h < 6) h += 24; return h * 60 + m }

function dayProgramme(day: string, i: number): Event[] {
  const out: Event[] = [], dw = weekday(day), is = (...d: number[]) => d.includes(dw)
  /** `e` is an end time, a length in minutes, or null when the venue publishes no end. */
  const add = (venueId: string, category: Category, title: string, s: string, e: string | number | null, price: string) => {
    const run = RUNS[title], week = Math.floor(i / 7)
    if (category === 'movies' ? i >= CINEMA_DAYS : run && (week < run[0] || week > run[1])) return
    const sm = tm(s), em = e === null ? null : typeof e === 'number' ? sm + e : tm(e)
    const poster = category === 'movies' && (CLASSICS.includes(title) || FILMS.findIndex(f => f[0] === title) % 2 === 0)
    const image = poster ? POSTER : category === 'theatre' && title !== 'Der Hobbit' ? undefined : IMAGES[category]
    out.push({
      id: `demo-${day}-${out.length}`, productionId: `${venueId}|${title}`, title, category, venueId, price,
      start: fromCultureDay(day, sm).toISOString(), end: em === null ? undefined : fromCultureDay(day, em).toISOString(),
      url: VENUES.find(v => v.id === venueId)!.url,
      image,
    })
  }
  // theatre — Düsseldorf
  if (is(3, 4, 5, 6)) add('kom', 'theatre', 'Kabarett: Alles im Fluss', '20:00', '22:00', '28 €')
  if (is(0)) add('kom', 'theatre', 'Kabarett: Alles im Fluss', '18:00', '20:00', '28 €')
  if (is(3, 5)) add('schauspiel', 'theatre', 'Der Hobbit', '19:30', '22:15', '18–49 €')
  if (is(6)) {
    add('schauspiel', 'theatre', 'Der Hobbit · Familienvorstellung', '15:00', '17:45', '12–29 €')
    add('schauspiel', 'theatre', 'Der Hobbit', '19:30', '22:15', '18–49 €')
  }
  if (is(0)) add('schauspiel', 'theatre', 'Der Hobbit', '16:00', '18:45', '18–49 €')
  if (is(2, 4, 5)) add('schauspiel', 'theatre', 'Die Physiker · Kleines Haus', '20:00', null, '15–32 €')
  if (is(4, 5, 6)) add('fft', 'theatre', 'Stadt ohne Autos (Performance)', '20:00', null, '16 €')
  if (is(5)) {
    add('tanzhaus', 'dance','Gravity Lines (Tanz)', '19:00', '20:15', '18 €')
    add('tanzhaus', 'dance','Gravity Lines (Tanz)', '21:30', '22:45', '18 €')
  }
  if (is(6)) add('tanzhaus', 'dance','Gravity Lines (Tanz)', '20:00', '21:15', '18 €')
  // theatre — Duisburg, Köln
  if (is(5)) add('theater-du', 'dance', 'Ballett am Rhein: b.52', '19:30', '21:30', '15–48 €')
  if (is(3, 4, 5, 6)) add('schauspiel-k', 'theatre', 'Die Räuber', '19:30', '22:00', '17–42 €')
  if (is(0)) add('schauspiel-k', 'theatre', 'Die Räuber', '18:00', '20:30', '17–42 €')
  // opera
  if (is(2)) add('oper', 'opera', 'Don Giovanni', '19:30', '22:45', '22–89 €')
  if (is(4)) add('oper', 'opera', 'Die Zauberflöte', '19:30', '22:30', '22–89 €')
  if (is(5)) add('oper', 'opera', 'La Bohème', '19:30', '22:10', '22–89 €')
  if (is(6)) add('oper', 'opera', 'Tosca', '19:30', '22:15', '22–89 €')
  if (is(0)) add('oper', 'opera', 'La Bohème', '18:00', '20:40', '22–89 €')
  if (is(3, 6)) add('theater-du', 'opera', 'Carmen', '19:30', '22:30', '18–72 €')
  if (is(0)) add('theater-du', 'opera', 'Die Fledermaus', '18:00', '21:00', '18–72 €')
  if (is(4, 6)) add('oper-k', 'opera', 'Der Rosenkavalier', '18:00', '22:15', '25–110 €')
  if (is(5)) add('oper-k', 'opera', 'Hänsel und Gretel', '18:00', '20:30', '15–65 €')
  if (is(0)) add('oper-k', 'opera', 'Hänsel und Gretel', '16:00', '18:30', '15–65 €')
  // concerts
  const week = Math.floor(i / 7), concert = (k: number) => CONCERTS[(week + k) % CONCERTS.length]
  if (is(5, 6)) add('tonhalle', 'concerts', concert(0), '20:00', '22:00', '19–65 €')
  if (is(0)) add('tonhalle', 'concerts', concert(0), '11:00', '13:00', '19–65 €')
  if (is(4, 0)) add('philharmonie-k', 'concerts', concert(2), '20:00', null, '15–75 €')
  // movies — fixed slots, films rotate through the week
  const CIN: Record<string, string[]> = {
    metropol: ['14:30', '17:00', '19:15', '21:30'], bambi: ['15:00', '17:30', '20:00', '22:15'], atelier: ['13:00', '15:45', '18:15', '20:45'],
    filmforum: ['18:00', '20:30'], odeon: ['17:30', '20:00', '22:15'],
  }
  Object.entries(CIN).forEach(([v, base], vi) => {
    const sl = [...base]
    if ((v === 'metropol' || v === 'filmforum') && is(5, 6)) sl.push(v === 'metropol' ? '23:45' : '22:45')
    if (v === 'atelier' && is(6, 0)) sl.unshift('11:00')
    sl.forEach((s, si) => { const f = FILMS[(vi * 3 + si + i) % FILMS.length]; add(v, 'movies', f[0], s, f[1] + 15, v === 'bambi' ? '10 €' : '11 €') })
    if (v === 'atelier' && is(1)) add(v, 'movies', 'Sneak Preview', '22:45', 125, '8 €')
  })
  if (is(3, 4, 5, 6)) add('blackbox', 'movies', CLASSICS[(i + dw) % CLASSICS.length], '20:00', 105, '8 €')
  if (is(0)) add('blackbox', 'movies', 'Kinderkino: Kurzfilme', '15:00', 75, '4 €')
  return out
}

/** Context notes as the enricher writes them; a null note shows a fixed line. */
const DEMO_CONTEXTS: Record<string, Context> = {
  'oper|Die Zauberflöte': {
    isNew: true, score: 82,
    de: 'Mozarts letzte Oper, uraufgeführt im September 1791, gut zwei Monate vor seinem Tod. Den Text schrieb Emanuel Schikaneder, und den Papageno hat er gleich selbst gesungen.',
    en: "Mozart's last opera, first performed in September 1791, barely two months before he died. Emanuel Schikaneder wrote the libretto, then sang Papageno himself.",
  },
  'oper-k|Hänsel und Gretel': { de: null, en: null, isNew: false, score: 20 },
  'schauspiel|Der Hobbit': {
    isNew: false, score: 55,
    de: 'Tolkien hat den Hobbit 1937 veröffentlicht. Angefangen hat er als Geschichte, die er seinen Kindern vorgelesen hat.',
    en: 'Tolkien published The Hobbit in 1937. It began as a story he told his own children.',
  },
  'oper|Don Giovanni': {
    isNew: false, score: 78,
    de: 'Prag, 1787: Mozart soll die Ouvertüre in der Nacht vor der Uraufführung geschrieben haben, die Tinte noch feucht, als das Orchester sie vom Blatt spielte. E. T. A. Hoffmann nannte das Stück „die Oper aller Opern".',
    en: 'Prague, 1787: Mozart is said to have written the overture the night before the premiere, the ink still wet as the orchestra sight-read it. E. T. A. Hoffmann called it "the opera of all operas".',
  },
  'oper-k|Der Rosenkavalier': {
    isNew: false, score: 74,
    de: 'Strauss und Hofmannsthal wollten nach der „Elektra" eine Komödie im Stil Mozarts. Heraus kam ein Wiener Walzertraum über das Altern – mit drei Sopranen im Schlussterzett.',
    en: 'After "Elektra", Strauss and Hofmannsthal wanted a comedy in the manner of Mozart. What came out is a Viennese waltz dream about growing old, ending on a trio for three sopranos.',
  },
  'schauspiel-k|Die Räuber': {
    isNew: true, score: 68,
    de: 'Schiller war 22, als das Stück 1782 in Mannheim herauskam. Zeitzeugen berichten von Ohnmachten im Parkett und fremden Menschen, die sich weinend in den Armen lagen.',
    en: 'Schiller was 22 when the play opened in Mannheim in 1782. Witnesses reported fainting in the stalls and strangers falling sobbing into each other\'s arms.',
  },
  'blackbox|Der Himmel über Berlin': {
    isNew: false, score: 86,
    de: 'Wim Wenders, 1987, Regiepreis in Cannes. Peter Handke schrieb die Monologe der Engel oft erst am Abend vor dem Drehtag.',
    en: 'Wim Wenders, 1987, best director at Cannes. Peter Handke often wrote the angels\' monologues the evening before each shooting day.',
  },
  // looked up, not scored yet: it stays in the time-ordered list, with its note cut to three lines
  'metropol|Nordlicht': {
    isNew: false, score: null,
    de: 'Gedreht in drei Wintern auf den Lofoten, mit Laien aus den Fischerdörfern in fast allen Rollen. Die Regisseurin hat vorher zehn Jahre Dokumentarfilme gemacht – das merkt man an jeder Einstellung, die sich Zeit lässt.',
    en: 'Shot over three winters on the Lofoten islands, with villagers from the fishing towns in almost every part. The director made documentaries for ten years before this, and every patient shot shows it.',
  },
  // more looked-up productions without a score: they stay in the lists, with three lines of their note
  'oper|Tosca': {
    isNew: false, score: null,
    de: 'Uraufgeführt im Januar 1900 in Rom, am Teatro Costanzi. Puccini legt die Handlung auf einen einzigen Tag im Juni 1800 – und auf Orte, die man heute noch besuchen kann: Sant\u2019Andrea della Valle, Palazzo Farnese, Engelsburg.',
    en: 'First performed in January 1900 in Rome, at the Teatro Costanzi. Puccini sets it on a single day in June 1800, in places you can still visit: Sant\u2019Andrea della Valle, Palazzo Farnese, Castel Sant\u2019Angelo.',
  },
  'theater-du|Carmen': {
    isNew: false, score: null,
    de: 'Bei der Uraufführung 1875 an der Opéra-Comique fiel das Stück durch: zu viel Rauch, zu viel Messer, zu wenig Moral. Bizet starb drei Monate später – und hat nicht mehr erlebt, dass es die meistgespielte Oper der Welt wurde.',
    en: 'At its 1875 premiere at the Opéra-Comique it flopped: too much smoke, too much knife, too little moral. Bizet died three months later and never saw it become the most performed opera in the world.',
  },
  'oper|La Bohème': {
    isNew: false, score: null,
    de: 'Turin, 1896, am Pult ein 28-jähriger Arturo Toscanini. Puccini hat die Pariser Bohème selbst gekannt: Als Student in Mailand teilte er sich Zimmer, Mantel und Schulden.',
    en: 'Turin, 1896, with a 28-year-old Arturo Toscanini conducting. Puccini knew bohemian life first-hand: as a student in Milan he shared rooms, a coat and debts.',
  },
  'schauspiel|Die Physiker · Kleines Haus': {
    isNew: false, score: null,
    de: 'Dürrenmatt, 1962, uraufgeführt am Schauspielhaus Zürich. Drei Physiker in einer Irrenanstalt, ein Wissen, das die Welt zerstören kann – und der Satz, dass eine Geschichte erst zu Ende gedacht ist, wenn sie die schlimmstmögliche Wendung nimmt.',
    en: 'Dürrenmatt, 1962, first staged at the Schauspielhaus Zürich. Three physicists in an asylum, knowledge that could end the world, and the rule that a story is only thought through once it takes the worst possible turn.',
  },
  'tonhalle|Mahler 5': {
    isNew: false, score: null,
    de: 'Das Adagietto, nur Streicher und Harfe, ist wohl Mahlers Liebesbrief an Alma. Weltberühmt wurde es erst 1971, als Visconti es durch „Tod in Venedig" schweben ließ.',
    en: 'The Adagietto, strings and harp only, is probably Mahler\'s love letter to Alma. It became world-famous in 1971, when Visconti floated it through "Death in Venice".',
  },
  'tanzhaus|Gravity Lines (Tanz)': { de: null, en: null, isNew: false, score: 48 },
  'kom|Kabarett: Alles im Fluss': { de: null, en: null, isNew: false, score: 30 },
  'blackbox|Metropolis (Stummfilm + Live-Klavier)': {
    isNew: true, score: 90,
    de: 'Fritz Lang, 1927. Jahrzehntelang fehlte ein Viertel des Films, bis 2008 in Buenos Aires eine fast vollständige Kopie auftauchte.',
    en: 'Fritz Lang, 1927. For decades a quarter of the film was missing, until a nearly complete print turned up in Buenos Aires in 2008.',
  },
}

export function demoProgramme(now = new Date()): Programme {
  const today = cultureDay(now).day
  const events = Array.from({ length: HORIZON }, (_, i) => dayProgramme(shiftDate(today, i), i)).flat()
  return { venues: VENUES.map(({ url, ...v }) => v), events, generatedAt: now.toISOString(), updatedAt: now.toISOString(), contexts: DEMO_CONTEXTS, demo: true }
}
