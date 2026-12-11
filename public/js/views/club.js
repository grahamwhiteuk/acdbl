// Club and team pages.

import { h, icon, sanitizeHtml } from '../lib/dom.js';
import {
  api,
  clubColour,
  clubShort,
  notFound,
  playerHref,
  playerKey,
  playerRef,
  registerClub,
  ROLE_NAMES,
  splitFixtures,
  teamForm,
  teamLabel,
} from '../lib/data.js';
import { currentLeagueId, defaultColour, leagueContext, setCurrentLeague } from '../lib/context.js';
import { compareText, formatNumber, formatPoints, normalise, parseDate, plural, personName } from '../lib/format.js';
import { follows } from '../lib/store.js';
import { downloadFile, fixturesToIcs, safeFilename } from '../lib/ics.js';
import { apiUrl } from '../lib/api.js';
import { setQuery } from '../router.js';
import { fixtureCard, formPips, pagedFixtureList } from '../components/fixtures.js';
import { standingsTable } from '../components/table.js';
import { clubCrest, crumbs, deferred, emptyState, searchField, section, segmented, skeleton, statTile, tabs, teamCrest, toast } from '../components/ui.js';
import { mapLink, newsCard } from './league.js';

function followButton(clubId, name) {
  const btn = h('button', { type: 'button', class: 'btn' });
  const paint = () => {
    const on = follows.has(clubId);
    btn.setAttribute('aria-pressed', String(on));
    btn.replaceChildren(icon('star'), on ? 'Following' : 'Follow');
    btn.dataset.tip = on ? `Stop following ${name}` : `Follow ${name} to highlight their matches across Courtside`;
  };
  btn.addEventListener('click', () => {
    const on = follows.toggle(clubId);
    paint();
    toast(on ? `Following ${name}. Their matches are now highlighted.` : `Stopped following ${name}`, 'star');
  });
  paint();
  return btn;
}

async function leagueForClub(clubId) {
  const clubLeagues = (await api.clubLeagues(clubId).catch(() => [])) || [];
  const current = currentLeagueId();
  const league = clubLeagues.find((l) => l.leagueId === current) || clubLeagues[0] || null;
  if (league) setCurrentLeague(league.leagueId);
  return { league, clubLeagues };
}

/* Club ------------------------------------------------------------------------ */

