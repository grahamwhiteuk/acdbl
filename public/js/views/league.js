// League-level pages: overview, tables, fixtures, clubs, rankings, venues, about.

import { h, htmlToText, icon, sanitizeHtml } from '../lib/dom.js';
import {
  api,
  byDateAsc,
  clubShort,
  currentSeasonLabel,
  archiveSeasonLabel,
  fixtureState,
  groupDivisionsByFormat,
  notFound,
  pointsRace,
  ROLE_NAMES,
  splitFixtures,
  teamLabel,
} from '../lib/data.js';
import { defaultColour, leagueContext, setCurrentLeague } from '../lib/context.js';
import { compareText, formatDate, formatDayShort, formatNumber, formatPercent, formatPoints, formatTime, normalise, parseDate, plural, startOfDay } from '../lib/format.js';
import { follows } from '../lib/store.js';
import { downloadFile, fixturesToIcs, safeFilename } from '../lib/ics.js';
import { rerender, setQuery } from '../router.js';
import { fixtureCard, pagedFixtureList } from '../components/fixtures.js';
import { standingsTable } from '../components/table.js';
import { inlineBar, lineChart } from '../components/charts.js';
import {
  abbrHeader,
  chipGroup,
  clubCrest,
  deferred,
  emptyState,
  followStar,
  pageHead,
  searchField,
  section,
  segmented,
  select,
  skeleton,
  statTile,
  teamChip,
  teamCrest,
  toast,
  toggleSwitch,
} from '../components/ui.js';

async function base(leagueId) {
  const ctx = leagueContext(leagueId);
  const league = await ctx.league().catch((err) => {
    if (err.kind === 'not-found') throw notFound("We couldn't find that league.");
    throw err;
  });
  if (!league) throw notFound("We couldn't find that league.");
  setCurrentLeague(leagueId);
  return { ctx, league, root: `/league/${leagueId}` };
}

const COURT_SVG = () => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 610 268');
  svg.setAttribute('class', 'hero-court');
  svg.setAttribute('aria-hidden', 'true');
  // Badminton doubles court in proportion (13.4m × 6.1m), drawn on its side.
  const lines = [
    'M2 2h606v264H2z',
    'M2 17h606M2 251h606',
    'M305 2v264',
    'M207 2v264M403 2v264',
    'M41 2v264M569 2v264',
    'M2 134h205M403 134h205',
  ];
  for (const d of lines) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
};

/* Overview ------------------------------------------------------------------ */

export async function overview({ leagueId }) {
  const { ctx, league, root } = await base(leagueId);
  const now = new Date();
  const [fixtures, clubs, divisions] = await Promise.all([ctx.fixtures(), ctx.clubs(), ctx.divisions()]);
  const def = defaultColour(league);
  const season = currentSeasonLabel();

  const played = fixtures.filter((f) => f.cardHasResult);
  const confirmed = played.filter((f) => f.confirmed);
  const { upcoming, results } = splitFixtures(fixtures, now);
  const due = results.filter((f) => fixtureState(f, now).key === 'due');
  const weekEnd = new Date(startOfDay(now).getTime() + 7 * 86_400_000);
  const thisWeek = upcoming.filter((f) => parseDate(f.dateTime) < weekEnd);
  const nextUp = thisWeek.length ? thisWeek : upcoming.slice(0, 8);
  const latest = results.filter((f) => f.cardHasResult).slice(0, 6);
  const progress = fixtures.length ? played.length / fixtures.length : 0;

  const followedFixtures = follows.size
    ? upcoming.filter((f) => follows.has(f.homeClubId) || follows.has(f.awayClubId)).slice(0, 4)
    : [];

  const hero = h(
    'section',
    { class: 'hero', 'aria-labelledby': 'hero-title' },
    COURT_SVG(),
    h('span', { class: 'hero-eyebrow' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), `${season} season · ${league.shortName || 'League'}`),
    h('h1', { class: 'hero-title', id: 'hero-title', text: league.name }),
    h(
      'p',
      { class: 'hero-text' },
      htmlToText(league.description).split(/(?<=\.)\s/).slice(0, 2).join(' ') || `${plural(clubs.length, 'club')} competing across ${plural(divisions.length, 'division')}.`,
    ),
    h(
      'div',
      { class: 'hero-actions' },
      h('a', { class: 'btn btn-primary', href: `${root}/tables` }, icon('table'), 'League tables'),
      h('a', { class: 'btn btn-ghost', href: `${root}/fixtures` }, icon('calendar'), 'Fixtures & results'),
      h('a', { class: 'btn btn-ghost', href: `${root}/clubs` }, icon('shield'), 'Find a club'),
    ),
    h(
      'div',
      { class: 'hero-stats' },
      statTile({ label: 'Clubs', value: formatNumber(clubs.length), meta: `${formatNumber(new Set(fixtures.flatMap((f) => [f.homeTeamId, f.awayTeamId])).size)} teams entered` }),
      statTile({ label: 'Divisions', value: formatNumber(divisions.length), meta: `${groupDivisionsByFormat(divisions).length} formats incl. juniors` }),
      statTile({
        label: 'Season progress',
        value: formatPercent(progress * 100),
        meta: `${formatNumber(played.length)} of ${formatNumber(fixtures.length)} matches played`,
        meter: progress,
        tip: `${formatNumber(confirmed.length)} results confirmed, ${formatNumber(played.length - confirmed.length)} awaiting confirmation`,
      }),
      statTile({ label: 'This week', value: formatNumber(thisWeek.length), meta: thisWeek.length === 1 ? 'match in the next 7 days' : 'matches in the next 7 days' }),
    ),
  );

  const followSection = follows.size
    ? section(
        { title: 'Your clubs', iconName: 'star', note: 'Next matches for the clubs you follow', link: { href: `${root}/fixtures?mine=1`, label: 'All their fixtures' } },
        followedFixtures.length
          ? h('div', { class: 'fx-cards' }, followedFixtures.map((f) => fixtureCard(f, { now, defaultColour: def })))
          : h('div', { class: 'card' }, emptyState({ title: 'No upcoming matches', text: 'The clubs you follow have no more fixtures scheduled this season.', iconName: 'calendar' })),
      )
    : null;

  const leaders = section(
    { title: 'Division leaders', iconName: 'trophy', note: 'Top of each senior table right now', link: { href: `${root}/tables`, label: 'All tables' } },
    deferred(leaderCards(ctx, divisions, def), (node) => node, { placeholder: skeleton('cards', 3) }),
  );

  const content = h(
    'div',
    { class: 'layout-split' },
    h(
      'div',
      { class: 'stack', style: { gap: '28px' } },
      section(
        {
          title: thisWeek.length ? 'This week' : 'Coming up',
          iconName: 'calendar',
          note: thisWeek.length ? `${plural(thisWeek.length, 'match', 'matches')} in the next 7 days` : 'The next scheduled matches',
          link: { href: `${root}/fixtures`, label: 'Full fixture list' },
        },
        nextUp.length
          ? pagedFixtureList(nextUp, { now, pageSize: 12, defaultColour: def })
          : h('div', { class: 'card' }, emptyState({ title: 'No upcoming fixtures', text: 'There are no more matches scheduled this season.', iconName: 'calendar' })),
      ),
      leaders,
    ),
    h(
      'div',
      { class: 'stack', style: { gap: '28px' } },
      section(
        { title: 'Latest results', iconName: 'check-circle', link: { href: `${root}/fixtures?show=results`, label: 'All results' } },
        latest.length ? h('div', { class: 'fx-cards', style: { 'grid-template-columns': '1fr' } }, latest.map((f) => fixtureCard(f, { now, defaultColour: def }))) : h('div', { class: 'card' }, emptyState({ title: 'No results yet', text: 'Scores will appear here as soon as clubs enter them.', iconName: 'check-circle' })),
      ),
      due.length
        ? section(
            { title: 'Results due', iconName: 'alert', note: 'Played, but no score entered yet' },
            h(
              'div',
              { class: 'card' },
              h(
                'ul',
                { class: 'list' },
                due.slice(0, 6).map((f) =>
                  h(
                    'li',
                    null,
                    h(
                      'a',
                      { class: 'list-item', href: `/fixture/${f.fixtureId}` },
                      h(
                        'span',
                        { class: 'list-item-main' },
                        h('span', { class: 'list-item-title', text: `${teamLabel(f.homeClubShortName, f.homeTeamName, f.matchFormatName)} v ${teamLabel(f.awayClubShortName, f.awayTeamName, f.matchFormatName)}` }),
                        h('span', { class: 'list-item-sub', text: `${f.matchFormatName} ${f.divisionName} · ${formatDayShort(parseDate(f.dateTime))}` }),
                      ),
                      icon('chevron-right', { className: 'chev' }),
                    ),
                  ),
                ),
              ),
              due.length > 6 ? h('div', { class: 'card-foot' }, h('a', { href: `${root}/fixtures?show=due`, text: `See all ${due.length} matches waiting for a score` })) : null,
            ),
          )
        : null,
      deferred(api.notes('league', leagueId), (notes) => (notes?.length ? section({ title: 'League news', iconName: 'megaphone', link: { href: `${root}/about`, label: 'More' } }, notes.slice(0, 2).map(newsCard)) : null), {
        placeholder: h('div'),
        onError: () => null,
      }),
    ),
  );

  return { title: league.shortName || league.name, node: h('div', { class: 'page' }, hero, followSection, content) };
}

