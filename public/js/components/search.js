// Command-palette style search: pages, clubs, towns, venues and teams.
// Local data gives instant results; the API's club/location search fills in the rest.

import { debounce, h, icon } from '../lib/dom.js';
import { api, routeFromApiLink, teamLabel } from '../lib/data.js';
import { normalise } from '../lib/format.js';
import { navigate } from '../router.js';

let dialog;
let input;
let results;
let items = [];
let active = 0;
let getContext = () => null;
let requestId = 0;
let returnFocus = null;

const PAGES = [
  { title: 'Overview', sub: 'This week, latest results and division leaders', href: '', iconName: 'home', words: 'home dashboard summary' },
  { title: 'League tables', sub: 'Standings for every division', href: '/tables', iconName: 'table', words: 'standings divisions positions' },
  { title: 'Fixtures & results', sub: 'Every match this season', href: '/fixtures', iconName: 'calendar', words: 'matches schedule results scores calendar' },
  { title: 'Clubs', sub: 'Every club in the league', href: '/clubs', iconName: 'shield', words: 'teams' },
  { title: 'Player rankings', sub: 'Top players and pairs by format', href: '/rankings', iconName: 'chart', words: 'stats statistics players pairs best' },
  { title: 'Venues', sub: 'Sports halls, maps and club nights', href: '/venues', iconName: 'pin', words: 'halls locations maps directions sessions club nights' },
  { title: 'About the league', sub: 'News, committee and seasons', href: '/about', iconName: 'info', words: 'news officers committee contact history seasons archive' },
  { title: 'Results due', sub: 'Matches still waiting for a score', href: '/fixtures?show=due', iconName: 'alert', words: 'outstanding missing overdue' },
];

function score(haystack, needle) {
  const text = normalise(haystack);
  if (!needle) return 0;
  if (text === needle) return 100;
  if (text.startsWith(needle)) return 80;
  if (text.split(/[\s/&-]+/).some((w) => w.startsWith(needle))) return 60;
  if (text.includes(needle)) return 40;
  return 0;
}

function highlight(text, needle) {
  if (!needle) return text;
  const norm = normalise(text);
  const idx = norm.indexOf(needle);
  if (idx < 0) return text;
  return [text.slice(0, idx), h('mark', { text: text.slice(idx, idx + needle.length) }), text.slice(idx + needle.length)];
}

