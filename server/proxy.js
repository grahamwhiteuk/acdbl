// Read-only, allow-listed, caching proxy in front of the Meet and Play API.
//
// The upstream API only allows CORS from its own origin, so the browser talks
// to /api/* on this server instead. Only the public GET endpoints are
// forwarded; anything needing a login (user, messages, admin, ...) is refused.

import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const ID = '\\d{1,9}';
// A single percent-encoded path segment (search terms).
const TERM = "[A-Za-z0-9%._~!'()*-]{1,120}";

const ROUTES = [
  'about/stats',
  'sports',
  `sports/${ID}`,
  'sports/playerattributes',
  'sports/fixtureattributes',
  `sports/fixtureattributes/${ID}`,
  `search/leagues/name/${TERM}`,
  `search/clubs/name/${TERM}`,
  `search/clubs/location/${TERM}`,
  `leagues/sport/${ID}`,
  `leagues/${ID}`,
  `league/${ID}/(?:formats|seniorformats|seniorformatsarchive|fixtures|fixtureattributes|officers|attributes|venues|history|clubs|divisions|divisionsarchive|divisionswithteams|divisionswithteamsarchive)`,
  `league/${ID}/sessions/${ID}`,
  `league/${ID}/division/${ID}/fixtures`,
  `league/${ID}/reports/(?:outstandingresults|missingfixtures)`,
  `clubs/${ID}`,
  `club/${ID}/(?:leagues|teams|fixtures|fixtureattributes|officers|matchresults|attributes|players|divisions|divisionsinleagues|sessions)`,
  `club/${ID}/teamsinleague/${ID}`,
  `club/${ID}/division/${ID}/fixtures`,
  `fixture/exportacdbl/${ID}`,
  `division/${ID}/(?:table|teams)`,
  `team/${ID}/(?:players|captains|fixtures)`,
  `player/${ID}/clubs`,
  `player/${ID}/${ID}/(?:teamsplayed|results)`,
  `fixture/${ID}`,
  `fixture/result/${ID}`,
  `matchcard/${ID}`,
  `fixture/stats/${ID}`,
  'venue',
  `notes/(?:league|club)/${ID}`,
];

const ALLOWED = new RegExp(`^(?:${ROUTES.join('|')})$`, 'i');

// Data that changes as results come in gets a short TTL; reference data a long one.
const VOLATILE = /(fixture|table|result|stats|notes|reports|players|captains|export)/i;

export function isAllowedPath(path) {
  if (!ALLOWED.test(path)) return false;
  for (const segment of path.split('/')) {
    let decoded;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return false;
    }
    // Block dot-segments (including %2e%2e, which URL parsing would resolve) and smuggled separators.
    if (/^\.+$/.test(decoded) || /[/\\]/.test(decoded)) return false;
  }
  return true;
}

class ProxyError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const isOk = (status) => status >= 200 && status < 300;