export async function clubPage({ clubId }, params) {
  const club = await api.club(clubId).catch((err) => {
    if (err.kind === 'not-found') throw notFound("We couldn't find that club.");
    throw err;
  });
  if (!club) throw notFound("We couldn't find that club.");
  const { league } = await leagueForClub(clubId);
  const ctx = league ? leagueContext(league.leagueId) : null;
  const leagueFull = ctx ? await ctx.league().catch(() => league) : null;
  if (ctx) await ctx.clubs().catch(() => null);
  registerClub(club);

  const [teams, fixtures, sessions, officers] = await Promise.all([
    api.clubTeams(clubId).catch(() => []),
    api.clubFixtures(clubId).catch(() => []),
    api.clubSessions(clubId).catch(() => []),
    api.clubOfficers(clubId).catch(() => []),
  ]);

  const now = new Date();
  const def = defaultColour(leagueFull);
  const short = club.shortName || clubShort(club.name);
  const { upcoming, results } = splitFixtures(fixtures, now);
  const played = results.filter((f) => f.cardHasResult);
  let won = 0;
  let lost = 0;
  let drawn = 0;
  for (const f of played) {
    const home = f.homeClubId === clubId;
    const away = f.awayClubId === clubId;
    if (home && away) continue;
    const mine = home ? f.homeTeamPoints : f.awayTeamPoints;
    const theirs = home ? f.awayTeamPoints : f.homeTeamPoints;
    if (mine > theirs) won++;
    else if (mine < theirs) lost++;
    else drawn++;
  }
  const colour = clubColour(clubId);
  const basedIn = club.basedIn ? club.basedIn.charAt(0).toUpperCase() + club.basedIn.slice(1) : null;
  const website = /^https?:\/\//i.test(club.website || '') ? club.website : null;

  const identity = h(
    'header',
    { class: 'identity', style: { '--id-1': colour.bg, '--id-2': 'var(--accent)' } },
    clubCrest(clubId, short, { size: 'xl', label: `${club.name} crest` }),
    h(
      'div',
      { class: 'identity-main' },
      leagueFull ? h('p', { class: 'page-eyebrow', text: leagueFull.shortName || leagueFull.name }) : null,
      h('h1', { class: 'identity-title', text: club.name }),
      h(
        'div',
        { class: 'identity-sub' },
        basedIn ? h('span', null, icon('pin'), basedIn) : null,
        h('span', null, icon('users'), plural(teams.length, 'team')),
        website ? h('a', { href: website, target: '_blank', rel: 'noopener noreferrer' }, icon('globe'), 'Club website', icon('external')) : null,
      ),
    ),
    h(
      'div',
      { class: 'identity-actions' },
      followButton(clubId, short),
      upcoming.length
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn',
              'data-tip': 'Download every upcoming match as a calendar file',
              onclick: () => {
                downloadFile(`${safeFilename(`${short} fixtures`)}.ics`, fixturesToIcs(upcoming, { calendarName: `${short} badminton fixtures` }), 'text/calendar;charset=utf-8');
                toast(`Calendar with ${plural(upcoming.length, 'match', 'matches')} downloaded`, 'calendar-plus');
              },
            },
            icon('calendar-plus'),
            'Add to calendar',
          )
        : null,
    ),
  );

  const initialTab = ['overview', 'teams', 'fixtures', 'players'].includes(params.get('tab')) ? params.get('tab') : 'overview';
  const tabSet = tabs({
    label: `${short} sections`,
    value: initialTab,
    onChange: (v) => setQuery({ tab: v === 'overview' ? null : v }),
    items: [
      { value: 'overview', label: 'Overview', iconName: 'home', render: () => clubOverview({ club, clubId, sessions, officers, upcoming, played, def, short, now }) },
      { value: 'teams', label: 'Teams', iconName: 'users', count: teams.length, render: () => clubTeams({ teams, fixtures, clubId, short, league: leagueFull, ctx, def }) },
      { value: 'fixtures', label: 'Fixtures', iconName: 'calendar', count: fixtures.length, render: () => clubFixtures({ fixtures, teams, clubId, def, now, short }) },
      { value: 'players', label: 'Players', iconName: 'user', render: () => clubPlayers({ clubId }) },
    ],
  });

  return {
    title: club.name,
    node: h(
      'div',
      { class: 'page' },
      crumbs([...(leagueFull ? [{ label: leagueFull.shortName || 'League', href: `/league/${leagueFull.leagueId}` }, { label: 'Clubs', href: `/league/${leagueFull.leagueId}/clubs` }] : []), { label: short }]),
      identity,
      h(
        'div',
        { class: 'stats' },
        statTile({ label: 'Matches played', value: formatNumber(played.length), meta: `${formatNumber(upcoming.length)} still to play` }),
        statTile({ label: 'Won', value: formatNumber(won), meta: played.length ? `${Math.round((won / Math.max(1, won + lost + drawn)) * 100)}% of matches` : 'No results yet' }),
        statTile({ label: 'Lost', value: formatNumber(lost), meta: drawn ? `${formatNumber(drawn)} drawn` : null }),
        statTile({ label: 'Next match', value: upcoming[0] ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(parseDate(upcoming[0].dateTime)) : '–', meta: upcoming[0] ? `${upcoming[0].matchFormatName} · ${upcoming[0].venueName}` : 'None scheduled' }),
      ),
      tabSet,
    ),
  };
}