async function leaderCards(ctx, divisions, def) {
  const [fixtures, divisionClubs] = await Promise.all([ctx.fixtures(), ctx.divisionClubs()]);
  const senior = divisions.filter((d) => !d.junior && d.ranking === 1);
  const tables = await Promise.all(senior.map((d) => api.table(d.divisionId).then((rows) => ({ d, rows })).catch(() => ({ d, rows: [] }))));
  const colours = teamColourMap(fixtures);
  const lookup = new Map(divisionClubs.map((r) => [`${r.divisionId}|${String(r.clubName).toLowerCase()}`, r.clubId]));
  const cards = tables
    .filter(({ rows }) => rows.length)
    .map(({ d, rows }) => {
      const [first, second] = rows;
      const clubId = lookup.get(`${d.divisionId}|${String(first.clubName).toLowerCase()}`);
      const gap = second ? first.matchPointsFor - second.matchPointsFor : null;
      const started = rows.some((r) => r.played > 0);
      return h(
        'a',
        { class: 'card card-link leader-card', href: `/league/${ctx.id}/tables?division=${d.divisionId}` },
        h('div', { class: 'leader-top' }, h('span', { class: 'leader-div', text: `${d.matchFormatName} · ${d.name}` }), h('span', { class: 'pill', text: `${rows.length} teams` })),
        h(
          'div',
          { class: 'leader-row' },
          teamChip({
            name: teamLabel(first.clubName, first.teamName, d.matchFormatName),
            sub: started ? `${plural(first.played, 'match', 'matches')} · ${first.won}W ${first.drawn}D ${first.lost}L` : 'Season not started',
            crestNode: teamCrest({ clubId: clubId || first.teamId, clubShort: first.clubName, back: colours.get(first.teamId), defaultColour: def }),
          }),
          h('span', { class: 'leader-pts' }, formatPoints(first.matchPointsFor), h('small', { text: 'pts' })),
        ),
        started && second
          ? h('p', { class: 'leader-chase', text: gap > 0 ? `${formatPoints(gap)} ${gap === 1 ? 'point' : 'points'} clear of ${teamLabel(second.clubName, second.teamName, d.matchFormatName)}` : `Level on points with ${teamLabel(second.clubName, second.teamName, d.matchFormatName)}` })
          : null,
      );
    });
  return cards.length ? h('div', { class: 'grid grid-3' }, cards) : h('div', { class: 'card' }, emptyState({ title: 'Tables are empty', text: 'Leaders will show once the first results are in.', iconName: 'trophy' }));
}

function teamColourMap(fixtures) {
  const map = new Map();
  for (const f of fixtures) {
    if (!map.has(f.homeTeamId)) map.set(f.homeTeamId, f.homeBackColour);
    if (!map.has(f.awayTeamId)) map.set(f.awayTeamId, f.awayBackColour);
  }
  return map;
}

export function newsCard(note) {
  const created = parseDate(note.created);
  return h(
    'article',
    { class: 'card news-item' },
    h('header', { class: 'news-head' }, h('h3', { class: 'news-title', text: note.title }), created ? h('time', { class: 'news-date', datetime: note.created, text: formatDate(created) }) : null),
    h('div', { class: 'news-body prose' }, sanitizeHtml(note.content)),
  );
}

/* Tables -------------------------------------------------------------------- */

