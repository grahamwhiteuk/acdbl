// The "current league" and the shared, lazily-loaded data most pages need.

import { api, registerClub, registerLeague } from './data.js';
import { load, save } from './store.js';
import { compareText } from './format.js';

let leagueId = load('league', null);
let allLeagues = null;
const leagueData = new Map();

export function currentLeagueId() {
  return leagueId;
}

export function setCurrentLeague(id) {
  if (!id || id === leagueId) return;
  leagueId = id;
  save('league', id);
  window.dispatchEvent(new CustomEvent('leaguechange', { detail: id }));
}

export async function leagues() {
  if (!allLeagues) {
    allLeagues = (async () => {
      const sports = (await api.sports()) || [];
      const lists = await Promise.all(
        sports.map((sport) =>
          api
            .leaguesForSport(sport.sportId)
            .then((list) => (list || []).map((l) => ({ ...l, sportName: sport.name })))
            .catch(() => []),
        ),
      );
      return lists.flat().sort((a, b) => compareText(a.name, b.name));
    })().catch((err) => {
      allLeagues = null;
      throw err;
    });
  }
  return allLeagues;
}

export async function resolveDefaultLeague() {
  const list = await leagues();
  if (leagueId && list.some((l) => l.leagueId === leagueId)) return leagueId;
  if (list.length === 1) {
    setCurrentLeague(list[0].leagueId);
    return list[0].leagueId;
  }
  return null;
}

// Memoised per-league bundle of the data shared by most views.
export function leagueContext(id) {
  let ctx = leagueData.get(id);
  if (ctx) return ctx;
  const memo = (fn) => {
    let p;
    return () => {
      if (!p) {
        p = fn().catch((err) => {
          p = null;
          throw err;
        });
      }
      return p;
    };
  };
  ctx = {
    id,
    league: memo(async () => {
      const league = await api.league(id);
      if (!league) throw Object.assign(new Error("We couldn't find that league."), { kind: 'not-found' });
      registerLeague(league);
      return league;
    }),
    clubs: memo(async () => {
      await ctx.league().catch(() => null);
      const clubs = (await api.leagueClubs(id)) || [];
      clubs.forEach(registerClub);
      return clubs.sort((a, b) => compareText(a.name, b.name));
    }),
    // The league club list omits "based in" details, so fill them in from each club record.
    clubDetails: memo(async () => {
      const clubs = await ctx.clubs();
      const details = await Promise.all(clubs.map((c) => api.club(c.clubId).catch(() => null)));
      return clubs.map((c, i) => (details[i] ? { ...c, ...details[i], colourScheme: c.colourScheme } : c));
    }),
    divisions: memo(async () => (await api.divisions(id)) || []),
    divisionClubs: memo(async () => (await api.divisionClubs(id)) || []),
    fixtures: memo(async () => {
      await ctx.clubs().catch(() => null);
      return (await api.leagueFixtures(id)) || [];
    }),
    venues: memo(async () => {
      const [venues, all] = await Promise.all([api.leagueVenues(id), api.venues().catch(() => [])]);
      const byId = new Map((all || []).map((v) => [v.id, v]));
      return (venues || []).map((v) => ({ ...byId.get(v.id), ...v, postcode: v.postcode || byId.get(v.id)?.postcode || null, address: v.address || byId.get(v.id)?.address || null }));
    }),
    attrMap: memo(async () => {
      const rows = (await api.leagueFixtureAttributes(id)) || [];
      const map = new Map();
      for (const row of rows) {
        if (!row.attributeValue) continue;
        if (!map.has(row.fixtureId)) map.set(row.fixtureId, []);
        map.get(row.fixtureId).push(row);
      }
      return map;
    }),
  };
  leagueData.set(id, ctx);
  return ctx;
}

export function defaultColour(league) {
  return league?.colourScheme?.headerBackColour?.toLowerCase() || null;
}