function clubOverview({ club, clubId, sessions, officers, upcoming, played, def, short, now }) {
  const about = club.description ? h('div', { class: 'card card-pad prose' }, sanitizeHtml(club.description)) : null;
  const nextFew = upcoming.slice(0, 4);
  const recent = played.slice(0, 4);

  const sessionList = sessions?.length
    ? h(
        'div',
        { class: 'card' },
        [...sessions]
          .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
          .map((s) =>
            h(
              'div',
              { class: 'session' },
              h('div', { class: 'session-day' }, h('strong', { text: (s.dayOfWeek || '').slice(0, 3) || '–' }), h('span', { text: s.sessionTime })),
              h(
                'div',
                null,
                h('div', { class: 'session-title' }, s.sessionName, s.primaryMatchSession ? h('span', { class: 'badge badge-today', 'data-tip': 'Home league matches are usually played in this session' }, icon('trophy'), 'Home matches') : null, s.isTraining ? h('span', { class: 'badge badge-neutral' }, icon('users'), 'Club night') : null),
                h('p', { class: 'session-meta' }, [s.venueName, s.venueTown].filter(Boolean).join(', '), s.formattedCourts ? h('span', { class: 'dot-sep' }, s.formattedCourts) : null),
                s.venueAddress || s.venuePostcode ? h('p', { class: 'session-meta', text: [s.venueAddress, s.venuePostcode].filter(Boolean).join(' · ') }) : null,
                h('div', { class: 'cluster', style: { 'margin-top': '8px' } }, mapLink(s.mapUrl, s.venueName, s.venuePostcode)),
              ),
            ),
          ),
      )
    : h('div', { class: 'card' }, emptyState({ title: 'No sessions listed', text: 'Contact the club for playing times.', iconName: 'clock' }));

  const officerList = officers?.length
    ? h(
        'div',
        { class: 'card' },
        h(
          'ul',
          { class: 'list' },
          mergeOfficers(officers).map((o) =>
            h('li', { class: 'list-item' }, h('span', { class: 'avatar', 'aria-hidden': 'true', text: o.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('') }), h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: o.name }), h('span', { class: 'list-item-sub', text: o.roles.join(' · ') }))),
          ),
        ),
      )
    : null;

  return h(
    'div',
    { class: 'layout-split' },
    h(
      'div',
      { class: 'stack', style: { gap: '28px' } },
      about ? section({ title: `About ${short}`, iconName: 'info' }, about) : null,
      section(
        { title: 'Coming up', iconName: 'calendar' },
        nextFew.length ? h('div', { class: 'fx-cards' }, nextFew.map((f) => fixtureCard(f, { now, defaultColour: def }))) : h('div', { class: 'card' }, emptyState({ title: 'No upcoming matches', iconName: 'calendar' })),
      ),
      section(
        { title: 'Recent results', iconName: 'check-circle' },
        recent.length ? h('div', { class: 'fx-cards' }, recent.map((f) => fixtureCard(f, { now, defaultColour: def }))) : h('div', { class: 'card' }, emptyState({ title: 'No results yet', iconName: 'check-circle' })),
      ),
      deferred(api.notes('club', clubId), (notes) => (notes?.length ? section({ title: 'Club news', iconName: 'megaphone' }, notes.map(newsCard)) : null), { placeholder: h('div'), onError: () => null }),
    ),
    h('div', { class: 'stack', style: { gap: '28px' } }, section({ title: 'When & where we play', iconName: 'clock' }, sessionList), officerList ? section({ title: 'Committee', iconName: 'users' }, officerList) : null),
  );
}

function mergeOfficers(officers) {
  const map = new Map();
  for (const o of officers) {
    const key = o.userId || o.playerName;
    if (!map.has(key)) map.set(key, { name: o.playerName, roles: [] });
    map.get(key).roles.push(ROLE_NAMES[o.roleId] || 'Committee');
  }
  return [...map.values()];
}

function clubTeams({ teams, fixtures, clubId, short, league, ctx, def }) {
  if (!teams.length) return h('div', { class: 'card' }, emptyState({ title: 'No teams this season', iconName: 'users' }));
  const byFormat = new Map();
  for (const t of teams) {
    const fmt = (t.name || '').replace(/[A-Z]$/, '').trim() || 'Teams';
    if (!byFormat.has(fmt)) byFormat.set(fmt, []);
    byFormat.get(fmt).push(t);
  }
  const positions = ctx
    ? Promise.all(
        teams.map((t) =>
          api
            .table(t.divisionId)
            .then((rows) => {
              const i = rows.findIndex((r) => r.teamId === t.teamId);
              return [t.teamId, i >= 0 ? { pos: i + 1, of: rows.length, row: rows[i] } : null];
            })
            .catch(() => [t.teamId, null]),
        ),
      ).then((pairs) => new Map(pairs))
    : Promise.resolve(new Map());

  return deferred(
    positions,
    (pos) =>
      h(
        'div',
        { class: 'grid grid-3' },
        [...teams]
          .sort((a, b) => compareText(a.name, b.name))
          .map((t) => {
            const p = pos.get(t.teamId);
            const form = teamForm(fixtures, t.teamId);
            return h(
              'a',
              { class: 'card card-link club-card', href: `/team/${t.teamId}` },
              h('div', { class: 'club-card-head' }, teamCrest({ clubId, clubShort: short, back: t.backColour, defaultColour: def, size: 'lg' }), h('div', null, h('h3', { class: 'club-card-name', text: teamLabel(short, t.name, null) }), h('p', { class: 'muted small', text: `${t.name} · ${t.divisionName}` }))),
              h('div', { class: 'club-card-meta' }, p ? h('span', null, icon('table'), `${ordinalText(p.pos)} of ${p.of}`) : null, p?.row ? h('span', null, icon('trophy'), `${formatPoints(p.row.matchPointsFor)} ${p.row.matchPointsFor === 1 ? 'pt' : 'pts'}`) : null, p?.row ? h('span', null, `P${p.row.played} W${p.row.won} L${p.row.lost}`) : null),
              h('div', { class: 'club-card-formats' }, formPips(form)),
            );
          }),
      ),
    { placeholder: skeleton('cards', Math.min(6, teams.length)) },
  );
}