export async function tables({ leagueId }, params) {
  const { ctx, league, root } = await base(leagueId);
  const archive = params.get('season') === 'previous';
  const [divisions, divisionClubs, fixtures] = await Promise.all([
    archive ? api.divisions(leagueId, true) : ctx.divisions(),
    archive ? api.divisionClubs(leagueId, true) : ctx.divisionClubs(),
    archive ? Promise.resolve([]) : ctx.fixtures(),
  ]);
  const groups = groupDivisionsByFormat(divisions);
  const def = defaultColour(league);
  const colours = teamColourMap(fixtures);

  const requestedDivision = Number(params.get('division')) || null;
  const requestedFormat = params.get('format');
  let formatId = requestedDivision ? divisions.find((d) => d.divisionId === requestedDivision)?.matchFormatId : Number(requestedFormat) || null;
  if (!groups.some((g) => g.formatId === formatId)) formatId = groups[0]?.formatId ?? null;

  const body = h('div', { class: 'stack', style: { gap: '28px' } });
  const archiveName = await archiveSeasonLabel(leagueId);
  const seasonName = archive ? archiveName : currentSeasonLabel();

  const renderFormat = (id) => {
    formatId = id;
    setQuery({ format: id, division: null });
    const group = groups.find((g) => g.formatId === id);
    if (!group) {
      body.replaceChildren(h('div', { class: 'card' }, emptyState({ title: 'No divisions', text: 'This season has no divisions set up.', iconName: 'table' })));
      return;
    }
    body.replaceChildren(
      ...group.divisions.map((d) => {
        const anchor = `division-${d.divisionId}`;
        return h(
          'section',
          { class: 'section', id: anchor, 'aria-labelledby': `${anchor}-title` },
          h(
            'div',
            { class: 'section-head' },
            h('h2', { class: 'section-title', id: `${anchor}-title` }, `${group.name} · ${d.name}`),
            h('a', { class: 'section-link', href: `${root}/fixtures?division=${d.divisionId}${archive ? '&season=previous' : ''}` }, 'Fixtures', icon('arrow-right')),
          ),
          deferred(
            Promise.all([api.table(d.divisionId), archive ? api.divisionFixtures(leagueId, d.divisionId) : Promise.resolve(fixtures.filter((f) => f.divisionId === d.divisionId))]),
            ([rows, divFixtures]) => {
              const table = h(
                'div',
                { class: 'card table-card' },
                standingsTable(rows, { fixtures: divFixtures, divisionClubs: divisionClubs.filter((x) => x.divisionId === d.divisionId), formatName: group.name, defaultColour: def, teamColours: colours }),
                rows.length ? h('div', { class: 'table-legend' }, h('span', { text: 'Points are rubbers won. Ties are split on game-point difference.' }), h('span', { text: 'Hover a column heading for its meaning.' })) : null,
              );
              const raceNode = raceChart(rows, divFixtures, group.name);
              return raceNode ? [table, raceNode] : table;
            },
            { placeholder: skeleton('list', 6) },
          ),
        );
      }),
    );
  };

  const formatPicker = groups.length
    ? chipGroup({
        label: 'Match format',
        options: groups.map((g) => ({ value: g.formatId, label: g.name, tip: `${plural(g.divisions.length, 'division')}${g.junior ? ' · junior' : ''}` })),
        value: formatId,
        onChange: renderFormat,
      })
    : null;

  const seasonPicker = segmented({
    label: 'Season',
    value: archive ? 'previous' : 'current',
    options: [
      { value: 'current', label: currentSeasonLabel(), tip: 'This season' },
      { value: 'previous', label: archiveName || 'Archive', iconName: 'history', tip: 'Final tables from the archived season' },
    ],
    onChange: (v) => {
      const url = new URL(location.href);
      url.search = v === 'previous' ? '?season=previous' : '';
      history.replaceState(history.state, '', url);
      rerender();
    },
  });

  renderFormat(formatId);
  if (requestedDivision) requestAnimationFrame(() => document.getElementById(`division-${requestedDivision}`)?.scrollIntoView());

  return {
    title: `Tables · ${league.shortName || league.name}`,
    node: h(
      'div',
      { class: 'page' },
      pageHead({ eyebrow: `${league.shortName || 'League'} · ${seasonName || ''} season`, title: 'League tables', sub: archive ? `Final standings from the ${archiveName || 'archived'} season.` : 'Live standings, updated as clubs enter their scores. Pick a format to see its divisions.' }),
      h('div', { class: 'filters filters-sticky' }, seasonPicker, formatPicker),
      body,
    ),
  };
}

function raceChart(rows, fixtures, formatName) {
  const played = fixtures.filter((f) => f.cardHasResult);
  if (!rows.length || new Set(played.map((f) => f.dateTime.slice(0, 10))).size < 2) return null;
  // Colour by the team's fixed slot (sorted by team id) so it survives reordering.
  const ids = [...rows].map((r) => r.teamId).sort((a, b) => a - b);
  const slot = new Map(ids.map((id, i) => [id, i]));
  const top = rows.slice(0, Math.min(rows.length, 8));
  const race = pointsRace(fixtures, top.map((r) => r.teamId));
  const series = top.map((r) => ({ id: r.teamId, label: teamLabel(r.clubName, r.teamName, formatName), slot: slot.get(r.teamId) % 8, values: race.values.get(r.teamId) }));
  return h(
    'details',
    { class: 'card reveal', style: { 'border-top': '1px solid var(--border)' } },
    h('summary', null, h('span', { class: 'inline-icon' }, icon('chart'), 'Points race'), icon('chevron-down')),
    h('div', { class: 'reveal-body' }, lineChart({ series, dates: race.dates, ariaLabel: `Cumulative points by match day for ${series.map((x) => x.label).join(', ')}` })),
  );
}

/* Fixtures ------------------------------------------------------------------ */

