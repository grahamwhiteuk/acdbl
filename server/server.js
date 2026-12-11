// Courtside: serves the single-page app and proxies the public Meet and Play API.

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createProxy } from './proxy.js';
import { createStatic } from './static.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_UPSTREAM = 'https://productionmeetandplaycoukapi.azurewebsites.net';

const SECURITY_HEADERS = {
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

// "acdbl", "/acdbl/" -> "/acdbl"; "", "/" -> "".
export function normaliseBasePath(value) {
  const trimmed = String(value || '').trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) return '';
  if (!/^[A-Za-z0-9._~\-/]+$/.test(trimmed) || trimmed.split('/').some((seg) => !seg || seg.startsWith('.'))) {
    throw new Error(`Invalid BASE_PATH: ${value}`);
  }
  return `/${trimmed}`;
}

export function createApp({ upstream = DEFAULT_UPSTREAM, publicDir = path.join(here, '..', 'public'), basePath = '', fetchImpl, log = () => {} } = {}) {
  const base = normaliseBasePath(basePath);
  const proxy = createProxy({ upstream, fetchImpl });
  const serveStatic = createStatic({ root: publicDir, basePath: base });

  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    res.on('finish', () => log(`${req.method} ${req.url} ${res.statusCode} ${Date.now() - started}ms`));

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
      return;
    }

    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      res.writeHead(400).end();
      return;
    }

    if (base) {
      // Behind a reverse proxy at e.g. /acdbl/. Accept requests with the prefix (proxy passes the
      // path through) or without it (proxy strips it); either way the app sees root-relative paths.
      if (url.pathname === base) {
        res.writeHead(301, { location: `${base}/${url.search}`, 'cache-control': 'no-cache' });
        res.end();
        return;
      }
      if (url.pathname.startsWith(`${base}/`)) url.pathname = url.pathname.slice(base.length);
    }

    try {
      if (url.pathname === '/healthz') {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        res.end('ok');
      } else if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        await proxy.handle(req, res, url);
      } else {
        await serveStatic(req, res, url);
      }
    } catch (err) {
      log(`error: ${err?.stack || err}`);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Internal server error');
    }
  });

  // Outlive browser keep-alive pools so idle sockets aren't closed mid-request.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  return { server, proxy };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 8080;
  const host = process.env.HOST || '127.0.0.1';
  const { server } = createApp({
    upstream: process.env.UPSTREAM_API || DEFAULT_UPSTREAM,
    basePath: process.env.BASE_PATH,
    log: process.env.QUIET ? undefined : (line) => console.log(line),
  });
  server.listen(port, host, () => {
    const base = normaliseBasePath(process.env.BASE_PATH);
    console.log(`Courtside running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}${base}/`);
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