function ordinalText(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function clubFixtures({ fixtures, teams, clubId, def, now, short }) {
  const state = { show: 'upcoming', team: 'all' };
  const slot = h('div');
  const highlight = new Set([clubId]);
  const render = () => {
    const list = fixtures.filter((f) => state.team === 'all' || f.homeTeamId === Number(state.team) || f.awayTeamId === Number(state.team));
    const split = splitFixtures(list, now);
    const items = state.show === 'upcoming' ? split.upcoming : split.results;
    slot.replaceChildren(
      pagedFixtureList(items, {
        now,
        pageSize: 30,
        defaultColour: def,
        highlightClubIds: highlight,
        emptyNode: h('div', { class: 'card' }, emptyState({ title: state.show === 'upcoming' ? 'No upcoming matches' : 'No results yet', iconName: 'calendar' })),
      }),
    );
  };
  render();
  const exportLink = h('a', { class: 'btn btn-sm btn-ghost', href: apiUrl(`fixture/exportacdbl/${clubId}`), download: `${safeFilename(short)}-fixtures.csv`, 'data-tip': 'Download the full fixture list as a spreadsheet (CSV)' }, icon('download'), 'Spreadsheet');
  return h(
    'div',
    { class: 'stack', style: { gap: '16px' } },
    h(
      'div',
      { class: 'filters' },
      segmented({
        label: 'Show',
        value: 'upcoming',
        options: [
          { value: 'upcoming', label: 'Upcoming' },
          { value: 'results', label: 'Results' },
        ],
        onChange: (v) => {
          state.show = v;
          render();
        },
      }),
      teams.length > 1
        ? h(
            'select',
            {
              class: 'select',
              'aria-label': 'Team',
              onchange: (e) => {
                state.team = e.target.value;
                render();
              },
            },
            h('option', { value: 'all', text: 'All teams' }),
            [...teams].sort((a, b) => compareText(a.name, b.name)).map((t) => h('option', { value: String(t.teamId), text: t.name })),
          )
        : null,
      exportLink,
    ),
    slot,
  );
}

function clubPlayers({ clubId }) {
  return deferred(
    api.clubPlayers(clubId),
    (players) => {
      if (!players?.length) return h('div', { class: 'card' }, emptyState({ title: 'No registered players', iconName: 'user' }));
      const listSlot = h('div', { class: 'card' });
      const note = h('p', { class: 'section-note', 'aria-live': 'polite' });
      const sorted = [...players].sort((a, b) => compareText(a.familyName, b.familyName) || compareText(a.givenNames, b.givenNames));
      const render = (q) => {
        const needle = normalise(q.trim());
        const list = needle ? sorted.filter((p) => normalise(personName(p)).includes(needle)) : sorted;
        note.textContent = `${plural(list.length, 'player')}`;
        const groups = new Map();
        for (const p of list) {
          const letter = (p.familyName || '#')[0].toUpperCase();
          if (!groups.has(letter)) groups.set(letter, []);
          groups.get(letter).push(p);
        }
        listSlot.replaceChildren(
          ...(list.length
            ? [...groups.entries()].map(([letter, ps]) =>
                h(
                  'div',
                  null,
                  h('div', { class: 'palette-group', style: { padding: '10px 18px 4px', 'border-top': '1px solid var(--border)' }, text: letter }),
                  h(
                    'ul',
                    { class: 'list grid grid-3', style: { gap: '0' } },
                    ps.map((p) => {
                      const href = playerHref(playerRef(p.statsLink));
                      const name = `${p.givenNames || ''} ${p.familyName}`.trim();
                      const inner = [h('span', { class: 'avatar avatar-sm', 'aria-hidden': 'true', text: `${(p.givenNames || '?')[0]}${(p.familyName || '')[0] || ''}` }), h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: name }))];
                      return h('li', null, href ? h('a', { class: 'list-item', href, style: { 'border-top': '0' } }, inner, icon('chevron-right', { className: 'chev' })) : h('span', { class: 'list-item', style: { 'border-top': '0' } }, inner));
                    }),
                  ),
                ),
              )
            : [emptyState({ title: 'No players match', iconName: 'search' })]),
        );
      };
      render('');
      return h(
        'div',
        { class: 'stack' },
        h('div', { class: 'filters' }, searchField({ placeholder: 'Find a player', onInput: render }), note),
        listSlot,
        h('p', { class: 'muted small', text: 'Only initials are shown for privacy. Select a player to see the teams they play for and their results.' }),
      );
    },
    { placeholder: skeleton('list', 6) },
  );
}

