// Division league table.

import { h } from '../lib/dom.js';
import { clubIdLookup, teamForm, teamLabel } from '../lib/data.js';
import { formatNumber, formatPoints, formatSigned } from '../lib/format.js';
import { follows } from '../lib/store.js';
import { formPips } from './fixtures.js';
import { abbrHeader, emptyState, followStar, teamChip, teamCrest } from './ui.js';

export function standingsTable(rows, { fixtures = [], divisionClubs = [], formatName, compact = false, defaultColour, teamColours = new Map(), highlightTeamId } = {}) {
  if (!rows?.length) {
    return emptyState({ title: 'No teams yet', text: 'Teams will appear here once the division has been set up.', iconName: 'table' });
  }
  const lookupClub = clubIdLookup(divisionClubs);
  const anyPlayed = rows.some((r) => r.played > 0);
  // Ties share a position: same points, then same game difference.
  let lastKey = null;
  let lastPos = 0;
  const positions = rows.map((r, i) => {
    const key = `${r.matchPointsFor}|${r.gamePointsFor - r.gamePointsAgainst}`;
    if (key !== lastKey) lastPos = i + 1;
    lastKey = key;
    return lastPos;
  });

  const head = h(
    'thead',
    null,
    h(
      'tr',
      null,
      h('th', { scope: 'col', class: 'pos', 'data-tip': 'Position' }, h('span', { 'aria-hidden': 'true', text: '#' }), h('span', { class: 'sr-only', text: 'Position' })),
      h('th', { scope: 'col', text: 'Team' }),
      abbrHeader('P', 'Matches played'),
      abbrHeader('W', 'Matches won'),
      abbrHeader('D', 'Matches drawn', { className: 'col-opt' }),
      abbrHeader('L', 'Matches lost'),
      compact ? null : abbrHeader('GF', 'Game points (rally points) won', { className: 'col-wide' }),
      compact ? null : abbrHeader('GA', 'Game points (rally points) conceded', { className: 'col-wide' }),
      compact ? null : abbrHeader('+/−', 'Game point difference', { className: 'col-opt' }),
      compact ? null : abbrHeader('Form', 'Last five results, oldest first. Hover a result for details.', { numeric: false, className: 'col-opt' }),
      abbrHeader('Pts', 'League points (rubbers won across all matches)'),
    ),
  );

  const body = h(
    'tbody',
    null,
    rows.map((r, i) => {
      const clubId = lookupClub(r.clubName);
      const name = teamLabel(r.clubName, r.teamName, formatName);
      const diff = r.gamePointsFor - r.gamePointsAgainst;
      const mine = (clubId && follows.has(clubId)) || r.teamId === highlightTeamId;
      const crestNode = teamCrest({ clubId: clubId || r.teamId, clubShort: r.clubName, back: teamColours.get(r.teamId), defaultColour });
      return h(
        'tr',
        { class: [anyPlayed && positions[i] === 1 && 'is-leader', mine && 'is-mine'] },
        h('td', { class: 'pos' }, h('span', { class: 'pos-num', text: String(positions[i]) })),
        h('td', { class: 'team-cell' }, teamChip({ name, href: `/team/${r.teamId}`, crestNode, star: clubId && follows.has(clubId) ? followStar() : null })),
        h('td', { class: 'num', text: formatNumber(r.played) }),
        h('td', { class: 'num', text: formatNumber(r.won) }),
        h('td', { class: 'num col-opt', text: formatNumber(r.drawn) }),
        h('td', { class: 'num', text: formatNumber(r.lost) }),
        compact ? null : h('td', { class: 'num col-wide', text: formatNumber(r.gamePointsFor) }),
        compact ? null : h('td', { class: 'num col-wide', text: formatNumber(r.gamePointsAgainst) }),
        compact ? null : h('td', { class: ['num col-opt', diff > 0 && 'diff-pos', diff < 0 && 'diff-neg'], text: formatSigned(diff) }),
        compact ? null : h('td', { class: 'col-opt' }, formPips(teamForm(fixtures, r.teamId))),
        h('td', { class: 'num pts', text: formatPoints(r.matchPointsFor) }),
      );
    }),
  );

  return h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, head, body));
}
