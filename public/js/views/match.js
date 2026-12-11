// Match (fixture) and player pages.

import { h, icon } from '../lib/dom.js';
import {
  api,
  clubPlayerIndex,
  clubShort,
  courtsText,
  fixtureState,
  idFromLink,
  notFound,
  parseJson,
  playerHref,
  playerKey,
  summariseCard,
  teamLabel,
} from '../lib/data.js';
import { defaultColour, leagueContext, setCurrentLeague } from '../lib/context.js';
import { compareText, dayHeading, formatDate, formatDateShort, formatNumber, formatPercent, formatPoints, formatTime, parseDate, plural } from '../lib/format.js';
import { downloadFile, fixturesToIcs, safeFilename } from '../lib/ics.js';
import { fixtureHref } from '../components/fixtures.js';
import { crumbs, deferred, emptyState, section, skeleton, statTile, statusBadge, teamCrest, toast } from '../components/ui.js';
import { inlineBar } from '../components/charts.js';
import { mapLink } from './league.js';

export async function fixturePage({ fixtureId }) {
  const fixture = await api.fixture(fixtureId);
  if (!fixture) throw notFound("We couldn't find that match.");
  setCurrentLeague(fixture.leagueId);
  const ctx = leagueContext(fixture.leagueId);
  const [league, result, attrMap] = await Promise.all([ctx.league().catch(() => null), api.fixtureResult(fixtureId).catch(() => null), ctx.attrMap().catch(() => new Map()), ctx.clubs().catch(() => null)]);
  const def = defaultColour(league);
  const now = new Date();
  const state = fixtureState(fixture, now);
  const when = parseDate(fixture.dateTime);
  const day = dayHeading(when, now);
  const home = { id: fixture.homeTeamId, clubId: fixture.homeClubId, short: fixture.homeClubShortName, club: fixture.homeClubName, label: teamLabel(fixture.homeClubShortName, fixture.homeTeamName, fixture.matchFormatName), back: fixture.homeBackColour, pts: fixture.homeTeamPoints };
  const away = { id: fixture.awayTeamId, clubId: fixture.awayClubId, short: fixture.awayClubShortName, club: fixture.awayClubName, label: teamLabel(fixture.awayClubShortName, fixture.awayTeamName, fixture.matchFormatName), back: fixture.awayBackColour, pts: fixture.awayTeamPoints };
  const courts = courtsText(attrMap.get(fixtureId) || fixture.sportFixtureAttributes);

  const sets = parseJson(result?.resultJson, []);
  const lineups = parseJson(result?.playersJson, []);
  const card = sets.length ? summariseCard(sets) : null;
  const scores = result?.scores || [];
  const homeScore = scores.find((s) => s.teamId === home.id) || scores[0];
  const awayScore = scores.find((s) => s.teamId === away.id) || scores[1];

  const teamBlock = (t) =>
    h(
      'a',
      { class: 'sb-team', href: `/team/${t.id}` },
      teamCrest({ clubId: t.clubId, clubShort: t.short, back: t.back, defaultColour: def, size: 'xl' }),
      h('span', { class: 'sb-team-name', text: t.label }),
      h('span', { class: 'sb-team-sub', text: clubShort(t.club) === t.short ? t.club : clubShort(t.club) }),
    );

  const homeWon = state.result && home.pts > away.pts;
  const awayWon = state.result && away.pts > home.pts;
  const centre = state.result
    ? h(
        'div',
        { class: 'sb-score' },
        h(
          'div',
          { class: 'sb-score-value', 'aria-label': `${home.label} ${formatPoints(home.pts)}, ${away.label} ${formatPoints(away.pts)}` },
          h('span', { class: awayWon ? 'is-loser' : null, text: formatPoints(home.pts) }),
          h('span', { class: 'sep', 'aria-hidden': 'true', text: '–' }),
          h('span', { class: homeWon ? 'is-loser' : null, text: formatPoints(away.pts) }),
        ),
        h('span', { class: 'sb-score-label', text: 'League points' }),
      )
    : h('div', { class: 'sb-score' }, h('span', { class: 'sb-vs', text: formatTime(when) }), h('span', { class: 'sb-score-label', text: day.relative || formatDateShort(when) }));

  const upcoming = !state.result && state.key !== 'due';
  const scoreboard = h(
    'section',
    { class: 'scoreboard', 'aria-label': 'Match summary' },
    h(
      'div',
      { class: 'sb-top' },
      h('a', { href: `/league/${fixture.leagueId}/tables?division=${fixture.divisionId}`, text: `${fixture.matchFormatName} · ${fixture.divisionName}` }),
      h('span', { 'aria-hidden': 'true', text: '·' }),
      h('span', { text: `${day.relative ? `${day.relative}, ` : ''}${day.label} at ${formatTime(when)}` }),
    ),
    h('h1', { class: 'sr-only', text: `${home.label} v ${away.label}` }),
    h('div', { class: 'sb-main' }, teamBlock(home), centre, teamBlock(away)),
    card
      ? h(
          'div',
          { class: 'sb-totals' },
          h('span', { class: 'sb-total' }, 'Rubbers', h('strong', { text: `${card.totals.rubbers[0]}–${card.totals.rubbers[1]}` })),
          h('span', { class: 'sb-total' }, 'Games', h('strong', { text: `${card.totals.games[0]}–${card.totals.games[1]}` })),
          h('span', { class: 'sb-total' }, 'Points', h('strong', { text: `${formatNumber(homeScore?.gamePoints ?? card.totals.points[0])}–${formatNumber(awayScore?.gamePoints ?? card.totals.points[1])}` })),
        )
      : null,
    h('div', { class: 'sb-status' }, statusBadge(state)),
    upcoming
      ? h(
          'div',
          { class: 'sb-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm',
              onclick: () => {
                downloadFile(`${safeFilename(`${home.label} v ${away.label}`)}.ics`, fixturesToIcs([fixture], { calendarName: `${home.label} v ${away.label}` }), 'text/calendar;charset=utf-8');
                toast('Calendar event downloaded', 'calendar-plus');
              },
            },
            icon('calendar-plus'),
            'Add to calendar',
          ),
          mapLink(fixture.venueMap, fixture.venueName, fixture.venuePostcode),
        )
      : null,
  );

  const details = h(
    'div',
    { class: 'card card-pad' },
    h(
      'dl',
      { class: 'kv' },
      h('dt', null, icon('calendar'), 'When'),
      h('dd', { text: `${formatDate(when)}, ${formatTime(when)}` }),
      h('dt', null, icon('pin'), 'Venue'),
      h('dd', null, fixture.venueName || 'To be confirmed', fixture.venuePostcode ? h('span', { class: 'muted', text: ` · ${fixture.venuePostcode}` }) : null),
      courts ? [h('dt', null, icon('court'), 'Courts'), h('dd', { text: courts })] : null,
      h('dt', null, icon('trophy'), 'Competition'),
      h('dd', null, h('a', { href: `/league/${fixture.leagueId}/tables?division=${fixture.divisionId}`, text: `${fixture.matchFormatName} ${fixture.divisionName}` })),
      result?.scoreEnteredDetails ? [h('dt', null, icon('check'), 'Entered'), h('dd', { text: result.scoreEnteredDetails.replace(/^Score entered by /i, '').replace(/\.$/, '') })] : null,
      result?.scoreConfirmedDetails ? [h('dt', null, icon('check-circle'), 'Confirmed'), h('dd', { text: result.scoreConfirmedDetails.replace(/^Score confirmed by /i, '').replace(/\.$/, '') })] : null,
    ),
    fixture.venueNotes ? h('p', { class: 'venue-notes', style: { 'margin-top': '14px' } }, h('strong', { text: 'Getting there: ' }), fixture.venueNotes) : null,
    !upcoming ? h('div', { class: 'cluster', style: { 'margin-top': '14px' } }, mapLink(fixture.venueMap, fixture.venueName, fixture.venuePostcode)) : null,
  );

  let cardSection;
  if (card) {
    const indexes = Promise.all([clubPlayerIndex(home.clubId).catch(() => new Map()), home.clubId === away.clubId ? null : clubPlayerIndex(away.clubId).catch(() => new Map())]);
    cardSection = section(
      { title: 'Match card', iconName: 'court', note: `${plural(card.rubbers.length, 'rubber')} · best of ${sets[0]?.numberOfGames || 3} games each` },
      deferred(indexes, ([homeIdx, awayIdx]) => matchCard(card, sets, { homeIdx, awayIdx: awayIdx || homeIdx }), { placeholder: skeleton('list', 6) }),
    );
  } else if (state.result) {
    cardSection = h('div', { class: 'card' }, emptyState({ title: 'No match card', text: 'The final score was recorded without individual rubbers.', iconName: 'court' }));
  } else {
    cardSection = section(
      { title: 'Match card', iconName: 'court' },
      h('div', { class: 'card' }, emptyState({ title: state.key === 'due' ? 'Waiting for the score' : 'Not played yet', text: state.key === 'due' ? 'The home or away captain hasn’t entered the score yet. Check back soon.' : `The rubber-by-rubber scores will appear here after the match on ${formatDateShort(when)}.`, iconName: state.key === 'due' ? 'alert' : 'clock' })),
    );
  }

  const lineupSection = lineups?.length === 2 && lineups.some((l) => l.length)
    ? deferred(
        Promise.all([clubPlayerIndex(home.clubId).catch(() => new Map()), clubPlayerIndex(away.clubId).catch(() => new Map())]),
        ([hi, ai]) =>
          section(
            { title: 'Line-ups', iconName: 'users' },
            h('div', { class: 'lineups' }, [lineupCard(home, lineups[0], hi, def), lineupCard(away, lineups[1], ai, def)]),
          ),
        { placeholder: h('div') },
      )
    : null;

  const headToHead = deferred(api.teamFixtures(home.id), (list) => {
    const meetings = (list || []).filter((f) => f.fixtureId !== fixtureId && ((f.homeTeamId === home.id && f.awayTeamId === away.id) || (f.homeTeamId === away.id && f.awayTeamId === home.id)));
    if (!meetings.length) return null;
    return section(
      { title: 'Other meeting this season', iconName: 'swap' },
      h(
        'div',
        { class: 'card' },
        h(
          'ul',
          { class: 'list' },
          meetings.map((f) => {
            const st = fixtureState(f, now);
            return h(
              'li',
              null,
              h(
                'a',
                { class: 'list-item', href: fixtureHref(f) },
                h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: `${teamLabel(f.homeClubShortName, f.homeTeamName, f.matchFormatName)} v ${teamLabel(f.awayClubShortName, f.awayTeamName, f.matchFormatName)}` }), h('span', { class: 'list-item-sub', text: `${formatDate(parseDate(f.dateTime))} · ${f.venueName}` })),
                st.result ? h('strong', { class: 'num', text: `${formatPoints(f.homeTeamPoints)}–${formatPoints(f.awayTeamPoints)}` }) : statusBadge(st, { short: true }),
                icon('chevron-right', { className: 'chev' }),
              ),
            );
          }),
        ),
      ),
    );
  }, { placeholder: h('div'), onError: () => null });

  return {
    title: `${home.label} v ${away.label}`,
    node: h(
      'div',
      { class: 'page' },
      crumbs([{ label: league?.shortName || 'League', href: `/league/${fixture.leagueId}` }, { label: 'Fixtures', href: `/league/${fixture.leagueId}/fixtures?division=${fixture.divisionId}` }, { label: `${home.short} v ${away.short}` }]),
      scoreboard,
      h('div', { class: 'layout-split' }, h('div', { class: 'stack', style: { gap: '28px' } }, cardSection, lineupSection), h('div', { class: 'stack', style: { gap: '28px' } }, section({ title: 'Match details', iconName: 'info' }, details), headToHead)),
    ),
  };
}