export async function fixturesPage({ leagueId }, params) {
  const { ctx, league, root } = await base(leagueId);
  const archive = params.get('season') === 'previous';
  const now = new Date();
  const [divisions, clubs, attrMap] = await Promise.all([archive ? api.divisions(leagueId, true) : ctx.divisions(), ctx.clubs(), ctx.attrMap().catch(() => new Map())]);
  let all;
  if (archive) {
    const lists = await Promise.all(divisions.map((d) => api.divisionFixtures(leagueId, d.divisionId).catch(() => [])));
    all = lists.flat();
  } else {
    all = await ctx.fixtures();
  }
  const def = defaultColour(league);
  const archiveName = await archiveSeasonLabel(leagueId);

  const state = {
    show: ['upcoming', 'results', 'due', 'all'].includes(params.get('show')) ? params.get('show') : 'upcoming',
    division: Number(params.get('division')) || null,
    club: Number(params.get('club')) || null,
    q: params.get('q') || '',
    mine: params.get('mine') === '1',
  };
  if (archive && state.show === 'upcoming') state.show = 'all';
  if (state.division && !divisions.some((d) => d.divisionId === state.division)) state.division = null;

  const listSlot = h('div');
  const countSlot = h('p', { class: 'section-note', 'aria-live': 'polite' });

  const filtered = () => {
    const needle = normalise(state.q.trim());
    return all.filter((f) => {
      if (state.division && f.divisionId !== state.division) return false;
      if (state.club && f.homeClubId !== state.club && f.awayClubId !== state.club) return false;
      if (state.mine && !follows.has(f.homeClubId) && !follows.has(f.awayClubId)) return false;
      if (needle) {
        const hay = normalise(`${f.homeClubName} ${f.homeClubShortName} ${f.homeTeamName} ${f.awayClubName} ${f.awayClubShortName} ${f.awayTeamName} ${f.venueName} ${f.matchFormatName} ${f.divisionName}`);
        if (!needle.split(/\s+/).every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  };

  const counts = { upcoming: 0, results: 0, due: 0, all: 0 };
  const segButtons = {};

  const render = () => {
    setQuery({ show: state.show === (archive ? 'all' : 'upcoming') ? null : state.show, division: state.division, club: state.club, q: state.q || null, mine: state.mine ? 1 : null });
    const base = filtered();
    const split = splitFixtures(base, now);
    counts.upcoming = split.upcoming.length;
    counts.results = split.results.filter((f) => f.cardHasResult).length;
    counts.due = split.results.filter((f) => !f.cardHasResult).length;
    counts.all = base.length;
    for (const [k, el] of Object.entries(segButtons)) el.textContent = String(counts[k]);

    let list;
    if (state.show === 'upcoming') list = split.upcoming;
    else if (state.show === 'results') list = split.results.filter((f) => f.cardHasResult);
    else if (state.show === 'due') list = split.results.filter((f) => !f.cardHasResult);
    else list = [...base].sort(byDateAsc);

    countSlot.textContent = `Showing ${plural(list.length, 'match', 'matches')}`;
    const emptyNode = h(
      'div',
      { class: 'card' },
      emptyState({
        title: 'No matches found',
        text: state.q || state.division || state.club || state.mine ? 'Try clearing a filter or searching for something else.' : 'There is nothing to show here yet.',
        iconName: 'filter',
        action: state.q || state.division || state.club || state.mine ? h('button', { type: 'button', class: 'btn', onclick: clearAll, text: 'Clear filters' }) : null,
      }),
    );
    listSlot.replaceChildren(pagedFixtureList(list, { now, pageSize: 40, emptyNode, attrMap, defaultColour: def, showDivision: !state.division }));
  };

  const clearAll = () => {
    setQuery({ q: null, division: null, club: null, mine: null });
    rerender();
  };

  const showOptions = (archive ? ['all', 'results', 'due'] : ['upcoming', 'results', 'due', 'all']).map((value) => ({
    value,
    label: { upcoming: 'Upcoming', results: 'Results', due: 'Result due', all: 'All' }[value],
    tip: { upcoming: 'Matches still to be played', results: 'Matches with a score (latest first)', due: 'Played but waiting for a score', all: 'Every match, in date order' }[value],
  }));
  const seg = segmented({
    label: 'Show',
    value: state.show,
    options: showOptions.map((o) => ({ ...o, count: 0 })),
    onChange: (v) => {
      state.show = v;
      render();
    },
  });
  seg.querySelectorAll('.seg-btn').forEach((btn) => {
    segButtons[btn.dataset.value] = btn.querySelector('.seg-count');
  });

  const groups = groupDivisionsByFormat(divisions);
  const divisionSelect = select({
    label: 'Division',
    value: state.division || '',
    options: [{ value: '', label: 'All divisions' }, ...groups.map((g) => ({ group: g.name, options: g.divisions.map((d) => ({ value: d.divisionId, label: `${g.name} · ${d.name}` })) }))],
    onChange: (v) => {
      state.division = Number(v) || null;
      render();
    },
  });

  const clubIdsInFixtures = new Set(all.flatMap((f) => [f.homeClubId, f.awayClubId]));
  const clubSelect = select({
    label: 'Club',
    value: state.club || '',
    options: [{ value: '', label: 'All clubs' }, ...clubs.filter((c) => clubIdsInFixtures.has(c.clubId)).map((c) => ({ value: c.clubId, label: clubShort(c.name) }))],
    onChange: (v) => {
      state.club = Number(v) || null;
      render();
    },
  });

  const search = searchField({
    value: state.q,
    placeholder: 'Filter by team, club or venue',
    onInput: (v) => {
      state.q = v;
      render();
    },
  });

  const mineToggle = follows.size
    ? toggleSwitch({
        label: 'My clubs only',
        checked: state.mine,
        tip: 'Only show matches involving clubs you follow',
        onChange: (v) => {
          state.mine = v;
          render();
        },
      })
    : null;

  const calendarBtn = archive
    ? null
    : h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm',
          'data-tip': 'Download the matches currently shown as a calendar file you can import into Google, Apple or Outlook calendars',
          onclick: () => {
            const list = splitFixtures(filtered(), now).upcoming;
            if (!list.length) {
              toast('There are no upcoming matches to export', 'info');
              return;
            }
            const club = clubs.find((c) => c.clubId === state.club);
            const name = club ? `${clubShort(club.name)} fixtures` : `${league.shortName || 'League'} fixtures`;
            downloadFile(`${safeFilename(name)}.ics`, fixturesToIcs(list, { calendarName: name }), 'text/calendar;charset=utf-8');
            toast(`Calendar file with ${plural(list.length, 'match', 'matches')} downloaded`, 'calendar-plus');
          },
        },
        icon('calendar-plus'),
        'Add to calendar',
      );

  render();

  return {
    title: `Fixtures · ${league.shortName || league.name}`,
    node: h(
      'div',
      { class: 'page' },
      pageHead({
        eyebrow: `${league.shortName || 'League'} · ${archive ? archiveName || 'Archived' : currentSeasonLabel()} season`,
        title: 'Fixtures & results',
        sub: archive ? `Matches from the ${archiveName || 'archived'} season.` : 'Every match this season. Filter by division, club or team, and add the ones you care about to your calendar.',
        actions: [
          archive ? h('a', { class: 'btn btn-sm', href: `${root}/fixtures`, text: 'Back to this season' }) : h('a', { class: 'btn btn-sm btn-ghost', href: `${root}/fixtures?season=previous`, 'data-tip': 'Browse matches from the archived season' }, icon('history'), archiveName || 'Archive'),
          calendarBtn,
        ],
      }),
      h('div', { class: 'filters filters-sticky' }, seg, divisionSelect, clubSelect, search, mineToggle),
      h('div', { class: 'stack' }, countSlot, listSlot),
    ),
  };
}

/* Clubs ----------------------------------------------------------------------- */

export async function clubsPage({ leagueId }, params) {
  const { ctx, league } = await base(leagueId);
  const [clubs, divisionClubs, divisions] = await Promise.all([ctx.clubDetails().catch(() => ctx.clubs()), ctx.divisionClubs(), ctx.divisions()]);
  const formatsByClub = new Map();
  const formatName = new Map(divisions.map((d) => [d.matchFormatId, { name: d.matchFormatName, short: d.matchFormatShortName, junior: d.junior }]));
  const teamsByClub = new Map();
  for (const row of divisionClubs) {
    if (!formatsByClub.has(row.clubId)) formatsByClub.set(row.clubId, new Set());
    formatsByClub.get(row.clubId).add(row.matchFormatId);
    teamsByClub.set(row.clubId, (teamsByClub.get(row.clubId) || 0) + 1);
  }

  const state = { q: params.get('q') || '', kind: params.get('kind') || 'all', sort: params.get('sort') || 'name' };
  const grid = h('div', { class: 'grid grid-3' });
  const note = h('p', { class: 'section-note', 'aria-live': 'polite' });

  const isJunior = (c) => {
    if (/junior|\bj\b/i.test(c.name)) return true;
    const ids = [...(formatsByClub.get(c.clubId) || [])];
    return ids.length > 0 && ids.every((id) => formatName.get(id)?.junior);
  };
  const town = (c) => /based in ([^,]+)/i.exec(c.basedIn || '')?.[1] || '';
  const night = (c) => /playing on (\w+)/i.exec(c.basedIn || '')?.[1] || '';

  const render = () => {
    setQuery({ q: state.q || null, kind: state.kind === 'all' ? null : state.kind, sort: state.sort === 'name' ? null : state.sort });
    const needle = normalise(state.q.trim());
    let list = clubs.filter((c) => {
      if (state.kind === 'junior' && !isJunior(c)) return false;
      if (state.kind === 'adult' && isJunior(c)) return false;
      if (state.kind === 'following' && !follows.has(c.clubId)) return false;
      if (needle && !normalise(`${c.name} ${c.shortName || ''} ${c.basedIn || ''}`).includes(needle)) return false;
      return true;
    });
    if (state.sort === 'town') list = [...list].sort((a, b) => compareText(town(a) || 'zzz', town(b) || 'zzz') || compareText(a.name, b.name));
    if (state.sort === 'teams') list = [...list].sort((a, b) => (teamsByClub.get(b.clubId) || 0) - (teamsByClub.get(a.clubId) || 0) || compareText(a.name, b.name));
    note.textContent = `${plural(list.length, 'club')}`;
    grid.replaceChildren(
      ...(list.length
        ? list.map((c) => clubCard(c, { formats: [...(formatsByClub.get(c.clubId) || [])].map((id) => formatName.get(id)).filter(Boolean), teams: teamsByClub.get(c.clubId) || 0, town: town(c), night: night(c) }))
        : [h('div', { class: 'card', style: { 'grid-column': '1 / -1' } }, emptyState({ title: 'No clubs match', text: state.kind === 'following' ? 'Tap the star on any club page to follow it.' : 'Try a different name or town.', iconName: 'shield' }))]),
    );
  };

  render();
  // Re-render when a follow changes; drop the listener as soon as this page is gone.
  const unsubscribe = follows.subscribe(() => (grid.isConnected ? render() : unsubscribe()));
  window.addEventListener('courtside:navigate', unsubscribe, { once: true });

  return {
    title: `Clubs · ${league.shortName || league.name}`,
    node: h(
      'div',
      { class: 'page' },
      pageHead({ eyebrow: league.shortName || 'League', title: 'Clubs', sub: `${plural(clubs.length, 'club')} play in the ${league.name}. Find one near you, see when they play and follow your favourites.` }),
      h(
        'div',
        { class: 'filters filters-sticky' },
        searchField({
          value: state.q,
          placeholder: 'Search by club name or town',
          onInput: (v) => {
            state.q = v;
            render();
          },
        }),
        segmented({
          label: 'Type of club',
          value: state.kind,
          options: [
            { value: 'all', label: 'All' },
            { value: 'adult', label: 'Adult' },
            { value: 'junior', label: 'Junior' },
            ...(follows.size ? [{ value: 'following', label: 'Following', iconName: 'star' }] : []),
          ],
          onChange: (v) => {
            state.kind = v;
            render();
          },
        }),
        select({
          label: 'Sort clubs',
          value: state.sort,
          options: [
            { value: 'name', label: 'Sort: A–Z' },
            { value: 'town', label: 'Sort: by town' },
            { value: 'teams', label: 'Sort: most teams' },
          ],
          onChange: (v) => {
            state.sort = v;
            render();
          },
        }),
      ),
      note,
      grid,
    ),
  };
}

function clubCard(c, { formats, teams, town, night }) {
  return h(
    'a',
    { class: 'card card-link club-card', href: `/club/${c.clubId}` },
    h(
      'div',
      { class: 'club-card-head' },
      clubCrest(c.clubId, c.shortName || clubShort(c.name), { size: 'lg' }),
      h('div', null, h('h2', { class: 'club-card-name' }, c.name, follows.has(c.clubId) ? [' ', followStar()] : null)),
    ),
    h(
      'div',
      { class: 'club-card-meta' },
      town ? h('span', null, icon('pin'), town) : null,
      night ? h('span', null, icon('clock'), `${night}`) : null,
      h('span', null, icon('users'), teams ? plural(teams, 'team') : 'No teams this season'),
    ),
    formats.length ? h('div', { class: 'club-card-formats' }, [...new Map(formats.map((f) => [f.name, f])).values()].map((f) => h('span', { class: 'pill', text: f.name }))) : null,
  );
}

/* Rankings ----------------------------------------------------------------------- */

export async function rankingsPage({ leagueId }, params) {
  const { ctx, league } = await base(leagueId);
  const archive = params.get('season') === 'previous';
  const formats = (await (archive ? api.divisions(leagueId, true) : ctx.divisions())).filter((d) => !d.junior);
  const groups = groupDivisionsByFormat(formats);
  let formatId = Number(params.get('format')) || groups[0]?.formatId;
  if (!groups.some((g) => g.formatId === formatId)) formatId = groups[0]?.formatId;
  const state = { kind: params.get('view') === 'pairs' ? 'pairs' : 'players', division: params.get('division') || 'all', q: '' };
  const body = h('div', { class: 'stack', style: { gap: '20px' } });
  const fixturesPromise = archive ? Promise.resolve([]) : ctx.fixtures();
  const archiveName = await archiveSeasonLabel(leagueId);

  const renderFormat = async (id) => {
    formatId = id;
    setQuery({ format: id, view: state.kind === 'pairs' ? 'pairs' : null, division: state.division === 'all' ? null : state.division });
    const group = groups.find((g) => g.formatId === id);
    body.replaceChildren(skeleton('list', 8));
    try {
      const [stats, fixtures] = await Promise.all([api.formatStats(id), fixturesPromise]);
      if (formatId !== id || !body.isConnected) return;
      body.replaceChildren(rankingsBody(stats, group, state, fixtures));
    } catch (err) {
      console.error(err);
      if (formatId === id) body.replaceChildren(h('div', { class: 'card' }, emptyState({ title: 'Rankings unavailable', text: err.message, iconName: 'alert' })));
    }
  };

  const formatPicker = chipGroup({
    label: 'Match format',
    value: formatId,
    options: groups.map((g) => ({ value: g.formatId, label: g.name })),
    onChange: (v) => {
      state.division = 'all';
      renderFormat(v);
    },
  });

  const kindPicker = segmented({
    label: 'Show',
    value: state.kind,
    options: [
      { value: 'players', label: 'Players', iconName: 'user' },
      { value: 'pairs', label: 'Pairs', iconName: 'users' },
    ],
    onChange: (v) => {
      state.kind = v;
      renderFormat(formatId);
    },
  });

  if (formatId) renderFormat(formatId);
  else body.replaceChildren(h('div', { class: 'card' }, emptyState({ title: 'No rankings yet', text: 'Rankings appear once matches have been played.', iconName: 'chart' })));

  return {
    title: `Player rankings · ${league.shortName || league.name}`,
    node: h(
      'div',
      { class: 'page' },
      pageHead({
        eyebrow: `${league.shortName || 'League'} · ${archive ? archiveName || 'Archived' : currentSeasonLabel()} season`,
        title: 'Player rankings',
        sub: 'Who’s winning the most rubbers? Rankings are by percentage of games won, for players who have played enough to qualify.',
        actions: archive
          ? h('a', { class: 'btn btn-sm', href: `/league/${leagueId}/rankings`, text: 'Back to this season' })
          : h('a', { class: 'btn btn-sm btn-ghost', href: `/league/${leagueId}/rankings?season=previous`, 'data-tip': 'Rankings from the archived season' }, icon('history'), archiveName || 'Archive'),
      }),
      h('div', { class: 'filters filters-sticky' }, kindPicker, formatPicker),
      body,
    ),
  };
}

function rankingsBody(stats, group, state, fixtures) {
  const rowsAll = (state.kind === 'pairs' ? stats?.pairs : stats?.players) || [];
  if (!rowsAll.length) {
    return h('div', { class: 'card' }, emptyState({ title: 'No rankings yet', text: `Nobody has played in ${group?.name || 'this format'} yet this season.`, iconName: 'chart' }));
  }
  const divisionsHere = [...new Map(rowsAll.map((r) => [r.divisionName, r.divisionId])).entries()].sort((a, b) => compareText(a[0], b[0]));
  const clubIdByTeam = new Map();
  for (const f of fixtures) {
    clubIdByTeam.set(f.homeTeamId, f.homeClubId);
    clubIdByTeam.set(f.awayTeamId, f.awayClubId);
  }

  const tableSlot = h('div');
  const podiumSlot = h('div');
  const note = h('p', { class: 'section-note', 'aria-live': 'polite' });

  const render = () => {
    setQuery({ division: state.division === 'all' ? null : state.division });
    const needle = normalise(state.q.trim());
    let rows = rowsAll.filter((r) => state.division === 'all' || String(r.divisionId) === String(state.division));
    rows = [...rows].sort((a, b) => (a.ranking ?? 1e9) - (b.ranking ?? 1e9) || b.percentage - a.percentage || b.setsPlayed - a.setsPlayed);
    // Within a division filter, re-number the ranked rows.
    let pos = 0;
    const ranked = rows.map((r) => ({ ...r, pos: r.ranking != null ? ++pos : null }));
    const visible = needle ? ranked.filter((r) => normalise(`${r.pairName || r.personName} ${r.teamName}`).includes(needle)) : ranked;
    note.textContent = `${plural(ranked.filter((r) => r.pos).length, state.kind === 'pairs' ? 'ranked pair' : 'ranked player')} · ${ranked.filter((r) => !r.pos).length} not yet qualified`;

    const top = ranked.filter((r) => r.pos).slice(0, 3);
    podiumSlot.replaceChildren(
      top.length && !needle
        ? h(
            'div',
            { class: 'podium' },
            top.map((r, i) =>
              h(
                'div',
                { class: ['card podium-card', `p${i + 1}`] },
                h('span', { class: 'podium-rank', text: String(r.pos) }),
                h('div', { class: 'podium-main' }, h('span', { class: 'podium-name' }, nameNode(r, clubIdByTeam)), h('span', { class: 'podium-sub', text: `${r.teamName.trim()} · ${r.divisionName}` })),
                h('div', { class: 'podium-value' }, h('strong', { text: formatPercent(r.percentage) }), h('span', { text: `${r.gamesWon}/${r.gamesPlayed} games` })),
              ),
            ),
          )
        : '',
    );

    const maxPct = 100;
    tableSlot.replaceChildren(
      h(
        'div',
        { class: 'card table-card' },
        h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            { class: 'data' },
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                h('th', { scope: 'col', class: 'pos', 'data-tip': 'Ranking' }, '#'),
                h('th', { scope: 'col', text: state.kind === 'pairs' ? 'Pair' : 'Player' }),
                h('th', { scope: 'col', class: 'col-opt', text: 'Team' }),
                abbrHeader('Rubbers', 'Rubbers (sets) won – drawn – lost', { className: 'col-opt' }),
                abbrHeader('Games', 'Games won of games played'),
                abbrHeader('Pts ±', 'Rally points won minus points lost', { className: 'col-wide' }),
                abbrHeader('Win %', 'Percentage of games won'),
              ),
            ),
            h(
              'tbody',
              null,
              visible.length
                ? visible.map((r) => {
                    const diff = r.pointsWon - r.pointsLost;
                    return h(
                      'tr',
                      { class: [!r.pos && 'is-unranked'] },
                      h('td', { class: 'pos', 'data-tip': r.pos ? null : 'Not enough matches played to be ranked yet' }, r.pos ? h('span', { class: 'pos-num', text: String(r.pos) }) : '–'),
                      h('td', { class: 'team-cell' }, h('span', { class: 'team' }, h('span', { class: 'team-text' }, h('span', { class: 'team-name' }, nameNode(r, clubIdByTeam)), h('span', { class: 'team-sub', text: `${r.teamName.trim()} · ${r.divisionName}` })))),
                      h('td', { class: 'col-opt muted', text: r.teamName.trim() }),
                      h('td', { class: 'num col-opt', text: `${r.setsWon}–${r.setsDrawn}–${r.setsLost}` }),
                      h('td', { class: 'num', text: `${r.gamesWon}/${r.gamesPlayed}` }),
                      h('td', { class: ['num col-wide', diff > 0 && 'diff-pos', diff < 0 && 'diff-neg'], text: (diff > 0 ? '+' : diff < 0 ? '−' : '') + formatNumber(Math.abs(diff)) }),
                      h('td', { class: 'num' }, inlineBar(r.percentage, maxPct, formatPercent(r.percentage))),
                    );
                  })
                : h('tr', null, h('td', { colspan: '7' }, emptyState({ title: 'No matches', text: 'Nobody matches that search.', iconName: 'search' }))),
            ),
          ),
        ),
        h('div', { class: 'table-legend' }, h('span', { text: 'Unranked rows have not played enough to qualify yet.' }), h('span', { text: 'Ranking order comes from the league.' })),
      ),
    );
  };

  const controls = h(
    'div',
    { class: 'filters' },
    divisionsHere.length > 1
      ? select({
          label: 'Division',
          value: state.division,
          options: [{ value: 'all', label: `All ${group?.name || ''} divisions` }, ...divisionsHere.map(([name, id]) => ({ value: id, label: name }))],
          onChange: (v) => {
            state.division = v;
            render();
          },
        })
      : null,
    searchField({
      value: state.q,
      placeholder: state.kind === 'pairs' ? 'Find a pair' : 'Find a player',
      onInput: (v) => {
        state.q = v;
        render();
      },
    }),
    note,
  );

  render();
  return h('div', { class: 'stack', style: { gap: '18px' } }, podiumSlot, controls, tableSlot);
}

