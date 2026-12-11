// Fixture rows (grouped by day), compact fixture cards and team form pips.

import { h, icon } from '../lib/dom.js';
import { courtsText, fixtureState, teamLabel } from '../lib/data.js';
import { dayHeading, dayKey, formatDateShort, formatDayShort, formatPoints, formatTime, parseDate, plural } from '../lib/format.js';
import { follows } from '../lib/store.js';
import { followStar, statusBadge, teamCrest } from './ui.js';

export function fixtureHref(f) {
  return `/fixture/${f.fixtureId}`;
}

function sideInfo(f, side) {
  const home = side === 'home';
  const clubShort = home ? f.homeClubShortName : f.awayClubShortName;
  const teamName = home ? f.homeTeamName : f.awayTeamName;
  return {
    clubId: home ? f.homeClubId : f.awayClubId,
    clubShort,
    name: teamLabel(clubShort, teamName, f.matchFormatName),
    back: home ? f.homeBackColour : f.awayBackColour,
    points: home ? f.homeTeamPoints : f.awayTeamPoints,
  };
}

function outcomeClass(f, side) {
  if (!f.cardHasResult) return null;
  const a = f.homeTeamPoints;
  const b = f.awayTeamPoints;
  if (a === b) return null;
  const homeWon = a > b;
  return (side === 'home') === homeWon ? 'is-winner' : 'is-loser';
}

function divisionText(f) {
  return `${f.matchFormatShortName || f.matchFormatName} ${String(f.divisionShortName || f.divisionName).replace(/^Division/i, 'Div')}`;
}

export function scoreBox(f, state) {
  if (state.result) {
    const homeWon = f.homeTeamPoints > f.awayTeamPoints;
    const awayWon = f.awayTeamPoints > f.homeTeamPoints;
    return h(
      'span',
      {
        class: ['fx-score', state.key === 'provisional' && 'is-provisional'],
        'aria-label': `Score ${formatPoints(f.homeTeamPoints)} to ${formatPoints(f.awayTeamPoints)}${state.key === 'provisional' ? ', not yet confirmed' : ''}`,
      },
      h('span', { class: awayWon ? 'is-loser' : null, text: formatPoints(f.homeTeamPoints) }),
      h('span', { class: 'sep', 'aria-hidden': 'true', text: '–' }),
      h('span', { class: homeWon ? 'is-loser' : null, text: formatPoints(f.awayTeamPoints) }),
    );
  }
  if (state.key === 'due') {
    return h('span', { class: 'fx-score is-due', 'data-tip': state.tip }, icon('alert', { label: 'Result due' }));
  }
  return h('span', { class: 'fx-score is-pending', 'aria-label': `Starts at ${formatTime(parseDate(f.dateTime))}` }, formatTime(parseDate(f.dateTime)));
}

export function fixtureRow(f, { now = new Date(), showDivision = true, attrs, defaultColour, highlightClubIds } = {}) {
  const state = fixtureState(f, now);
  const home = sideInfo(f, 'home');
  const away = sideInfo(f, 'away');
  const highlight = highlightClubIds || null;
  const mine = highlight ? highlight.has(home.clubId) || highlight.has(away.clubId) : follows.has(home.clubId) || follows.has(away.clubId);
  const courts = courtsText(attrs);

  const sideNode = (info, side) =>
    h(
      'span',
      { class: ['fx-side', `fx-${side}`, outcomeClass(f, side)] },
      teamCrest({ clubId: info.clubId, clubShort: info.clubShort, back: info.back, defaultColour }),
      h('span', { class: 'team-text' }, h('span', { class: 'team-name' }, info.name, follows.has(info.clubId) ? [' ', followStar()] : null)),
    );

  const when = parseDate(f.dateTime);
  const label = `${home.name} versus ${away.name}, ${formatDayShort(when)} ${formatTime(when)}, ${state.label}`;

  return h(
    'a',
    { class: ['fixture', mine && 'is-mine'], href: fixtureHref(f), 'aria-label': label },
    sideNode(home, 'home'),
    scoreBox(f, state),
    sideNode(away, 'away'),
    h(
      'span',
      { class: 'fx-meta' },
      h(
        'span',
        { class: 'fx-meta-row' },
        showDivision ? h('span', { class: 'pill', text: divisionText(f) }) : null,
        state.key !== 'upcoming' ? statusBadge(state, { short: true }) : h('span', { class: 'nowrap', text: courts || '' }),
      ),
      h('span', { class: 'fx-meta-row' }, h('span', { class: 'fx-venue' }, icon('pin'), h('span', { text: f.venueName || 'Venue to be confirmed' }))),
    ),
  );
}

