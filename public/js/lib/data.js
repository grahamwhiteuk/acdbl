// Domain helpers: API loaders with sensible cache lifetimes, plus the logic
// that turns raw API records into things people care about (status, form, names).

import { get } from './api.js';
import { safeColour } from './colour.js';
import { compareText, dayKey, parseDate, seasonLabel, startOfDay } from './format.js';

const MINUTE = 60_000;
const LONG = 10 * MINUTE;
const MEDIUM = 3 * MINUTE;

export const ROLE_NAMES = {
  1: 'Chair',
  2: 'General Secretary',
  3: 'Match Secretary',
  4: 'Treasurer',
  5: 'Web Admin',
  6: 'Ex-Officio',
};

/* Loaders ------------------------------------------------------------------ */

// List endpoints can answer 204 / an empty body; callers always get an array.
const list = (path, opts) => get(path, opts).then((rows) => (Array.isArray(rows) ? rows : []));

export const api = {
  aboutStats: () => get('about/stats', { ttl: LONG }),
  sports: () => list('Sports', { ttl: LONG }),
  leaguesForSport: (sportId) => list(`Leagues/Sport/${sportId}`, { ttl: LONG }),
  league: (id) => get(`Leagues/${id}`, { ttl: LONG }),
  leagueClubs: (id) => list(`League/${id}/Clubs`, { ttl: LONG }),
  leagueOfficers: (id) => list(`League/${id}/Officers`, { ttl: LONG }),
  leagueAttributes: (id) => list(`League/${id}/attributes`, { ttl: LONG }),
  leagueVenues: (id) => list(`League/${id}/venues`, { ttl: LONG }),
  leagueHistory: (id) => list(`League/${id}/history`, { ttl: LONG }),
  leagueVenueSessions: (id, venueId) => list(`League/${id}/sessions/${venueId}`, { ttl: LONG }),
  leagueFixtures: (id) => list(`League/${id}/fixtures`, { ttl: 2 * MINUTE }),
  leagueFixtureAttributes: (id) => list(`League/${id}/FixtureAttributes`, { ttl: LONG }),
  leagueReport: (id, name) => list(`league/${id}/reports/${name}`, { ttl: MEDIUM }),
  divisions: (id, archive = false) => list(`league/${id}/${archive ? 'DivisionsArchive' : 'Divisions'}`, { ttl: LONG }),
  divisionClubs: (id, archive = false) =>
    list(`league/${id}/${archive ? 'divisionswithteamsArchive' : 'divisionsWithTeams'}`, { ttl: LONG }),
  divisionFixtures: (leagueId, divisionId) => list(`league/${leagueId}/division/${divisionId}/fixtures`, { ttl: 2 * MINUTE }),
  table: (divisionId) => list(`division/${divisionId}/table`, { ttl: 2 * MINUTE }),
  divisionTeams: (divisionId) => list(`division/${divisionId}/teams`, { ttl: LONG }),
  notes: (type, id) => list(`notes/${type}/${id}`, { ttl: MEDIUM }),
  club: (id) => get(`Clubs/${id}`, { ttl: LONG }),
  clubLeagues: (id) => list(`Club/${id}/Leagues`, { ttl: LONG }),
  clubTeams: (id) => list(`Club/${id}/Teams`, { ttl: LONG }),
  clubFixtures: (id) => list(`club/${id}/fixtures`, { ttl: 2 * MINUTE }),
  clubOfficers: (id) => list(`Club/${id}/Officers`, { ttl: LONG }),
  clubPlayers: (id) => list(`club/${id}/players`, { ttl: MEDIUM }),
  clubSessions: (id) => list(`Club/${id}/Sessions`, { ttl: LONG }),
  teamPlayers: (id) => list(`team/${id}/players`, { ttl: MEDIUM }),
  teamCaptains: (id) => list(`team/${id}/captains`, { ttl: LONG }),
  teamFixtures: (id) => list(`team/${id}/fixtures`, { ttl: 2 * MINUTE }),
  fixture: (id) => get(`fixture/${id}`, { ttl: MINUTE }),
  fixtureResult: (id) => get(`fixture/result/${id}`, { ttl: MINUTE }),
  matchCard: (formatId) => get(`matchcard/${formatId}`, { ttl: LONG }),
  formatStats: (formatId) =>
    get(`Fixture/Stats/${formatId}`, { ttl: MEDIUM }).then((stats) => ({ players: stats?.players || [], pairs: stats?.pairs || [] })),
  playerClubs: (personId) => list(`player/${personId}/clubs`, { ttl: LONG }),
  playerTeams: (clubId, personId) => list(`player/${clubId}/${personId}/teamsPlayed`, { ttl: MEDIUM }),
  playerResults: (clubId, personId) => list(`player/${clubId}/${personId}/results`, { ttl: MEDIUM }),
  venues: () => list('venue', { ttl: LONG }),
  searchClubsByName: (q) => list(`search/clubs/name/${encodeURIComponent(q)}`, { ttl: LONG }),
  searchClubsByLocation: (q) => list(`search/clubs/location/${encodeURIComponent(q)}`, { ttl: LONG }),
  searchLeagues: (q) => list(`search/leagues/name/${encodeURIComponent(q)}`, { ttl: LONG }),
};

