// History-API router with link interception, scroll restoration and
// accessible focus management after each navigation.
//
// Routes, handlers and navigate() all work with app paths ("/league/1"); the router adds and
// removes the deployment prefix (see lib/base.js) when talking to the address bar.

import { BASE, stripBase, withBase } from './lib/base.js';
import { h } from './lib/dom.js';
import { announce, errorBox, emptyState, hideTooltip, skeleton } from './components/ui.js';

const routes = [];
let mainEl;
let onNavigate = () => {};
let renderToken = 0;
let lastPath = null;
let currentKey = null;
// The path the active handler was started for; late async work from an earlier page must not touch the URL.
let activePath = null;
const scrollPositions = new Map();

// The current app path, without the deployment prefix.
export function currentPath() {
  return stripBase(location.pathname);
}

export function route(pattern, handler) {
  const keys = [];
  const regex = new RegExp(
    `^${pattern.replace(/\/:([a-zA-Z]+)/g, (_, key) => {
      keys.push(key);
      return '/(\\d+)';
    })}/?$`,
    'i',
  );
  routes.push({ regex, keys, handler });
}

function match(pathname) {
  for (const r of routes) {
    const m = r.regex.exec(pathname);
    if (m) {
      const params = {};
      r.keys.forEach((k, i) => {
        params[k] = Number(m[i + 1]);
      });
      return { handler: r.handler, params };
    }
  }
  return null;
}

function stateKey() {
  if (!history.state?.key) history.replaceState({ ...history.state, key: Math.random().toString(36).slice(2) }, '');
  return history.state.key;
}

export function navigate(href, { replace = false } = {}) {
  const url = new URL(href, location.origin);
  if (url.origin !== location.origin) {
    location.href = href;
    return;
  }
  scrollPositions.set(currentKey || stateKey(), window.scrollY);
  const state = { key: Math.random().toString(36).slice(2) };
  const target = withBase(url.pathname) + url.search + url.hash;
  if (replace) history.replaceState(state, '', target);
  else history.pushState(state, '', target);
  render({ scroll: 'top' });
}

// Update the query string without re-rendering (filters, tabs). Ignored once the user has moved on.
export function setQuery(params) {
  if (activePath !== null && currentPath() !== activePath) return;
  const url = new URL(location.href);
  for (const [k, v] of Object.entries(params)) {
    if (v == null || v === '' || v === false) url.searchParams.delete(k);
    else url.searchParams.set(k, String(v));
  }
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
}

export function query() {
  return new URLSearchParams(location.search);
}

// Replace the current URL, but only if the user is still on the page that asked.
export function replacePath(fromPath, toPath) {
  if (currentPath() !== fromPath) return false;
  history.replaceState(history.state, '', withBase(toPath));
  activePath = stripBase(new URL(toPath, location.origin).pathname);
  lastPath = activePath;
  return true;
}

function elementForHash(hash) {
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
}

function focusHeading() {
  const heading = mainEl.querySelector('h1');
  const target = heading || mainEl;
  if (heading) heading.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}

async function render({ scroll } = {}) {
  const token = ++renderToken;
  const path = currentPath();
  const samePage = path === lastPath;
  lastPath = path;
  activePath = path;
  currentKey = stateKey();
  hideTooltip();

  const found = match(path);
  if (!samePage) window.dispatchEvent(new Event('courtside:navigate'));
  onNavigate(path);

  let slowTimer;
  if (!samePage) {
    slowTimer = setTimeout(() => {
      if (token === renderToken) mainEl.replaceChildren(skeleton('page'));
    }, 120);
  }
  mainEl.classList.add('is-busy');

  let content;
  let title;
  try {
    if (!found) throw Object.assign(new Error('Page not found'), { kind: 'not-found' });
    const result = await found.handler(found.params, query());
    if (token !== renderToken) return;
    content = result.node;
    title = result.title;
  } catch (err) {
    if (token !== renderToken) return;
    if (err.kind !== 'not-found') console.error(err);
    title = err.kind === 'not-found' ? 'Page not found' : 'Something went wrong';
    content = errorPage(err);
  } finally {
    clearTimeout(slowTimer);
  }

  mainEl.classList.remove('is-busy');
  mainEl.replaceChildren(content);
  document.title = title ? `${title} · Courtside` : 'Courtside';

  const key = stateKey();
  if (scroll === 'restore' && scrollPositions.has(key)) {
    const y = scrollPositions.get(key);
    requestAnimationFrame(() => window.scrollTo(0, y));
  } else if (location.hash) {
    elementForHash(location.hash)?.scrollIntoView();
  } else if (scroll === 'top') {
    window.scrollTo(0, 0);
  }

  if (scroll !== 'initial') {
    focusHeading();
    announce(`${title || 'Page'} loaded`);
  }
}

function errorPage(err) {
  if (err.kind === 'not-found') {
    return h(
      'div',
      { class: 'page' },
      h(
        'div',
        { class: 'card' },
        emptyState({
          title: "We couldn't find that page",
          text: err.message && err.message !== 'Page not found' ? err.message : 'The link may be out of date, or the page may have moved. Try searching instead.',
          iconName: 'search',
          action: h('a', { class: 'btn btn-primary', href: '/', text: 'Back to the overview' }),
        }),
      ),
      h('h1', { class: 'sr-only', text: 'Page not found' }),
    );
  }
  return h('div', { class: 'page' }, h('h1', { class: 'page-title', text: 'Something went wrong' }), errorBox(err, () => render({ scroll: 'none' })));
}

export function rerender() {
  lastPath = null;
  return render({ scroll: 'none' });
}

export function startRouter({ main, onRoute }) {
  mainEl = main;
  onNavigate = onRoute || onNavigate;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]');
    if (!a || a.target || a.hasAttribute('download')) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    const path = stripBase(url.pathname);
    // Leave links outside the app (other sites on this host) and API downloads to the browser.
    if ((BASE && path === url.pathname) || path.startsWith('/api/')) return;
    e.preventDefault();
    if (url.pathname === location.pathname && url.search === location.search && url.hash) {
      elementForHash(url.hash)?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    navigate(path + url.search + url.hash);
  });

  window.addEventListener('popstate', () => {
    // Remember where we were on the page being left, so Forward can restore it too.
    if (currentKey) scrollPositions.set(currentKey, window.scrollY);
    lastPath = null;
    render({ scroll: 'restore' });
  });
  window.addEventListener('pagehide', () => scrollPositions.set(currentKey || stateKey(), window.scrollY));

  render({ scroll: 'initial' });
}