export function fixtureList(fixtures, { now = new Date(), limit, emptyNode, ...rowOpts } = {}) {
  if (!fixtures.length) return emptyNode || null;
  const shown = limit ? fixtures.slice(0, limit) : fixtures;
  const groups = [];
  let current = null;
  for (const f of shown) {
    const date = parseDate(f.dateTime);
    const key = dayKey(date);
    if (!current || current.key !== key) {
      current = { key, date, items: [] };
      groups.push(current);
    }
    current.items.push(f);
  }
  return h(
    'div',
    { class: 'fixture-list' },
    groups.map((g) => {
      const head = dayHeading(g.date, now);
      return h(
        'section',
        { class: 'day-group', 'aria-label': head.relative ? `${head.relative}, ${head.label}` : head.label },
        h(
          'header',
          { class: 'day-head' },
          head.relative ? h('span', { class: 'day-rel', text: head.relative }) : null,
          h('span', { class: 'day-label', text: head.label }),
          h('span', { class: 'day-count', text: plural(g.items.length, 'match', 'matches') }),
        ),
        g.items.map((f) => fixtureRow(f, { now, attrs: rowOpts.attrMap?.get(f.fixtureId), ...rowOpts })),
      );
    }),
  );
}

// "Show more" pagination for long fixture lists.
export function pagedFixtureList(fixtures, { pageSize = 40, ...opts } = {}) {
  const wrap = h('div', { class: 'stack' });
  let shown = pageSize;
  const render = () => {
    const list = fixtureList(fixtures, { ...opts, limit: shown });
    const remaining = fixtures.length - shown;
    wrap.replaceChildren(
      ...[
        list || opts.emptyNode,
        remaining > 0
          ? h(
              'div',
              { class: 'list-more' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn',
                  onclick: () => {
                    shown += pageSize;
                    render();
                  },
                },
                `Show ${Math.min(pageSize, remaining)} more`,
                h('span', { class: 'muted', text: `(${remaining} left)` }),
              ),
            )
          : null,
      ].filter(Boolean),
    );
  };
  render();
  return wrap;
}

export function fixtureCard(f, { now = new Date(), defaultColour } = {}) {
  const state = fixtureState(f, now);
  const when = parseDate(f.dateTime);
  const rows = ['home', 'away'].map((side) => {
    const info = sideInfo(f, side);
    return h(
      'div',
      { class: ['fx-card-row', outcomeClass(f, side)] },
      h(
        'span',
        { class: 'team' },
        teamCrest({ clubId: info.clubId, clubShort: info.clubShort, back: info.back, defaultColour, size: 'sm' }),
        h('span', { class: 'team-text' }, h('span', { class: 'team-name' }, info.name, follows.has(info.clubId) ? [' ', followStar()] : null)),
      ),
      state.result ? h('span', { class: 'fx-card-pts', text: formatPoints(info.points) }) : null,
    );
  });
  return h(
    'a',
    { class: 'card card-link fx-card', href: fixtureHref(f) },
    h('div', { class: 'fx-card-top' }, h('span', { class: 'pill', text: divisionText(f) }), state.key === 'upcoming' ? h('span', { class: 'fx-card-when', text: `${formatDayShort(when)} · ${formatTime(when)}` }) : statusBadge(state, { short: true })),
    rows,
    h(
      'div',
      { class: 'fx-card-foot' },
      h('span', { class: 'inline-icon fx-venue' }, icon('pin'), h('span', { text: f.venueName || 'Venue TBC' })),
      state.key !== 'upcoming' ? h('span', { class: 'nowrap', text: formatDateShort(when) }) : null,
    ),
  );
}

export function formPips(form, { teamId } = {}) {
  if (!form.length) return h('span', { class: 'muted small', text: '–' });
  return h(
    'span',
    { class: 'form', 'aria-label': `Recent form: ${form.map((x) => ({ W: 'won', L: 'lost', D: 'drew' })[x.result]).join(', ')}` },
    form.map((x) => {
      const f = x.fixture;
      const opponent = x.home ? teamLabel(f.awayClubShortName, f.awayTeamName, f.matchFormatName) : teamLabel(f.homeClubShortName, f.homeTeamName, f.matchFormatName);
      const verb = { W: 'Beat', L: 'Lost to', D: 'Drew with' }[x.result];
      return h('a', {
        class: ['pip', `pip-${x.result.toLowerCase()}`],
        href: fixtureHref(f),
        'data-tip': `${verb} ${opponent} ${formatPoints(x.mine)}–${formatPoints(x.theirs)} (${x.home ? 'home' : 'away'}, ${formatDateShort(parseDate(f.dateTime))})`,
        'aria-hidden': 'true',
        tabindex: '-1',
        text: x.result,
        dataset: teamId ? { team: String(teamId) } : undefined,
      });
    }),
  );
}