function playerNode(p, index) {
  const name = `${p.givenNames || p.preferredName || ''} ${p.familyName || ''}`.trim() || p.preferredName || 'Unknown';
  const href = playerHref(index?.get(playerKey(p)));
  return href ? h('a', { class: 'rubber-player-name', href, text: name }) : h('span', { class: 'rubber-player-name', text: name });
}

function matchCard(card, sets, { homeIdx, awayIdx }) {
  return h(
    'div',
    { class: 'card' },
    h(
      'div',
      { class: 'rubbers' },
      card.rubbers.map((r, i) => {
        const set = sets.find((s) => s.playingOrder === r.order) || {};
        const pair = (players, side, idx) =>
          h(
            'div',
            { class: ['rubber-pair', side, r.winner === (side === 'home' ? 0 : 1) && 'is-winner'] },
            players.map((p) => h('span', { class: 'rubber-player' }, p.playerDescription ? h('span', { class: 'rubber-pos', 'data-tip': 'Playing position on the match card', text: p.playerDescription }) : null, playerNode(p, idx))),
          );
        return h(
          'div',
          { class: ['rubber', set.breakDisplayAfter && i < card.rubbers.length - 1 && 'has-break'] },
          h('span', { class: 'rubber-no', 'data-tip': `Rubber ${r.order}`, text: String(r.order) }),
          pair(r.home, 'home', homeIdx),
          h(
            'div',
            { class: 'rubber-games', 'aria-label': r.played ? `Games: ${r.games.filter((g) => !g.notNeeded).map((g) => `${g.a}–${g.b}`).join(', ')}` : 'Not played' },
            r.games.map((g) =>
              g.notNeeded
                ? h('span', { class: 'game not-needed', 'data-tip': 'Not needed: the rubber was already decided', 'aria-hidden': 'true' }, h('span', { text: '–' }), h('span', { text: '–' }))
                : h('span', { class: 'game', 'aria-hidden': 'true' }, h('span', { class: g.winner === 0 ? 'won' : null, text: String(g.a) }), h('span', { class: g.winner === 1 ? 'won' : null, text: String(g.b) })),
            ),
          ),
          pair(r.away, 'away', awayIdx),
        );
      }),
    ),
    h('div', { class: 'table-legend' }, h('span', { text: 'Home pair on the left, away on the right. Winning scores in bold.' })),
  );
}