export function createProxy({
  upstream,
  fetchImpl = globalThis.fetch,
  shortTtlMs = 60_000,
  longTtlMs = 10 * 60_000,
  negativeTtlMs = 60_000,
  staleMs = 60 * 60_000,
  timeoutMs = 15_000,
  maxEntries = 1000,
  maxCacheBytes = 64 * 1024 * 1024,
  maxBodyBytes = 4 * 1024 * 1024,
  maxConcurrent = 16,
  maxQueued = 200,
} = {}) {
  const base = new URL(upstream.endsWith('/') ? upstream : `${upstream}/`);
  const cache = new Map();
  const inflight = new Map();
  let cacheBytes = 0;

  const sizeOf = (entry) => entry.body.length + (entry.gz?.length || 0) + 256;

  function forget(key) {
    const old = cache.get(key);
    if (!old) return;
    cacheBytes -= sizeOf(old);
    cache.delete(key);
  }

  function remember(key, entry) {
    forget(key);
    cache.set(key, entry);
    cacheBytes += sizeOf(entry);
    while (cache.size > maxEntries || cacheBytes > maxCacheBytes) forget(cache.keys().next().value);
  }

  // Bounded concurrency towards upstream, so a burst of requests can't flood it.
  let active = 0;
  const queue = [];
  function acquire() {
    if (active < maxConcurrent) {
      active++;
      return Promise.resolve();
    }
    if (queue.length >= maxQueued) return Promise.reject(new ProxyError(503, 'The server is busy. Please try again in a moment.'));
    return new Promise((resolve) => queue.push(resolve));
  }
  function release() {
    const next = queue.shift();
    if (next) next();
    else active--;
  }

  async function readBody(response) {
    const declared = Number(response.headers.get('content-length'));
    if (declared > maxBodyBytes) throw new ProxyError(502, 'The league server sent an unexpectedly large response.');
    if (!response.body) return Buffer.alloc(0);
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maxBodyBytes) throw new ProxyError(502, 'The league server sent an unexpectedly large response.');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function fetchUpstream(path) {
    await acquire();
    try {
      const response = await fetchImpl(new URL(path, base), {
        headers: { accept: 'application/json, text/csv;q=0.9, */*;q=0.1' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await readBody(response);
      return {
        status: response.status,
        type: response.headers.get('content-type'),
        disposition: response.headers.get('content-disposition'),
        body,
        gz: body.length > 1024 ? gzipSync(body) : null,
        etag: `"${createHash('sha1').update(body).digest('base64url').slice(0, 20)}"`,
      };
    } finally {
      release();
    }
  }

  function load(key, path) {
    let pending = inflight.get(key);
    if (!pending) {
      pending = fetchUpstream(path)
        .then((entry) => {
          const now = Date.now();
          if (isOk(entry.status)) {
            const ttl = VOLATILE.test(path) ? shortTtlMs : longTtlMs;
            entry.maxAge = Math.round(ttl / 2000);
            entry.expires = now + ttl;
            entry.staleUntil = entry.expires + staleMs;
            remember(key, entry);
          } else if (entry.status === 404 || (entry.status === 500 && entry.body.length === 0)) {
            // Unknown ids: remember briefly so repeated lookups don't each reach upstream,
            // but never replace a good entry that could still be served stale.
            const previous = cache.get(key);
            if (!previous || !isOk(previous.status) || previous.staleUntil <= now) {
              entry.expires = now + negativeTtlMs;
              entry.staleUntil = entry.expires;
              remember(key, entry);
            }
          }
          return entry;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, pending);
    }
    return pending;
  }

  function sendJson(res, status, payload, extra = {}) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra });
    res.end(JSON.stringify(payload));
  }

  async function handle(req, res, url) {
    const path = url.pathname.replace(/^\/api\/?/, '');
    if (!isAllowedPath(path)) {
      sendJson(res, 404, { error: 'This API route is not available through the proxy.' });
      return;
    }

    const key = path.toLowerCase();
    const now = Date.now();
    const cached = cache.get(key);
    const canServeStale = cached && isOk(cached.status) && cached.staleUntil > now;
    let entry = cached;
    let cacheState = 'HIT';

    if (!entry || entry.expires <= now) {
      try {
        entry = await load(key, path);
        cacheState = 'MISS';
        // Upstream is having trouble: a slightly old answer beats an error page.
        if (entry.status >= 500 && canServeStale) {
          entry = cached;
          cacheState = 'STALE';
        }
      } catch (err) {
        if (canServeStale) {
          entry = cached;
          cacheState = 'STALE';
        } else {
          const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
          const status = err instanceof ProxyError ? err.status : timedOut ? 504 : 502;
          const message = err instanceof ProxyError ? err.message : timedOut ? 'The league server took too long to respond.' : 'The league server could not be reached.';
          sendJson(res, status, { error: message }, status === 503 ? { 'retry-after': '5' } : {});
          return;
        }
      }
    }

    const headers = { 'x-cache': cacheState };
    if (entry.type) headers['content-type'] = entry.type;
    if (entry.disposition) headers['content-disposition'] = entry.disposition;

    if (!isOk(entry.status)) {
      // Never relay upstream error bodies (e.g. HTML error pages) from our origin.
      // The upstream answers unknown league/club ids with an empty 500, so report those as 404.
      const notFound = entry.status === 404 || (entry.status === 500 && entry.body.length === 0);
      sendJson(res, notFound ? 404 : entry.status >= 500 ? 502 : entry.status, { error: notFound ? 'Not found.' : 'The league server returned an error.' }, { 'x-cache': cacheState });
      return;
    }

    headers['cache-control'] = `public, max-age=${entry.maxAge}`;
    headers.etag = entry.etag;
    headers.vary = 'accept-encoding';

    if (req.headers['if-none-match'] === entry.etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }

    let body = entry.body;
    if (entry.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      headers['content-encoding'] = 'gzip';
      body = entry.gz;
    }
    headers['content-length'] = body.length;
    res.writeHead(entry.status, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  return { handle, cache };
}
