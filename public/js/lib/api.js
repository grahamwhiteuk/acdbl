// Browser-side API client: talks to the local proxy, de-duplicates concurrent
// requests and keeps responses briefly in memory so moving between pages is instant.

import { withBase } from './base.js';

const DEFAULT_TTL = 60_000;
const cache = new Map();

export class ApiError extends Error {
  constructor(message, { status = 0, kind = 'error' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.kind = kind;
  }
}

async function fetchWithRetry(url) {
  try {
    return await fetch(url, { headers: { accept: 'application/json' } });
  } catch {
    // A dropped keep-alive connection fails once and then succeeds, so retry a single time.
    await new Promise((resolve) => setTimeout(resolve, 400));
    return fetch(url, { headers: { accept: 'application/json' } });
  }
}

async function request(path) {
  let response;
  try {
    response = await fetchWithRetry(withBase(`/api/${path}`));
  } catch {
    throw new ApiError("We couldn't reach the server. Check your connection and try again.", { kind: 'network' });
  }

  if (response.status === 204) return null;
  const text = await response.text();

  if (!response.ok) {
    // The upstream API answers unknown ids with an empty 500.
    if (response.status === 404 || (response.status === 500 && !text.trim())) {
      throw new ApiError("We couldn't find what you were looking for. It may have been removed or the link is out of date.", {
        status: response.status,
        kind: 'not-found',
      });
    }
    let message = 'The league server had a problem answering that request. Please try again shortly.';
    try {
      const body = JSON.parse(text);
      if (body && typeof body.error === 'string') message = body.error;
    } catch {
      /* not JSON */
    }
    throw new ApiError(message, { status: response.status });
  }

  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError('The league server sent a response we could not read.', { status: response.status });
  }
}

export function get(path, { ttl = DEFAULT_TTL } = {}) {
  const key = path.toLowerCase();
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expires > now) return hit.promise;

  const promise = request(path).catch((err) => {
    if (cache.get(key)?.promise === promise) cache.delete(key);
    throw err;
  });
  cache.set(key, { promise, expires: now + ttl });
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  return promise;
}

export function apiUrl(path) {
  return withBase(`/api/${path}`);
}
