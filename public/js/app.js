// Courtside entry point: shell (navigation, theme, search) and routes.

import { h, icon } from './lib/dom.js';
import { api } from './lib/data.js';
import { currentLeagueId, leagueContext, leagues, resolveDefaultLeague } from './lib/context.js';
import { load, save } from './lib/store.js';
import { formatNumber } from './lib/format.js';
import { currentPath, replacePath, route, startRouter } from './router.js';
import { initSearch, open as openSearch } from './components/search.js';
import { emptyState, initTooltips, pageHead } from './components/ui.js';
import { aboutPage, clubsPage, fixturesPage, overview, rankingsPage, tables, venuesPage } from './views/league.js';
import { clubPage, teamPage } from './views/club.js';
import { fixturePage, playerPage } from './views/match.js';

const SECTIONS = [
  { key: '', label: 'Overview', iconName: 'home', tab: true },
  { key: 'tables', label: 'Tables', iconName: 'table', tab: true },
  { key: 'fixtures', label: 'Fixtures', iconName: 'calendar', tab: true, tabLabel: 'Matches' },
  { key: 'clubs', label: 'Clubs', iconName: 'shield', tab: true },
  { key: 'rankings', label: 'Rankings', iconName: 'chart', tip: 'Top players and pairs' },
  { key: 'venues', label: 'Venues', iconName: 'pin', tip: 'Sports halls, maps and club nights' },
  { key: 'about', label: 'About', iconName: 'info', tip: 'News, committee and past seasons' },
];

/* Theme -------------------------------------------------------------------- */

function initTheme() {
  const btn = document.getElementById('theme-toggle');
  const meta = document.querySelector('meta[name="theme-color"]');
  const apply = (theme) => {
    document.documentElement.dataset.theme = theme;
    btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    btn.dataset.tip = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
    meta?.setAttribute('content', theme === 'dark' ? '#082a22' : '#0b3f33');
  };
  apply(document.documentElement.dataset.theme || 'light');
  btn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    save('theme', next);
    apply(next);
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (!load('theme', null)) apply(e.matches ? 'dark' : 'light');
  });
}

/* Navigation ------------------------------------------------------------------ */

function activeSection(path) {
  const m = /^\/league\/\d+(?:\/([a-z]+))?/.exec(path);
  if (m) return m[1] || '';
  if (/^\/(club|team|player)/.test(path)) return 'clubs';
  if (/^\/fixture/.test(path)) return 'fixtures';
  return path === '/' ? '' : null;
}

function renderNav(path) {
  const leagueId = currentLeagueId();
  const nav = document.getElementById('primary-nav');
  const tabbar = document.getElementById('tabbar');
  const footer = document.getElementById('footer-links');
  const active = activeSection(path);

  if (!leagueId) {
    nav.replaceChildren();
    tabbar.replaceChildren();
    footer.replaceChildren();
    document.body.classList.add('no-league');
    return;
  }
  document.body.classList.remove('no-league');
  const base = `/league/${leagueId}`;
  const href = (key) => (key ? `${base}/${key}` : base);

  nav.replaceChildren(
    ...SECTIONS.map((s) => h('a', { class: 'nav-link', href: href(s.key), 'aria-current': active === s.key ? 'page' : null, 'data-tip': s.tip }, icon(s.iconName), s.label)),
  );

  const moreActive = SECTIONS.some((s) => !s.tab && s.key === active);
  tabbar.replaceChildren(
    ...SECTIONS.filter((s) => s.tab).map((s) => h('a', { class: 'tab-link', href: href(s.key), 'aria-current': active === s.key ? 'page' : null }, icon(s.iconName), s.tabLabel || s.label)),
    h('button', { type: 'button', class: 'tab-link', 'aria-current': moreActive ? 'page' : null, 'aria-haspopup': 'dialog', onclick: openMore }, icon('grid'), 'More'),
  );

  footer.replaceChildren(...SECTIONS.map((s) => h('a', { href: href(s.key), text: s.label })));
}