function nameNode(r, clubIdByTeam) {
  if (r.pairName) return r.pairName;
  const clubId = clubIdByTeam.get(r.teamId);
  if (clubId && r.personId) return h('a', { href: `/club/${clubId}/player/${r.personId}`, text: r.personName });
  return r.personName || 'Unknown player';
}

/* Venues ------------------------------------------------------------------------ */

export async function venuesPage({ leagueId }) {
  const { ctx, league } = await base(leagueId);
  const [venues, fixtures] = await Promise.all([ctx.venues(), ctx.fixtures()]);
  const now = new Date();
  const upcomingByVenue = new Map();
  for (const f of splitFixtures(fixtures, now).upcoming) {
    if (!upcomingByVenue.has(f.venueId)) upcomingByVenue.set(f.venueId, []);
    upcomingByVenue.get(f.venueId).push(f);
  }
  const state = { q: '', town: 'all' };
  const towns = [...new Set(venues.map((v) => v.town).filter(Boolean))].sort(compareText);
  const grid = h('div', { class: 'grid grid-2' });
  const note = h('p', { class: 'section-note', 'aria-live': 'polite' });

  const render = () => {
    const needle = normalise(state.q.trim());
    const list = venues
      .filter((v) => (state.town === 'all' || v.town === state.town) && (!needle || normalise(`${v.name} ${v.town || ''} ${v.postcode || ''}`).includes(needle)))
      .sort((a, b) => compareText(a.town || 'zzz', b.town || 'zzz') || compareText(a.name, b.name));
    note.textContent = plural(list.length, 'venue');
    grid.replaceChildren(
      ...(list.length ? list.map((v) => venueCard(v, leagueId, upcomingByVenue.get(v.id) || [])) : [h('div', { class: 'card', style: { 'grid-column': '1 / -1' } }, emptyState({ title: 'No venues match', text: 'Try another town or name.', iconName: 'pin' }))]),
    );
  };
  render();
  if (location.hash) requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());

  return {
    title: `Venues · ${league.shortName || league.name}`,
    node: h(
      'div',
      { class: 'page' },
      pageHead({ eyebrow: league.shortName || 'League', title: 'Venues', sub: 'Where matches are played, with maps, directions and the clubs that play there.' }),
      h(
        'div',
        { class: 'filters filters-sticky' },
        searchField({
          value: '',
          placeholder: 'Search venues, towns or postcodes',
          onInput: (v) => {
            state.q = v;
            render();
          },
        }),
        towns.length > 1
          ? select({
              label: 'Town',
              value: 'all',
              options: [{ value: 'all', label: 'All towns' }, ...towns.map((t) => ({ value: t, label: t }))],
              onChange: (v) => {
                state.town = v;
                render();
              },
            })
          : null,
        note,
      ),
      grid,
    ),
  };
}