/* Team ----------------------------------------------------------------------- */

export async function teamPage({ teamId }) {
  const fixtures = (await api.teamFixtures(teamId).catch(() => [])) || [];
  const sample = fixtures[0];
  if (!sample) {
    // A team with no fixtures has no other public lookup; try the squad so we can still say something useful.
    const players = await api.teamPlayers(teamId).catch(() => []);
    if (!players?.length) throw notFound("We couldn't find that team, or it has no fixtures this season.");
    return {
      title: 'Team',
      node: h('div', { class: 'page' }, h('h1', { class: 'page-title', text: 'Team squad' }), h('div', { class: 'card' }, squadList(players, new Map()))),
    };
  }
  const isHome = sample.homeTeamId === teamId;
  const clubId = isHome ? sample.homeClubId : sample.awayClubId;
  const clubName = isHome ? sample.homeClubName : sample.awayClubName;
  const short = isHome ? sample.homeClubShortName : sample.awayClubShortName;
  const teamName = isHome ? sample.homeTeamName : sample.awayTeamName;
  const back = isHome ? sample.homeBackColour : sample.awayBackColour;
  setCurrentLeague(sample.leagueId);
  const ctx = leagueContext(sample.leagueId);
  const [league] = await Promise.all([ctx.league().catch(() => null), ctx.clubs().catch(() => null)]);
  const def = defaultColour(league);
  const now = new Date();
  const label = teamLabel(short, teamName, sample.matchFormatName);
  const colour = clubColour(clubId);

  const [table, players, captains, divisionClubs, nameIndex, divisionFixtures] = await Promise.all([
    api.table(sample.divisionId).catch(() => []),
    api.teamPlayers(teamId).catch(() => []),
    api.teamCaptains(teamId).catch(() => []),
    ctx.divisionClubs().catch(() => []),
    import('../lib/data.js').then((m) => m.clubPlayerIndex(clubId)).catch(() => new Map()),
    api.divisionFixtures(sample.leagueId, sample.divisionId).catch(() => fixtures),
  ]);

  const rowIndex = table.findIndex((r) => r.teamId === teamId);
  const row = table[rowIndex];
  const { upcoming, results } = splitFixtures(fixtures, now);
  const captainKeys = new Set((captains || []).map(playerKey));

  const identity = h(
    'header',
    { class: 'identity', style: { '--id-1': colour.bg, '--id-2': 'var(--accent)' } },
    teamCrest({ clubId, clubShort: short, back, defaultColour: def, size: 'xl' }),
    h(
      'div',
      { class: 'identity-main' },
      h('p', { class: 'page-eyebrow', text: `${sample.matchFormatName} · ${sample.divisionName}` }),
      h('h1', { class: 'identity-title', text: label }),
      h(
        'div',
        { class: 'identity-sub' },
        h('a', { href: `/club/${clubId}` }, icon('shield'), clubName),
        captains?.length ? h('span', null, icon('user'), `Captain: ${captains.map((c) => `${c.givenNames || ''} ${c.familyName}`.trim()).join(', ')}`) : null,
      ),
    ),
    h(
      'div',
      { class: 'identity-actions' },
      followButton(clubId, short),
      upcoming.length
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn',
              onclick: () => {
                downloadFile(`${safeFilename(label)}.ics`, fixturesToIcs(upcoming, { calendarName: `${label} fixtures` }), 'text/calendar;charset=utf-8');
                toast(`Calendar with ${plural(upcoming.length, 'match', 'matches')} downloaded`, 'calendar-plus');
              },
            },
            icon('calendar-plus'),
            'Add to calendar',
          )
        : null,
    ),
  );

  return {
    title: label,
    node: h(
      'div',
      { class: 'page' },
      crumbs([
        { label: league?.shortName || 'League', href: `/league/${sample.leagueId}` },
        { label: short, href: `/club/${clubId}` },
        { label: teamName },
      ]),
      identity,
      h(
        'div',
        { class: 'stats' },
        statTile({ label: 'Position', value: row ? ordinalText(rowIndex + 1) : '–', meta: `of ${table.length} in ${sample.divisionName}` }),
        statTile({ label: 'Points', value: row ? formatPoints(row.matchPointsFor) : '–', meta: row ? `${formatPoints(row.matchPointsAgainst)} conceded` : null }),
        statTile({ label: 'Record', value: row ? `${row.won}–${row.drawn}–${row.lost}` : '–', meta: 'Won – drawn – lost' }),
        h('div', { class: 'stat' }, h('span', { class: 'stat-label', text: 'Form' }), h('span', { style: { 'margin-top': '6px' } }, formPips(teamForm(fixtures, teamId))), h('span', { class: 'stat-meta', text: 'Last five, oldest first' })),
      ),
      h(
        'div',
        { class: 'layout-split' },
        h(
          'div',
          { class: 'stack', style: { gap: '28px' } },
          section({ title: 'Upcoming', iconName: 'calendar' }, pagedFixtureList(upcoming, { now, defaultColour: def, showDivision: false, highlightClubIds: new Set([clubId]), emptyNode: h('div', { class: 'card' }, emptyState({ title: 'Season complete', text: 'No more matches scheduled.', iconName: 'calendar' })) })),
          section({ title: 'Results', iconName: 'check-circle' }, pagedFixtureList(results, { now, defaultColour: def, showDivision: false, highlightClubIds: new Set([clubId]), emptyNode: h('div', { class: 'card' }, emptyState({ title: 'No results yet', iconName: 'check-circle' })) })),
        ),
        h(
          'div',
          { class: 'stack', style: { gap: '28px' } },
          section(
            { title: sample.divisionName, iconName: 'table', link: { href: `/league/${sample.leagueId}/tables?division=${sample.divisionId}`, label: 'Full table' } },
            h('div', { class: 'card table-card' }, standingsTable(table, { fixtures: divisionFixtures, divisionClubs: divisionClubs.filter((d) => d.divisionId === sample.divisionId), formatName: sample.matchFormatName, compact: true, defaultColour: def, highlightTeamId: teamId })),
          ),
          section({ title: 'Squad', iconName: 'users', note: players?.length ? plural(players.length, 'player') : null }, h('div', { class: 'card' }, squadList(players, nameIndex, captainKeys))),
        ),
      ),
    ),
  };
}

function squadList(players, nameIndex, captainKeys = new Set()) {
  if (!players?.length) return emptyState({ title: 'No players listed', iconName: 'users' });
  return h(
    'ul',
    { class: 'list' },
    [...players]
      .sort((a, b) => compareText(a.familyName, b.familyName))
      .map((p) => {
        const href = playerHref(nameIndex.get(playerKey(p)));
        const name = `${p.givenNames || ''} ${p.familyName}`.trim();
        const inner = [
          h('span', { class: 'avatar avatar-sm', 'aria-hidden': 'true', text: `${(p.givenNames || '?')[0]}${(p.familyName || '')[0] || ''}` }),
          h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: name })),
          captainKeys.has(playerKey(p)) ? h('span', { class: 'badge badge-today', text: 'Captain' }) : null,
          p.nominated ? h('span', { class: 'pill', 'data-tip': 'Nominated to this team: can’t play for a lower team in the same format', text: 'Nominated' }) : null,
        ];
        return h('li', null, href ? h('a', { class: 'list-item', href }, inner, icon('chevron-right', { className: 'chev' })) : h('div', { class: 'list-item' }, inner));
      }),
  );
}