function lineupCard(team, players, index, def) {
  return h(
    'div',
    { class: 'card' },
    h('div', { class: 'card-head' }, h('h3', { class: 'card-title' }, teamCrest({ clubId: team.clubId, clubShort: team.short, back: team.back, defaultColour: def, size: 'sm' }), h('a', { href: `/team/${team.id}`, text: team.label }))),
    h(
      'ul',
      { class: 'list' },
      players.map((p, i) => {
        const href = playerHref(index.get(playerKey(p)));
        const name = `${p.givenNames || ''} ${p.familyName}`.trim();
        const inner = [h('span', { class: 'rubber-pos', text: String(i + 1) }), h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: name }))];
        return h('li', null, href ? h('a', { class: 'list-item', href }, inner, icon('chevron-right', { className: 'chev' })) : h('div', { class: 'list-item' }, inner));
      }),
    ),
  );
}

/* Player ----------------------------------------------------------------------- */

export async function playerPage({ clubId, personId }) {
  const [teams, results, clubNames, club] = await Promise.all([api.playerTeams(clubId, personId), api.playerResults(clubId, personId).catch(() => []), api.playerClubs(personId).catch(() => []), api.club(clubId).catch(() => null)]);
  const name = teams?.[0]?.playerName;
  if (!name) throw notFound("We couldn't find that player.");
  const realTeams = (teams || []).filter((t) => t.teamId);
  const now = new Date();
  const sorted = [...(results || [])].sort((a, b) => (a.fixtureDate < b.fixtureDate ? 1 : -1));
  const seasonStart = new Date(now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1, 6, 1);
  const thisSeason = sorted.filter((r) => parseDate(r.fixtureDate) >= seasonStart);
  const totals = (list) => list.reduce((acc, r) => ({ won: acc.won + r.gamePointsWon, lost: acc.lost + r.gamePointsLost, n: acc.n + 1 }), { won: 0, lost: 0, n: 0 });
  const season = totals(thisSeason);
  const all = totals(sorted);

  // Rankings: look the player up in the stats for each format their teams play in.
  const leagueId = club ? await api.clubLeagues(clubId).then((l) => l?.[0]?.leagueId).catch(() => null) : null;
  if (leagueId) setCurrentLeague(leagueId);

  const rankingSlot = leagueId
    ? deferred(
        (async () => {
          const teamsInLeague = await api.clubTeams(clubId).catch(() => []);
          const formatIds = [...new Set(teamsInLeague.filter((t) => realTeams.some((rt) => rt.teamId === t.teamId)).map((t) => t.matchFormatId))];
          const stats = await Promise.all(formatIds.map((id) => api.formatStats(id).then((s) => ({ id, s })).catch(() => null)));
          const formats = await api.divisions(leagueId).catch(() => []);
          const formatName = new Map(formats.map((d) => [d.matchFormatId, d.matchFormatName]));
          return stats
            .filter(Boolean)
            .flatMap(({ id, s }) => (s.players || []).filter((p) => p.personId === personId).map((p) => ({ ...p, formatName: formatName.get(id) || '' })));
        })(),
        (rows) =>
          rows.length
            ? section(
                { title: 'This season’s rankings', iconName: 'chart' },
                h(
                  'div',
                  { class: 'card table-card' },
                  h(
                    'div',
                    { class: 'table-wrap' },
                    h(
                      'table',
                      { class: 'data' },
                      h('thead', null, h('tr', null, h('th', { scope: 'col', text: 'Format' }), h('th', { scope: 'col', class: 'num', text: 'Rank' }), h('th', { scope: 'col', class: 'num', text: 'Games' }), h('th', { scope: 'col', class: 'num', text: 'Win %' }))),
                      h(
                        'tbody',
                        null,
                        rows.map((r) =>
                          h(
                            'tr',
                            null,
                            h('td', null, h('a', { href: `/league/${leagueId}/rankings?format=${r.matchFormatId}`, text: `${r.formatName} · ${r.divisionName}` }), h('div', { class: 'muted small', text: r.teamName.trim() })),
                            h('td', { class: 'num', 'data-tip': r.ranking ? null : 'Not enough matches played to be ranked' }, r.ranking ? `#${r.ranking}` : '–'),
                            h('td', { class: 'num', text: `${r.gamesWon}/${r.gamesPlayed}` }),
                            h('td', { class: 'num' }, inlineBar(r.percentage, 100, formatPercent(r.percentage))),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              )
            : null,
        { placeholder: h('div'), onError: () => null },
      )
    : null;

  const resultsTable = sorted.length
    ? h(
        'div',
        { class: 'card table-card' },
        h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            { class: 'data' },
            h('thead', null, h('tr', null, h('th', { scope: 'col', text: 'Date' }), h('th', { scope: 'col', text: 'Match' }), h('th', { scope: 'col', class: 'num', 'data-tip': 'Rally points won – lost in this player’s rubbers' }, 'Points'), h('th', { scope: 'col', class: 'num col-opt', text: '±' }))),
            h(
              'tbody',
              null,
              sorted.map((r) => {
                const fid = idFromLink(r.fixtureLink);
                const diff = r.gamePointsWon - r.gamePointsLost;
                const date = parseDate(r.fixtureDate);
                return h(
                  'tr',
                  null,
                  h('td', { class: 'nowrap', text: formatDate(date) }),
                  h('td', { class: 'team-cell' }, h('div', { class: 'team-text' }, fid ? h('a', { class: 'team-name', href: `/fixture/${fid}`, text: `${r.playedFor} v ${r.playedAgainst}` }) : h('span', { class: 'team-name', text: `${r.playedFor} v ${r.playedAgainst}` }), h('span', { class: 'team-sub', text: r.divisionName }))),
                  h('td', { class: 'num', text: `${r.gamePointsWon}–${r.gamePointsLost}` }),
                  h('td', { class: ['num col-opt', diff > 0 && 'diff-pos', diff < 0 && 'diff-neg'], text: diff > 0 ? `+${diff}` : diff < 0 ? `−${-diff}` : '0' }),
                );
              }),
            ),
          ),
        ),
      )
    : h('div', { class: 'card' }, emptyState({ title: 'No results recorded', text: 'Matches will appear here once this player has played.', iconName: 'court' }));

  const pct = (t) => (t.won + t.lost ? (t.won / (t.won + t.lost)) * 100 : null);

  return {
    title: name,
    node: h(
      'div',
      { class: 'page' },
      crumbs([...(club ? [{ label: club.shortName || clubShort(club.name), href: `/club/${clubId}` }, { label: 'Players', href: `/club/${clubId}?tab=players` }] : []), { label: name }]),
      h(
        'header',
        { class: 'identity' },
        h('span', { class: 'avatar', style: { width: '64px', height: '64px', 'font-size': '1.3rem' }, 'aria-hidden': 'true', text: name.replace(/[^A-Za-z ]/g, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2) }),
        h(
          'div',
          { class: 'identity-main' },
          h('p', { class: 'page-eyebrow', text: 'Player' }),
          h('h1', { class: 'identity-title', text: name }),
          h('div', { class: 'identity-sub' }, (clubNames || []).length ? h('span', null, icon('shield'), clubNames.join(', ')) : null, realTeams.length ? h('span', null, icon('users'), realTeams.map((t) => t.teamName).join(', ')) : null),
        ),
      ),
      h(
        'div',
        { class: 'stats' },
        statTile({ label: 'Matches this season', value: formatNumber(season.n), meta: `${formatNumber(all.n)} on record in total` }),
        statTile({ label: 'Points won this season', value: season.n ? formatPercent(pct(season)) : '–', meta: season.n ? `${formatNumber(season.won)} won, ${formatNumber(season.lost)} lost` : 'No matches yet' }),
        statTile({ label: 'Points won overall', value: all.n ? formatPercent(pct(all)) : '–', meta: all.n ? `across ${plural(all.n, 'match', 'matches')}` : null }),
      ),
      h(
        'div',
        { class: 'layout-split' },
        section({ title: 'Match history', iconName: 'history', note: 'Most recent first' }, resultsTable),
        h(
          'div',
          { class: 'stack', style: { gap: '28px' } },
          rankingSlot,
          realTeams.length
            ? section(
                { title: 'Teams', iconName: 'users' },
                h(
                  'div',
                  { class: 'card' },
                  h(
                    'ul',
                    { class: 'list' },
                    realTeams
                      .sort((a, b) => compareText(a.teamName, b.teamName))
                      .map((t) =>
                        h(
                          'li',
                          null,
                          h(
                            'a',
                            { class: 'list-item', href: `/team/${t.teamId}` },
                            h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: `${t.clubName || ''} ${t.teamName}`.trim() })),
                            t.nominated ? h('span', { class: 'pill', 'data-tip': 'Nominated to this team for the season', text: 'Nominated' }) : null,
                            icon('chevron-right', { className: 'chev' }),
                          ),
                        ),
                      ),
                  ),
                ),
              )
            : null,
        ),
      ),
    ),
  };
}

