import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { createApp, normaliseBasePath } from '../server/server.js';
import { isAllowedPath } from '../server/proxy.js';

function fakeUpstream(routes) {
  const calls = [];
  const fetchImpl = async (url) => {
    const path = new URL(url).pathname.slice(1);
    calls.push(path);
    const handler = routes[path];
    if (!handler) return new Response('', { status: 404 });
    if (handler instanceof Error) throw handler;
    const { status = 200, body = '', type = 'application/json; charset=utf-8', headers = {} } = handler;
    return new Response(status === 204 ? null : body, { status, headers: { 'content-type': type, ...headers } });
  };
  return { calls, fetchImpl };
}

async function withServer(routes, fn, options = {}) {
  const upstream = fakeUpstream(routes);
  const { server } = createApp({ upstream: 'https://upstream.test', fetchImpl: upstream.fetchImpl, ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base, upstream);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('allow-list accepts public read endpoints regardless of case', () => {
  for (const path of [
    'about/stats',
    'Leagues/1',
    'league/1/Divisions',
    'League/1/fixtures',
    'league/1/division/40/fixtures',
    'division/40/table',
    'Clubs/18',
    'club/18/players',
    'Club/18/Sessions',
    'team/57/players',
    'fixture/673',
    'fixture/result/673',
    'Fixture/Stats/26',
    'player/18/398/results',
    'notes/league/1',
    'search/clubs/name/Tong%20ham',
    'fixture/exportacdbl/18',
  ]) {
    assert.equal(isAllowedPath(path), true, path);
  }
});

test('allow-list rejects authenticated, write and malformed paths', () => {
  for (const path of [
    'user/login',
    'user/token',
    'messages/user',
    'admin/pendingapprovals',
    'Player/Fixtures',
    'favourites',
    'fixture/add',
    'players/18/398',
    'calendar/club/18',
    'search/clubs/name/..',
    'search/clubs/name/%2e%2e',
    'search/clubs/name/a%2Fb',
    'search/clubs/name/%E0%A4%A',
    'Leagues/abc',
    'Leagues/1/../../user/token',
    '',
  ]) {
    assert.equal(isAllowedPath(path), false, path);
  }
});

test('proxies allowed GET requests and caches them', async () => {
  await withServer({ 'about/stats': { body: '{"leagues":1}' } }, async (base, upstream) => {
    const first = await fetch(`${base}/api/about/stats`);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('x-cache'), 'MISS');
    assert.deepEqual(await first.json(), { leagues: 1 });

    const second = await fetch(`${base}/api/About/Stats`);
    assert.equal(second.headers.get('x-cache'), 'HIT');
    assert.equal(upstream.calls.length, 1);

    const etag = second.headers.get('etag');
    const revalidated = await fetch(`${base}/api/about/stats`, { headers: { 'if-none-match': etag } });
    assert.equal(revalidated.status, 304);
  });
});

test('collapses concurrent requests for the same resource', async () => {
  await withServer({ 'Sports': { body: '[]' } }, async (base, upstream) => {
    await Promise.all(Array.from({ length: 5 }, () => fetch(`${base}/api/Sports`).then((r) => r.text())));
    assert.equal(upstream.calls.length, 1);
  });
});

test('gzips large responses when the client accepts it', async () => {
  const big = JSON.stringify(Array.from({ length: 200 }, (_, i) => ({ id: i, name: 'Badminton club' })));
  await withServer({ 'venue': { body: big } }, async (base) => {
    const http = await import('node:http');
    const { headers, body } = await new Promise((resolve, reject) => {
      http
        .get(`${base}/api/venue`, { headers: { 'accept-encoding': 'gzip' } }, (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
        })
        .on('error', reject);
    });
    assert.equal(headers['content-encoding'], 'gzip');
    assert.equal(gunzipSync(body).toString(), big);
  });
});

test('maps the upstream empty-500 "unknown id" to a briefly cached 404', async () => {
  await withServer({ 'Leagues/999': { status: 500, body: '' } }, async (base, upstream) => {
    const a = await fetch(`${base}/api/Leagues/999`);
    assert.equal(a.status, 404);
    assert.match(a.headers.get('content-type'), /application\/json/);
    await fetch(`${base}/api/Leagues/999`);
    assert.equal(upstream.calls.length, 1);
  });
});

test('never relays upstream error bodies and does not cache real server errors', async () => {
  const routes = { 'Sports': { status: 503, body: '<html><script>alert(1)</script></html>', type: 'text/html' } };
  await withServer(routes, async (base, upstream) => {
    const res = await fetch(`${base}/api/Sports`);
    assert.equal(res.status, 502);
    assert.match(res.headers.get('content-type'), /application\/json/);
    assert.doesNotMatch(await res.text(), /script/);
    await fetch(`${base}/api/Sports`);
    assert.equal(upstream.calls.length, 2);
  });
});

test('serves stale data when upstream fails with a 5xx or is unreachable', async () => {
  let mode = 'ok';
  const fetchImpl = async () => {
    if (mode === 'down') throw new TypeError('fetch failed');
    if (mode === '503') return new Response('busy', { status: 503 });
    return new Response('{"leagues":1}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const { createProxy } = await import('../server/proxy.js');
  const proxy = createProxy({ upstream: 'https://upstream.test', fetchImpl, longTtlMs: 0, shortTtlMs: 0 });
  const http = await import('node:http');
  const server = http.createServer((req, res) => proxy.handle(req, res, new URL(req.url, 'http://x')));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/about/stats`;
  try {
    assert.equal((await fetch(url)).headers.get('x-cache'), 'MISS');
    mode = '503';
    const stale = await fetch(url);
    assert.equal(stale.status, 200);
    assert.equal(stale.headers.get('x-cache'), 'STALE');
    mode = 'down';
    const staleAgain = await fetch(url);
    assert.equal(staleAgain.status, 200);
    assert.deepEqual(await staleAgain.json(), { leagues: 1 });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('rejects oversized upstream bodies', async () => {
  const { createProxy } = await import('../server/proxy.js');
  const fetchImpl = async () => new Response('x'.repeat(5000), { status: 200 });
  const proxy = createProxy({ upstream: 'https://upstream.test', fetchImpl, maxBodyBytes: 1000 });
  const http = await import('node:http');
  const server = http.createServer((req, res) => proxy.handle(req, res, new URL(req.url, 'http://x')));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/venue`);
    assert.equal(res.status, 502);
    assert.equal(proxy.cache.size, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('limits concurrent upstream requests and sheds load when the queue is full', async () => {
  const { createProxy } = await import('../server/proxy.js');
  let active = 0;
  let peak = 0;
  const fetchImpl = async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 20));
    active--;
    return new Response('{}', { status: 200 });
  };
  const proxy = createProxy({ upstream: 'https://upstream.test', fetchImpl, maxConcurrent: 2, maxQueued: 3 });
  const http = await import('node:http');
  const server = http.createServer((req, res) => proxy.handle(req, res, new URL(req.url, 'http://x')));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    const statuses = await Promise.all(Array.from({ length: 8 }, (_, i) => fetch(`http://127.0.0.1:${port}/api/fixture/${i + 1}`).then((r) => r.status)));
    assert.equal(peak, 2);
    assert.equal(statuses.filter((s) => s === 200).length, 5);
    assert.equal(statuses.filter((s) => s === 503).length, 3);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('keeps the cache within its byte budget', async () => {
  const { createProxy } = await import('../server/proxy.js');
  const fetchImpl = async () => new Response('y'.repeat(400), { status: 200 });
  const proxy = createProxy({ upstream: 'https://upstream.test', fetchImpl, maxCacheBytes: 2000 });
  const http = await import('node:http');
  const server = http.createServer((req, res) => proxy.handle(req, res, new URL(req.url, 'http://x')));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    for (let i = 1; i <= 10; i++) await fetch(`http://127.0.0.1:${port}/api/fixture/${i}`).then((r) => r.text());
    assert.ok(proxy.cache.size < 10 && proxy.cache.size > 0, `cache size ${proxy.cache.size}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('passes 204 through', async () => {
  await withServer({ 'fixture/1': { status: 204 } }, async (base) => {
    const res = await fetch(`${base}/api/fixture/1`);
    assert.equal(res.status, 204);
  });
});

test('reports an unreachable upstream as 502', async () => {
  await withServer({ 'Sports': new TypeError('fetch failed') }, async (base) => {
    const res = await fetch(`${base}/api/Sports`);
    assert.equal(res.status, 502);
    assert.match((await res.json()).error, /could not be reached/);
  });
});

test('refuses disallowed routes and non-GET methods', async () => {
  await withServer({}, async (base, upstream) => {
    assert.equal((await fetch(`${base}/api/user/token`)).status, 404);
    assert.equal((await fetch(`${base}/api/about/stats`, { method: 'POST', body: '{}' })).status, 405);
    assert.equal(upstream.calls.length, 0);
  });
});

test('serves the SPA shell for client routes and blocks dotfiles/traversal', async () => {
  await withServer({}, async (base) => {
    const page = await fetch(`${base}/league/1/tables`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(await page.text(), /<title>Courtside/);

    assert.equal((await fetch(`${base}/js/app.js`)).status, 200);
    assert.equal((await fetch(`${base}/missing.js`)).status, 404);
    assert.equal((await fetch(`${base}/.env`)).status, 404);
    assert.equal((await fetch(`${base}/%2e%2e/package.json`)).status, 404);
  });
});

test('normalises the base path', () => {
  assert.equal(normaliseBasePath(undefined), '');
  assert.equal(normaliseBasePath('/'), '');
  assert.equal(normaliseBasePath('acdbl'), '/acdbl');
  assert.equal(normaliseBasePath('/acdbl/'), '/acdbl');
  assert.equal(normaliseBasePath('/apps/acdbl'), '/apps/acdbl');
  assert.throws(() => normaliseBasePath('/a/../b'));
  assert.throws(() => normaliseBasePath('/a"b'));
});

test('serves the app under a base path, with or without the prefix on requests', async () => {
  await withServer(
    { 'leagues/1': { body: '{"leagueId":1}' } },
    async (base) => {
      const bare = await fetch(`${base}/acdbl?x=1`, { redirect: 'manual' });
      assert.equal(bare.status, 301);
      assert.equal(bare.headers.get('location'), '/acdbl/?x=1');

      const page = await fetch(`${base}/acdbl/league/1/tables`);
      assert.equal(page.status, 200);
      const html = await page.text();
      assert.match(html, /<script type="module" src="\/acdbl\/js\/app\.js">/);
      assert.match(html, /<link rel="stylesheet" href="\/acdbl\/css\/app\.css">/);
      assert.match(html, /<a class="brand" href="\/acdbl\/"/);
      assert.match(html, /href="#main"/);
      assert.doesNotMatch(html, /(src|href)="\/(?!acdbl\/)/);

      assert.equal((await fetch(`${base}/acdbl/js/app.js`)).status, 200);
      assert.equal((await fetch(`${base}/acdbl/api/leagues/1`)).status, 200);
      assert.equal((await fetch(`${base}/acdbl/healthz`)).status, 200);

      // A proxy that strips the prefix still works.
      assert.equal((await fetch(`${base}/js/app.js`)).status, 200);
      assert.equal((await fetch(`${base}/api/leagues/1`)).status, 200);
      assert.match(await (await fetch(`${base}/league/1`)).text(), /src="\/acdbl\/js\/app\.js"/);
    },
    { basePath: '/acdbl' },
  );
});
