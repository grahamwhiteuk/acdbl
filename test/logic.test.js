// Tests for the browser modules that don't touch the DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPoints, formatSigned, ordinal, parseDate, seasonLabel } from '../public/js/lib/format.js';
import { contrast, inkFor, safeColour } from '../public/js/lib/colour.js';
import { fixturesToIcs } from '../public/js/lib/ics.js';

// data.js imports api.js, which only needs fetch at call time.
const data = await import('../public/js/lib/data.js');

const fixture = (over = {}) => ({
  fixtureId: 1,
  dateTime: '2026-09-02T19:30:00',
  homeTeamId: 10,
  awayTeamId: 20,
  homeTeamPoints: 0,
  awayTeamPoints: 0,
  homeClubShortName: 'Tongham',
  awayClubShortName: 'Eagles',
  homeTeamName: 'Open 6C',
  awayTeamName: 'Open 6',
  matchFormatName: 'Open 6',
  divisionName: 'Division 3',
  leagueName: 'Test League',
  venueName: 'Sports Centre',
  venuePostcode: 'GU11 2EY',
  cardHasResult: false,
  confirmed: false,
  unentered: false,
  ...over,
});

test('parseDate treats API times as local wall-clock time', () => {
  const d = parseDate('2026-09-02T19:30:00');
  assert.equal(d.getHours(), 19);
  assert.equal(d.getMinutes(), 30);
  assert.equal(d.getDate(), 2);
  assert.equal(parseDate(null), null);
  assert.equal(parseDate('nonsense'), null);
});

test('seasonLabel splits seasons in July', () => {
  assert.equal(seasonLabel(new Date(2026, 8, 1)), '2026–27');
  assert.equal(seasonLabel(new Date(2027, 4, 14)), '2026–27');
  assert.equal(seasonLabel(new Date(2027, 6, 1)), '2027–28');
});

test('number formatting', () => {
  assert.equal(formatPoints(8), '8');
  assert.equal(formatPoints(7.5), '7.5');
  assert.equal(formatSigned(12), '+12');
  assert.equal(formatSigned(-3), '−3');
  assert.equal(ordinal(1), '1st');
  assert.equal(ordinal(12), '12th');
  assert.equal(ordinal(23), '23rd');
});

test('colour helpers keep text legible on team colours', () => {
  assert.equal(safeColour('#ABCDEF'), '#abcdef');
  assert.equal(safeColour('red'), null);
  assert.equal(safeColour('#fff;background:url(x)'), null);
  for (const bg of ['#000000', '#ffffff', '#eeee13', '#0000ff', '#259d3d', '#ff88ee']) {
    assert.ok(contrast(bg, inkFor(bg)) >= 4.5, `${bg} has readable ink`);
  }
});

test('teamLabel strips the format from the team name', () => {
  assert.equal(data.teamLabel('Tongham', 'Open 6C', 'Open 6'), 'Tongham C');
  assert.equal(data.teamLabel('Eagles', 'Open 6', 'Open 6'), 'Eagles');
  assert.equal(data.teamLabel('Burnside', 'Ladies 4A', 'Ladies 4'), 'Burnside A');
  assert.equal(data.teamLabel('Hawley', 'Mixed 6', null), 'Hawley Mixed 6');
});

test('crestText makes short, readable initials', () => {
  assert.equal(data.crestText('Tongham'), 'TON');
  assert.equal(data.crestText('SHB'), 'SHB');
  assert.equal(data.crestText('Three of Clubs'), 'TC');
  assert.equal(data.crestText('Reading & C'), 'RC');
  assert.equal(data.crestText('Yateley Family'), 'YF');
});

test('fixtureState distinguishes final, provisional, due, today and upcoming', () => {
  const now = new Date(2026, 9, 19, 12, 0);
  assert.equal(data.fixtureState(fixture({ cardHasResult: true, confirmed: true }), now).key, 'final');
  assert.equal(data.fixtureState(fixture({ cardHasResult: true }), now).key, 'provisional');
  assert.equal(data.fixtureState(fixture({ dateTime: '2026-10-16T19:30:00' }), now).key, 'due');
  assert.equal(data.fixtureState(fixture({ dateTime: '2026-10-19T20:00:00' }), now).key, 'today');
  assert.equal(data.fixtureState(fixture({ dateTime: '2026-11-01T20:00:00' }), now).key, 'upcoming');
});

test('splitFixtures orders upcoming ascending and results descending', () => {
  const now = new Date(2026, 9, 19, 12, 0);
  const list = [
    fixture({ fixtureId: 1, dateTime: '2026-11-02T19:30:00' }),
    fixture({ fixtureId: 2, dateTime: '2026-10-20T19:30:00' }),
    fixture({ fixtureId: 3, dateTime: '2026-09-02T19:30:00', cardHasResult: true }),
    fixture({ fixtureId: 4, dateTime: '2026-10-01T19:30:00', cardHasResult: true }),
  ];
  const { upcoming, results } = data.splitFixtures(list, now);
  assert.deepEqual(upcoming.map((f) => f.fixtureId), [2, 1]);
  assert.deepEqual(results.map((f) => f.fixtureId), [4, 3]);
});