export function notFound(message = "We couldn't find that page.") {
  const err = new Error(message);
  err.kind = 'not-found';
  return err;
}

/* Seasons ------------------------------------------------------------------ */

export function currentSeasonLabel() {
  return seasonLabel(new Date());
}

// The archive endpoints don't say which season they hold, so read it off the fixtures.
const archiveLabels = new Map();
export function archiveSeasonLabel(leagueId) {
  if (!archiveLabels.has(leagueId)) {
    archiveLabels.set(
      leagueId,
      (async () => {
        const divisions = (await api.divisions(leagueId, true).catch(() => [])) || [];
        const lists = await Promise.all(divisions.slice(0, 4).map((d) => api.divisionFixtures(leagueId, d.divisionId).catch(() => [])));
        const first = lists.find((list) => list?.length);
        return first ? seasonLabel(parseDate(first[0].dateTime)) : null;
      })(),
    );
  }
  return archiveLabels.get(leagueId);
}

/* Clubs & teams --------------------------------------------------------------- */

const CREST_PALETTE = [
  '#0d7a5f', '#2b5fc4', '#b4452c', '#7340b5', '#0e7896', '#b02f6a',
  '#5b6e12', '#9c5a00', '#3a479c', '#137a3c', '#8c3b3b', '#2c6b70',
];

const clubColours = new Map();
const clubNames = new Map();
let leagueDefaultColour = null;

export function registerLeague(league) {
  leagueDefaultColour = safeColour(league?.colourScheme?.headerBackColour);
}

export function registerClub(club) {
  if (!club?.clubId) return;
  const bg = safeColour(club.colourScheme?.headerBackColour);
  const fg = safeColour(club.colourScheme?.headerTextColour);
  // Clubs still on the league's default scheme get a distinct colour from our own palette.
  if (bg && bg !== leagueDefaultColour) clubColours.set(club.clubId, { bg, fg });
  if (club.name) clubNames.set(club.clubId, club.name);
}

export function clubColour(clubId) {
  const id = Number(clubId) || 0;
  return clubColours.get(id) || { bg: CREST_PALETTE[(id * 5) % CREST_PALETTE.length], fg: '#ffffff' };
}

export function knownClubName(clubId) {
  return clubNames.get(Number(clubId));
}

export function clubShort(name) {
  return String(name || '')
    .replace(/\s*Badminton(\s+Club)?\s*$/i, '')
    .trim() || String(name || '');
}