function venueCard(v, leagueId, upcoming) {
  const next = upcoming[0];
  const details = h('details', { class: 'reveal' }, h('summary', null, 'Clubs that play here', icon('chevron-down')));
  details.addEventListener(
    'toggle',
    () => {
      if (!details.open || details.dataset.loaded) return;
      details.dataset.loaded = '1';
      details.append(
        h(
          'div',
          { class: 'reveal-body' },
          deferred(
            api.leagueVenueSessions(leagueId, v.id),
            (sessions) =>
              sessions?.length
                ? h(
                    'ul',
                    { class: 'list' },
                    sessions.map((s) =>
                      h(
                        'li',
                        null,
                        h(
                          'a',
                          { class: 'list-item', href: `/club/${s.clubId}` },
                          clubCrest(s.clubId, s.clubShortName || clubShort(s.clubName), { size: 'sm' }),
                          h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: s.clubName }), h('span', { class: 'list-item-sub', text: `${s.sessionName} · ${s.sessionTime}` })),
                          icon('chevron-right', { className: 'chev' }),
                        ),
                      ),
                    ),
                  )
                : h('p', { class: 'muted small', style: { padding: '4px 18px 10px' }, text: 'No regular club sessions listed here.' }),
            { placeholder: skeleton('list', 2) },
          ),
        ),
      );
    },
  );

  return h(
    'article',
    { class: 'card venue-card', id: `venue-${v.id}` },
    h(
      'div',
      { class: 'venue-body' },
      h('div', { class: 'cluster', style: { 'justify-content': 'space-between' } }, h('h2', { class: 'venue-name', text: v.name }), v.town ? h('span', { class: 'pill', text: v.town }) : null),
      h('dl', { class: 'kv' }, v.address ? [h('dt', null, icon('pin'), 'Address'), h('dd', { text: v.address })] : null, v.postcode ? [h('dt', null, icon('globe'), 'Postcode'), h('dd', { text: v.postcode })] : null, next ? [h('dt', null, icon('calendar'), 'Next match'), h('dd', null, h('a', { href: `/fixture/${next.fixtureId}`, text: `${formatDayShort(parseDate(next.dateTime))}, ${formatTime(parseDate(next.dateTime))}` }), h('span', { class: 'muted', text: ` · ${teamLabel(next.homeClubShortName, next.homeTeamName, next.matchFormatName)} v ${teamLabel(next.awayClubShortName, next.awayTeamName, next.matchFormatName)}` }))] : null),
      v.notes ? h('p', { class: 'venue-notes' }, h('strong', { text: 'Getting there: ' }), v.notes) : null,
      h(
        'div',
        { class: 'cluster' },
        mapLink(v.map, v.name, v.postcode),
        upcoming.length ? h('span', { class: 'muted small', text: `${plural(upcoming.length, 'match', 'matches')} still to play here` }) : null,
      ),
    ),
    details,
  );
}