test('teamForm returns the last five results oldest first', () => {
  const list = [
    fixture({ fixtureId: 1, dateTime: '2026-09-01T19:00:00', cardHasResult: true, homeTeamPoints: 7, awayTeamPoints: 2 }),
    fixture({ fixtureId: 2, dateTime: '2026-09-08T19:00:00', cardHasResult: true, homeTeamId: 20, awayTeamId: 10, homeTeamPoints: 6, awayTeamPoints: 3 }),
    fixture({ fixtureId: 3, dateTime: '2026-09-15T19:00:00', cardHasResult: true, homeTeamPoints: 4, awayTeamPoints: 4 }),
    fixture({ fixtureId: 4, dateTime: '2026-09-22T19:00:00' }),
  ];
  assert.deepEqual(data.teamForm(list, 10).map((x) => x.result), ['W', 'L', 'D']);
});

test('pointsRace accumulates per match day', () => {
  const list = [
    fixture({ dateTime: '2026-09-01T19:00:00', cardHasResult: true, homeTeamPoints: 7, awayTeamPoints: 2 }),
    fixture({ dateTime: '2026-09-01T20:00:00', cardHasResult: true, homeTeamId: 20, awayTeamId: 30, homeTeamPoints: 5, awayTeamPoints: 4 }),
    fixture({ dateTime: '2026-09-08T19:00:00', cardHasResult: true, homeTeamId: 20, awayTeamId: 10, homeTeamPoints: 1, awayTeamPoints: 8 }),
  ];
  const race = data.pointsRace(list, [10, 20]);
  assert.equal(race.dates.length, 2);
  assert.deepEqual(race.values.get(10), [7, 15]);
  assert.deepEqual(race.values.get(20), [7, 8]);
});

test('summariseCard counts rubbers, games and skips unneeded games', () => {
  const sets = [
    { playingOrder: 2, games: [{ teamOneScore: 21, teamTwoScore: 15 }, { teamOneScore: 21, teamTwoScore: 19 }, { notNeeded: true }] },
    { playingOrder: 1, games: [{ teamOneScore: 7, teamTwoScore: 21 }, { teamOneScore: 21, teamTwoScore: 18 }, { teamOneScore: 14, teamTwoScore: 21 }] },
    { playingOrder: 3, games: [{ teamOneScore: 21, teamTwoScore: 10 }, { teamOneScore: 10, teamTwoScore: 21 }] },
  ];
  const { rubbers, totals } = data.summariseCard(sets);
  assert.deepEqual(rubbers.map((r) => r.order), [1, 2, 3]);
  assert.deepEqual(totals.rubbers, [1, 1]);
  assert.equal(totals.drawn, 1);
  assert.deepEqual(totals.games, [4, 3]);
  assert.equal(rubbers[1].games[2].notNeeded, true);
});

test('playerRef and idFromLink parse API links', () => {
  assert.deepEqual(data.playerRef('/club/18/stats/398'), { clubId: 18, personId: 398 });
  assert.equal(data.playerRef(null), null);
  assert.equal(data.idFromLink('/club/18/fixture/312'), 312);
  assert.equal(data.routeFromApiLink('club/18/home'), '/club/18');
  assert.equal(data.routeFromApiLink('league/1/home'), '/league/1');
  assert.equal(data.routeFromApiLink('javascript:alert(1)'), null);
});

test('groupDivisionsByFormat puts seniors first and orders divisions', () => {
  const groups = data.groupDivisionsByFormat([
    { divisionId: 3, matchFormatId: 2, matchFormatName: 'U12 Open', name: 'Division 1', ranking: 1, junior: true },
    { divisionId: 2, matchFormatId: 1, matchFormatName: 'Open 6', name: 'Division 2', ranking: 2, junior: false },
    { divisionId: 1, matchFormatId: 1, matchFormatName: 'Open 6', name: 'Division 1', ranking: 1, junior: false },
  ]);
  assert.deepEqual(groups.map((g) => g.name), ['Open 6', 'U12 Open']);
  assert.deepEqual(groups[0].divisions.map((d) => d.divisionId), [1, 2]);
});

test('fixturesToIcs produces a valid, escaped calendar', () => {
  const ics = fixturesToIcs([fixture({ venueName: 'Hall, Main; Site' })], { calendarName: 'My, fixtures' });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.match(ics, /DTSTART;TZID=Europe\/London:20260902T193000/);
  assert.match(ics, /DTEND;TZID=Europe\/London:20260902T220000/);
  assert.match(ics, /SUMMARY:Tongham C v Eagles/);
  assert.match(ics, /LOCATION:Hall\\, Main\\; Site\\, GU11 2EY/);
  assert.match(ics, /X-WR-CALNAME:My\\, fixtures/);
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, `line too long: ${line}`);
});
