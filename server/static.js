// Static file server for the single-page app, with SPA fallback to index.html.

import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.webmanifest', '.svg', '.txt']);

// Point root-relative src/href attributes in HTML at the deployment prefix ("/js/app.js" -> "/acdbl/js/app.js").
export function rebaseHtml(html, basePath) {
  if (!basePath) return html;
  return html.replace(/(\s(?:src|href)=")\/(?!\/)/g, `$1${basePath}/`);
}

export function createStatic({ root, basePath = '' }) {
  const rootDir = path.resolve(root);
  const memo = new Map();

  async function resolveFile(pathname) {
    let rel;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      return null;
    }
    if (rel.includes('\0') || rel.split('/').some((seg) => seg.startsWith('.'))) return null;

    let file = path.resolve(rootDir, `.${rel}`);
    if (file !== rootDir && !file.startsWith(rootDir + path.sep)) return null;

    let info = await stat(file).catch(() => null);
    if (info?.isDirectory()) {
      file = path.join(file, 'index.html');
      info = await stat(file).catch(() => null);
    }
    if (info?.isFile()) return { file, info };

    // Client-side routes (no file extension) get the app shell.
    if (!path.extname(rel)) {
      file = path.join(rootDir, 'index.html');
      info = await stat(file).catch(() => null);
      if (info?.isFile()) return { file, info };
    }
    return null;
  }

  async function load(file, info) {
    const cached = memo.get(file);
    if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) return cached;
    const ext = path.extname(file);
    let body = await readFile(file);
    if (ext === '.html' && basePath) body = Buffer.from(rebaseHtml(body.toString('utf8'), basePath));
    const entry = {
      mtimeMs: info.mtimeMs,
      size: info.size,
      body,
      gz: COMPRESSIBLE.has(ext) && body.length > 512 ? gzipSync(body) : null,
      type: MIME[ext] || 'application/octet-stream',
      etag: `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`,
      isHtml: ext === '.html',
    };
    memo.set(file, entry);
    return entry;
  }

  return async function serveStatic(req, res, url) {
    const found = await resolveFile(url.pathname);
    if (!found) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const entry = await load(found.file, found.info);
    const headers = {
      'content-type': entry.type,
      etag: entry.etag,
      'cache-control': entry.isHtml ? 'no-cache' : 'public, max-age=300',
      vary: 'accept-encoding',
    };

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
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}