async function localResults(q) {
  const ctx = getContext();
  const needle = normalise(q.trim());
  const groups = [];
  const base = ctx ? `/league/${ctx.id}` : null;

  const pages = PAGES.filter((p) => base || p.href === '')
    .map((p) => ({ ...p, href: `${base || ''}${p.href}` || '/', s: needle ? Math.max(score(p.title, needle), score(p.words, needle) - 20) : 1 }))
    .filter((p) => p.s > 0)
    .sort((a, b) => b.s - a.s);

  if (!ctx) return { groups: pages.length ? [{ label: 'Pages', items: pages }] : [], needle };

  const [clubs, venues, teams] = await Promise.all([
    ctx.clubDetails().catch(() => ctx.clubs()).catch(() => []),
    ctx.venues().catch(() => []),
    needle.length >= 2 ? ctx.fixtures().then(teamsFromFixtures).catch(() => []) : [],
  ]);

  if (!needle) {
    groups.push({ label: 'Jump to', items: pages });
    groups.push({
      label: 'Clubs',
      items: clubs.slice(0, 6).map((c) => ({ title: c.name, sub: c.basedIn ? capitalise(c.basedIn) : null, href: `/club/${c.clubId}`, iconName: 'shield' })),
    });
    return { groups, needle };
  }

  const clubHits = clubs
    .map((c) => ({ c, s: Math.max(score(c.name, needle), score(c.shortName || '', needle), score(c.basedIn?.replace(/^based in /i, '') || '', needle) - 15) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 8)
    .map(({ c }) => ({ title: c.name, sub: c.basedIn ? capitalise(c.basedIn) : null, href: `/club/${c.clubId}`, iconName: 'shield' }));

  const teamHits = teams
    .map((t) => ({ t, s: score(t.label, needle) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 6)
    .map(({ t }) => ({ title: t.label, sub: t.format, href: `/team/${t.id}`, iconName: 'users' }));

  const venueHits = venues
    .map((v) => ({ v, s: Math.max(score(v.name, needle), score(v.town || '', needle) - 5, score(v.postcode || '', needle)) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 6)
    .map(({ v }) => ({ title: v.name, sub: [v.town, v.postcode].filter(Boolean).join(' · '), href: `${base}/venues#venue-${v.id}`, iconName: 'pin' }));

  if (pages.length) groups.push({ label: 'Pages', items: pages.slice(0, 4) });
  if (clubHits.length) groups.push({ label: 'Clubs', items: clubHits });
  if (teamHits.length) groups.push({ label: 'Teams', items: teamHits });
  if (venueHits.length) groups.push({ label: 'Venues', items: venueHits });
  return { groups, needle };
}

function teamsFromFixtures(fixtures) {
  const map = new Map();
  for (const f of fixtures) {
    for (const side of ['home', 'away']) {
      const id = f[`${side}TeamId`];
      if (map.has(id)) continue;
      map.set(id, {
        id,
        label: teamLabel(f[`${side}ClubShortName`], f[`${side}TeamName`], f.matchFormatName),
        format: `${f.matchFormatName} · ${f.divisionName}`,
      });
    }
  }
  return [...map.values()];
}

function capitalise(text) {
  const t = String(text || '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function renderGroups(groups, needle, { loading = false } = {}) {
  items = [];
  const nodes = [];
  for (const g of groups) {
    if (!g.items.length) continue;
    nodes.push(h('div', { class: 'palette-group', role: 'presentation', text: g.label }));
    for (const item of g.items) {
      const index = items.length;
      const el = h(
        'a',
        {
          class: 'palette-item',
          href: item.href,
          role: 'option',
          id: `palette-opt-${index}`,
          'aria-selected': 'false',
          tabindex: '-1',
          onpointermove: () => setActive(index, false),
          onclick: (e) => {
            e.preventDefault();
            choose(index);
          },
        },
        h('span', { class: 'item-icon' }, icon(item.iconName || 'arrow-right')),
        h('span', { class: 'item-main' }, h('span', { class: 'item-title' }, highlight(item.title, needle)), item.sub ? h('span', { class: 'item-sub', text: item.sub }) : null),
        h('span', { class: 'item-enter' }, icon('arrow-right')),
      );
      items.push({ ...item, el });
      nodes.push(el);
    }
  }
  if (loading) nodes.push(h('div', { class: 'palette-loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Searching all clubs and towns…'));
  if (!items.length && !loading) nodes.push(h('div', { class: 'palette-empty', text: needle ? `Nothing matches “${input.value.trim()}”. Try a club name, town or venue.` : 'Start typing to search.' }));
  results.replaceChildren(...nodes);
  setActive(Math.min(active, Math.max(0, items.length - 1)), false);
}

function setActive(index, scroll = true) {
  active = index;
  items.forEach((item, i) => item.el.setAttribute('aria-selected', String(i === index)));
  const current = items[index];
  if (current) {
    input.setAttribute('aria-activedescendant', current.el.id);
    if (scroll) current.el.scrollIntoView({ block: 'nearest' });
  } else input.removeAttribute('aria-activedescendant');
}

function choose(index) {
  const item = items[index];
  if (!item) return;
  close();
  navigate(item.href);
}

async function remoteResults(q, local) {
  const known = new Set(local.groups.flatMap((g) => g.items.map((i) => i.href)));
  const [byName, byPlace, leagues] = await Promise.all([
    api.searchClubsByName(q).catch(() => []),
    api.searchClubsByLocation(q).catch(() => []),
    api.searchLeagues(q).catch(() => []),
  ]);
  const extra = [];
  const add = (list, sub) => {
    for (const r of list || []) {
      const href = routeFromApiLink(r.link);
      if (!href || known.has(href)) continue;
      known.add(href);
      const isLeague = href.startsWith('/league/');
      extra.push({ title: r.display, sub: isLeague ? 'League' : sub, href, iconName: isLeague ? 'trophy' : 'shield' });
    }
  };
  add(leagues, 'League');
  add(byName, 'Club');
  add(byPlace, `Club based in or near ${q}`);
  return extra;
}

const runSearch = debounce(async () => {
  const id = ++requestId;
  const q = input.value;
  const local = await localResults(q);
  if (id !== requestId) return;
  const needle = local.needle;
  const wantRemote = needle.length >= 3;
  renderGroups(local.groups, needle, { loading: wantRemote });
  if (!wantRemote) return;
  const extra = await remoteResults(q.trim(), local);
  if (id !== requestId) return;
  const groups = extra.length ? [...local.groups, { label: 'More from the league server', items: extra }] : local.groups;
  renderGroups(groups, needle);
}, 120);

export function open(initial = '') {
  if (dialog.open) return;
  returnFocus = document.activeElement;
  input.value = initial;
  active = 0;
  dialog.showModal();
  input.focus();
  runSearch();
}

export function close() {
  if (dialog.open) dialog.close();
}

export function initSearch({ context }) {
  getContext = context;
  dialog = document.getElementById('palette');
  input = document.getElementById('palette-input');
  results = document.getElementById('palette-results');

  document.getElementById('search-trigger').addEventListener('click', () => open());
  document.getElementById('palette-close').addEventListener('click', close);
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });
  dialog.addEventListener('close', () => {
    requestId++;
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  });

  input.addEventListener('input', () => {
    active = 0;
    runSearch();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length) setActive((active + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length) setActive((active - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(active);
    }
  });

  document.addEventListener('keydown', (e) => {
    const target = e.target;
    const typing = target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
    if (((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) && !dialog.open) {
      e.preventDefault();
      open();
    }
  });
}