export function crestText(shortName) {
  const words = String(shortName || '')
    .split(/[\s/&]+/)
    .filter((w) => w && !/^(of|the|and)$/i.test(w));
  if (!words.length) return '?';
  if (words.length === 1) {
    const w = words[0];
    return (/^[A-Z0-9]{2,4}$/.test(w) ? w : w.slice(0, 3)).toUpperCase();
  }
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

// "Open 6A" in the "Open 6" format, for club "Tongham" → "Tongham A".
export function teamLabel(clubShortName, teamName, formatName) {
  const club = String(clubShortName || '').trim();
  let name = String(teamName || '').trim();
  if (formatName && name.toLowerCase().startsWith(formatName.toLowerCase())) name = name.slice(formatName.length).trim();
  return [club, name].filter(Boolean).join(' ') || teamName || 'Team';
}

export function fullTeamName(clubShortName, teamName) {
  return [String(clubShortName || '').trim(), String(teamName || '').trim()].filter(Boolean).join(' ');
}

export function clubIdLookup(divisionClubs) {
  const map = new Map();
  for (const row of divisionClubs || []) map.set(String(row.clubName).trim().toLowerCase(), row.clubId);
  return (name) => map.get(String(name || '').trim().toLowerCase());
}

/* Divisions --------------------------------------------------------------------- */

export function divisionShortName(name) {
  return String(name || '').replace(/^Division\s*/i, 'Div ');
}

export function groupDivisionsByFormat(divisions) {
  const groups = new Map();
  for (const d of divisions || []) {
    let g = groups.get(d.matchFormatId);
    if (!g) {
      g = {
        formatId: d.matchFormatId,
        name: d.matchFormatName,
        short: d.matchFormatShortName,
        junior: !!d.junior,
        divisions: [],
      };
      groups.set(d.matchFormatId, g);
    }
    g.divisions.push(d);
  }
  const list = [...groups.values()];
  for (const g of list) g.divisions.sort((a, b) => (a.ranking || 0) - (b.ranking || 0) || compareText(a.name, b.name));
  return list.sort((a, b) => Number(a.junior) - Number(b.junior) || compareText(a.name, b.name));
}

/* Fixtures -------------------------------------------------------------------------- */

export function fixtureState(f, now = new Date()) {
  const date = parseDate(f.dateTime);
  if (f.cardHasResult) {
    if (f.confirmed) {
      return { key: 'final', label: 'Final', tip: 'Result confirmed by both teams', icon: 'check-circle', result: true };
    }
    return {
      key: 'provisional',
      label: 'Awaiting confirmation',
      short: 'Unconfirmed',
      tip: 'Score entered, waiting for the other team to confirm it',
      icon: 'clock',
      result: true,
    };
  }
  if (f.unentered || (date && date < startOfDay(now))) {
    return { key: 'due', label: 'Result due', tip: 'This match has been played but no score has been entered yet', icon: 'alert', result: false, past: true };
  }
  if (date && dayKey(date) === dayKey(now)) {
    return { key: 'today', label: 'Today', tip: 'Being played today', icon: 'clock', result: false };
  }
  return { key: 'upcoming', label: 'Upcoming', icon: 'calendar', result: false };
}

export const isResultish = (f, now) => {
  const st = fixtureState(f, now);
  return st.result || st.key === 'due';
};

export function byDateAsc(a, b) {
  return a.dateTime < b.dateTime ? -1 : a.dateTime > b.dateTime ? 1 : 0;
}

export function byDateDesc(a, b) {
  return -byDateAsc(a, b);
}

export function splitFixtures(fixtures, now = new Date()) {
  const upcoming = [];
  const results = [];
  for (const f of fixtures || []) (isResultish(f, now) ? results : upcoming).push(f);
  upcoming.sort(byDateAsc);
  results.sort(byDateDesc);
  return { upcoming, results };
}

export function idFromLink(link) {
  const m = /(\d+)\/?$/.exec(String(link || ''));
  return m ? Number(m[1]) : null;
}

export function playerRef(statsLink) {
  const m = /\/club\/(\d+)\/stats\/(\d+)/i.exec(String(statsLink || ''));
  return m ? { clubId: Number(m[1]), personId: Number(m[2]) } : null;
}

export function routeFromApiLink(link) {
  const m = /^\/?(club|league)\/(\d+)/i.exec(String(link || ''));
  return m ? `/${m[1].toLowerCase()}/${m[2]}` : null;
}

export function teamForm(fixtures, teamId, count = 5) {
  return (fixtures || [])
    .filter((f) => f.cardHasResult && (f.homeTeamId === teamId || f.awayTeamId === teamId))
    .sort(byDateDesc)
    .slice(0, count)
    .reverse()
    .map((f) => {
      const home = f.homeTeamId === teamId;
      const mine = home ? f.homeTeamPoints : f.awayTeamPoints;
      const theirs = home ? f.awayTeamPoints : f.homeTeamPoints;
      return { result: mine > theirs ? 'W' : mine < theirs ? 'L' : 'D', fixture: f, home, mine, theirs };
    });
}

export function pointsRace(fixtures, teamIds) {
  const played = (fixtures || []).filter((f) => f.cardHasResult).sort(byDateAsc);
  const days = [...new Set(played.map((f) => f.dateTime.slice(0, 10)))];
  const totals = new Map(teamIds.map((id) => [id, 0]));
  const values = new Map(teamIds.map((id) => [id, []]));
  let i = 0;
  for (const day of days) {
    for (; i < played.length && played[i].dateTime.slice(0, 10) === day; i++) {
      const f = played[i];
      if (totals.has(f.homeTeamId)) totals.set(f.homeTeamId, totals.get(f.homeTeamId) + (f.homeTeamPoints || 0));
      if (totals.has(f.awayTeamId)) totals.set(f.awayTeamId, totals.get(f.awayTeamId) + (f.awayTeamPoints || 0));
    }
    for (const id of teamIds) values.get(id).push(totals.get(id));
  }
  return { dates: days.map((d) => parseDate(d)), values };
}

export function attributesByFixture(rows) {
  const map = new Map();
  for (const row of rows || []) {
    if (!row.attributeValue) continue;
    let list = map.get(row.fixtureId);
    if (!list) map.set(row.fixtureId, (list = []));
    list.push(row);
  }
  return map;
}

export function courtsText(attrs) {
  const courts = attrs?.find((a) => /court/i.test(a.attributeName));
  if (!courts) return null;
  const n = Number(courts.attributeValue);
  return Number.isFinite(n) ? `${n} ${n === 1 ? 'court' : 'courts'}` : courts.attributeValue;
}

/* Match cards ------------------------------------------------------------------------- */

export function parseJson(text, fallback = null) {
  if (!text) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function summariseCard(sets) {
  const totals = { rubbers: [0, 0], drawn: 0, games: [0, 0], points: [0, 0], played: 0 };
  const rubbers = (sets || []).map((set, index) => {
    const won = [0, 0];
    const games = (set.games || []).map((g) => {
      const a = g.teamOneScore;
      const b = g.teamTwoScore;
      if (g.notNeeded || a == null || b == null) return { notNeeded: true };
      totals.points[0] += a;
      totals.points[1] += b;
      if (a > b) won[0] += 1;
      else if (b > a) won[1] += 1;
      return { a, b, winner: a > b ? 0 : b > a ? 1 : null };
    });
    totals.games[0] += won[0];
    totals.games[1] += won[1];
    let winner = null;
    const played = won[0] + won[1] > 0;
    if (played) totals.played += 1;
    if (won[0] > won[1]) winner = 0;
    else if (won[1] > won[0]) winner = 1;
    if (winner === null && played) totals.drawn += 1;
    else if (winner !== null) totals.rubbers[winner] += 1;
    return {
      order: set.playingOrder || index + 1,
      home: set.tOnePlayers || [],
      away: set.tTwoPlayers || [],
      games,
      gamesWon: won,
      winner,
      played,
    };
  });
  rubbers.sort((x, y) => x.order - y.order);
  return { rubbers, totals };
}

export function playerKey(p) {
  return `${String(p?.givenNames || p?.preferredName || '').trim().toLowerCase()}|${String(p?.familyName || '').trim().toLowerCase()}`;
}

// Lineups and squads hide person ids from anonymous visitors, but club player
// lists carry them in statsLink. Match by name, and only when unambiguous.
export async function clubPlayerIndex(clubId) {
  const players = await api.clubPlayers(clubId);
  const index = new Map();
  const dupes = new Set();
  for (const p of players || []) {
    const ref = playerRef(p.statsLink);
    if (!ref) continue;
    const key = playerKey(p);
    if (index.has(key)) dupes.add(key);
    else index.set(key, ref);
  }
  for (const key of dupes) index.delete(key);
  return index;
}

export function playerHref(ref) {
  return ref ? `/club/${ref.clubId}/player/${ref.personId}` : null;
}