export function mapLink(map, name, postcode) {
  const safe = /^https:\/\//i.test(map || '') ? map : postcode || name ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([name, postcode].filter(Boolean).join(' '))}` : null;
  return safe ? h('a', { class: 'btn btn-sm', href: safe, target: '_blank', rel: 'noopener noreferrer' }, icon('pin'), 'Open map', icon('external')) : null;
}

/* About ------------------------------------------------------------------------ */

export async function aboutPage({ leagueId }) {
  const { ctx, league, root } = await base(leagueId);
  const [notes, officers, history, attributes, divisions] = await Promise.all([
    api.notes('league', leagueId).catch(() => []),
    api.leagueOfficers(leagueId).catch(() => []),
    api.leagueHistory(leagueId).catch(() => []),
    api.leagueAttributes(leagueId).catch(() => []),
    ctx.divisions(),
  ]);
  const towns = (attributes || []).filter((t) => !/^(league|badminton)$/i.test(t));
  const groups = groupDivisionsByFormat(divisions);
  const prevLabel = await archiveSeasonLabel(leagueId);

  const description = league.description ? h('div', { class: 'card card-pad prose' }, sanitizeHtml(league.description)) : null;

  const officerList = officers?.length
    ? h(
        'div',
        { class: 'card' },
        h(
          'ul',
          { class: 'list' },
          [...officers]
            .sort((a, b) => a.roleId - b.roleId)
            .map((o) =>
              h(
                'li',
                { class: 'list-item' },
                h('span', { class: 'avatar', 'aria-hidden': 'true', text: initialsOf(o.playerName) }),
                h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: o.playerName }), h('span', { class: 'list-item-sub', text: ROLE_NAMES[o.roleId] || 'Committee' })),
              ),
            ),
        ),
      )
    : h('div', { class: 'card' }, emptyState({ title: 'No committee listed', iconName: 'users' }));

  return {
    title: `About · ${league.shortName || league.name}`,
    node: h(
      'div',
      { class: 'page' },
      pageHead({ eyebrow: league.shortName || 'League', title: `About the ${league.shortName || 'league'}`, sub: league.name }),
      h(
        'div',
        { class: 'layout-split' },
        h(
          'div',
          { class: 'stack', style: { gap: '28px' } },
          description ? section({ title: 'Welcome', iconName: 'info' }, description) : null,
          section(
            { title: 'News & notices', iconName: 'megaphone' },
            notes?.length ? notes.map(newsCard) : h('div', { class: 'card' }, emptyState({ title: 'No news right now', text: 'League announcements will appear here.', iconName: 'megaphone' })),
          ),
          section(
            { title: 'Competitions', iconName: 'trophy', note: `${plural(divisions.length, 'division')} this season` },
            h(
              'div',
              { class: 'grid grid-4' },
              groups.map((g) =>
                h(
                  'a',
                  { class: 'card card-link card-pad', href: `${root}/tables?format=${g.formatId}` },
                  h('div', { class: 'cluster', style: { 'justify-content': 'space-between' } }, h('strong', { text: g.name }), g.junior ? h('span', { class: 'pill', text: 'Junior' }) : null),
                  h('p', { class: 'muted small', text: g.divisions.map((d) => d.name).join(' · ') }),
                ),
              ),
            ),
          ),
        ),
        h(
          'div',
          { class: 'stack', style: { gap: '28px' } },
          section({ title: 'Committee', iconName: 'users' }, officerList),
          history?.length
            ? section(
                { title: 'Seasons', iconName: 'history' },
                h(
                  'div',
                  { class: 'card' },
                  h(
                    'ul',
                    { class: 'list' },
                    h('li', null, h('a', { class: 'list-item', href: `${root}/tables` }, h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: `${currentSeasonLabel()} (current)` }), h('span', { class: 'list-item-sub', text: 'Live tables' })), icon('chevron-right', { className: 'chev' }))),
                    prevLabel ? h('li', null, h('a', { class: 'list-item', href: `${root}/tables?season=previous` }, h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: prevLabel }), h('span', { class: 'list-item-sub', text: 'Final tables' })), icon('chevron-right', { className: 'chev' }))) : null,
                  ),
                  h('div', { class: 'card-foot muted', text: `On record: ${history.map((s) => s.friendlyName).join(', ')}` }),
                ),
              )
            : null,
          towns.length ? section({ title: 'Where we play', iconName: 'pin' }, h('div', { class: 'card card-pad tag-cloud' }, towns.map((t) => h('span', { class: 'pill', text: t })))) : null,
        ),
      ),
    ),
  };
}

function initialsOf(name) {
  return String(name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || '')
    .join('')
    .toUpperCase();
}

