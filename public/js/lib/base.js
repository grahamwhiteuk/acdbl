// The URL prefix the app is served under (e.g. "/acdbl" behind a reverse proxy, "" at the root).
// Worked out from where this module was loaded, so it always matches the page's own asset URLs.
// App code uses root-relative paths ("/league/1"); these helpers map them to and from real URLs.

export const BASE =
  typeof location !== 'undefined' && /^https?:$/.test(new URL(import.meta.url).protocol)
    ? new URL('../../', import.meta.url).pathname.replace(/\/$/, '')
    : '';

// "/league/1" -> "/acdbl/league/1". Leaves external, protocol-relative and already-prefixed URLs alone.
export function withBase(path) {
  const p = String(path);
  if (!BASE || !p.startsWith('/') || p.startsWith('//')) return p;
  if (p === BASE || p.startsWith(`${BASE}/`) || p.startsWith(`${BASE}?`) || p.startsWith(`${BASE}#`)) return p;
  return `${BASE}${p}`;
}

// "/acdbl/league/1" -> "/league/1"
export function stripBase(pathname) {
  if (!BASE) return pathname;
  if (pathname === BASE) return '/';
  return pathname.startsWith(`${BASE}/`) ? pathname.slice(BASE.length) : pathname;
}