function openMore() {
  const sheet = document.getElementById('more-sheet');
  const leagueId = currentLeagueId();
  const base = `/league/${leagueId}`;
  const body = document.getElementById('more-body');
  body.replaceChildren(
    h(
      'ul',
      { class: 'list' },
      SECTIONS.filter((s) => !s.tab).map((s) =>
        h(
          'li',
          null,
          h(
            'a',
            { class: 'list-item', href: `${base}/${s.key}`, onclick: () => sheet.close() },
            h('span', { class: 'item-icon' }, icon(s.iconName)),
            h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: s.label }), s.tip ? h('span', { class: 'list-item-sub', text: s.tip }) : null),
            icon('chevron-right', { className: 'chev' }),
          ),
        ),
      ),
      h(
        'li',
        null,
        h(
          'button',
          {
            type: 'button',
            class: 'list-item',
            style: { width: '100%', background: 'none', border: '0', 'border-top': '1px solid var(--border)', 'text-align': 'left' },
            onclick: () => {
              sheet.close();
              openSearch();
            },
          },
          h('span', { class: 'item-icon' }, icon('search')),
          h('span', { class: 'list-item-main' }, h('span', { class: 'list-item-title', text: 'Search' }), h('span', { class: 'list-item-sub', text: 'Clubs, teams, towns and venues' })),
        ),
      ),
    ),
  );
  sheet.showModal();
}

function initSheet() {
  const sheet = document.getElementById('more-sheet');
  document.getElementById('more-close').addEventListener('click', () => sheet.close());
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) sheet.close();
  });
}

async function updateBrand() {
  const tag = document.getElementById('brand-league');
  const id = currentLeagueId();
  if (!id) {
    tag.textContent = '';
    return;
  }
  const league = await leagueContext(id).league().catch(() => null);
  tag.textContent = league?.shortName || '';
}

/* Routes ---------------------------------------------------------------------- */

async function home() {
  const id = await resolveDefaultLeague();
  if (id) {
    // Show the league overview at "/" without an extra history entry.
    replacePath('/', `/league/${id}`);
    return overview({ leagueId: id });
  }
  return chooseLeague();
}

async function chooseLeague() {
  const [list, stats] = await Promise.all([leagues(), api.aboutStats().catch(() => null)]);
  return {
    title: 'Choose a league',
    node: h(
      'div',
      { class: 'page' },
      pageHead({
        eyebrow: 'Welcome to Courtside',
        title: 'Choose your league',
        sub: stats ? `${formatNumber(stats.leagues)} leagues, ${formatNumber(stats.clubs)} clubs and ${formatNumber(stats.players)} players.` : 'Pick a league to see its tables, fixtures and results.',
      }),
      list.length
        ? h(
            'div',
            { class: 'grid grid-3' },
            list.map((l) =>
              h(
                'a',
                { class: 'card card-link club-card', href: `/league/${l.leagueId}` },
                h('div', { class: 'club-card-head' }, h('span', { class: 'item-icon avatar', 'aria-hidden': 'true' }, icon('trophy')), h('div', null, h('h2', { class: 'club-card-name', text: l.name }), h('p', { class: 'muted small', text: `${l.shortName} · ${l.sportName}` }))),
              ),
            ),
          )
        : h('div', { class: 'card' }, emptyState({ title: 'No leagues available', text: 'The league server returned no leagues. Please try again later.', iconName: 'trophy' })),
    ),
  };
}

route('/', home);
route('/leagues', chooseLeague);
route('/league/:leagueId', overview);
route('/league/:leagueId/tables', tables);
route('/league/:leagueId/fixtures', fixturesPage);
route('/league/:leagueId/clubs', clubsPage);
route('/league/:leagueId/rankings', rankingsPage);
route('/league/:leagueId/venues', venuesPage);
route('/league/:leagueId/about', aboutPage);
route('/club/:clubId', clubPage);
route('/club/:clubId/player/:personId', playerPage);
route('/team/:teamId', teamPage);
route('/fixture/:fixtureId', fixturePage);

/* Boot ----------------------------------------------------------------------- */

initTheme();
initTooltips();
initSheet();
initSearch({ context: () => (currentLeagueId() ? leagueContext(currentLeagueId()) : null) });

window.addEventListener('leaguechange', () => {
  renderNav(currentPath());
  updateBrand();
});

startRouter({
  main: document.getElementById('main'),
  onRoute: (path) => {
    renderNav(path);
    updateBrand();
  },
});

// Warm the shared league data in the background so later pages are instant.
resolveDefaultLeague()
  .then((id) => {
    if (!id) return;
    const ctx = leagueContext(id);
    ctx.fixtures().catch(() => {});
    // Club details (towns, playing nights) power search; fetch them once the page has settled.
    setTimeout(() => ctx.clubDetails().catch(() => {}), 2500);
  })
  .catch(() => {});


