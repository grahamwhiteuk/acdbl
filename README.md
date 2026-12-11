# Courtside

A fast, friendly, responsive single-page viewer for badminton league information — tables,
fixtures, results, match cards, clubs, venues and player rankings — built on the public,
read-only parts of the Meet and Play API (see [`openapi.yaml`](openapi.yaml)).

The upstream API only allows browser requests from its own origin, so Courtside ships with a
small Node.js back end that serves the app and proxies the API.

## Quick start

Requires Node.js 20 or later. There are no dependencies to install.

```sh
npm start            # http://127.0.0.1:8080
PORT=3000 npm start  # pick another port
npm test             # proxy + logic tests
```

| Variable       | Default                                                 | Purpose                         |
| -------------- | ------------------------------------------------------- | ------------------------------- |
| `PORT`         | `8080`                                                  | Port to listen on               |
| `HOST`         | `127.0.0.1`                                             | Interface (`0.0.0.0` to expose) |
| `UPSTREAM_API` | `https://productionmeetandplaycoukapi.azurewebsites.net` | API to proxy                    |
| `QUIET`        | unset                                                   | Set to disable request logging  |
| `BASE_PATH`    | unset                                                   | URL prefix, e.g. `/acdbl`       |

### Serving under a sub-path

To run Courtside behind a reverse proxy at a sub-path such as `https://example.org/acdbl/`, set
`BASE_PATH=/acdbl`. The server then rewrites the asset links in `index.html`, and the front end
works out the prefix from where its scripts were loaded. It accepts requests with or without the
prefix, so the proxy can either pass the path through or strip it. For nginx:

```nginx
location /acdbl/ {
    proxy_pass http://127.0.0.1:8080;   # no trailing slash: the /acdbl/ prefix is passed through
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

```sh
BASE_PATH=/acdbl npm start
```

## What's in the app

- **Overview** – season progress, this week's matches, latest results, results still due,
  division leaders and league news.
- **Tables** – every division grouped by format, with recent form, tie-aware positions,
  explanatory column tooltips and a "points race" chart. The archived season is one tap away.
- **Fixtures & results** – filter by status, division, club or free text; "my clubs" toggle;
  export what you see to your calendar (`.ics`).
- **Match pages** – scoreboard, rubber-by-rubber match card, line-ups, venue details with map
  link, and the reverse fixture.
- **Clubs & teams** – playing nights and venues, committee, teams with league position and form,
  fixtures (with calendar and spreadsheet export) and squads.
- **Players** – match history, points won and per-format rankings.
- **Rankings** – top players and pairs per format and division.
- **Venues** – postcodes, directions, next match and which clubs play there.
- **Search** (`/` or `Ctrl/⌘+K`) – pages, clubs, towns, teams and venues, topped up by the API's
  own club/location search.
- **Follow clubs** (stored in your browser) to highlight their matches everywhere.
- Light and dark themes, keyboard navigation, screen-reader announcements, reduced-motion and
  print styles; bottom tab bar on phones.

Login, messaging, score entry and other authenticated features are intentionally not included.

## How it fits together

```
browser ──► server/server.js ──► /api/*  → server/proxy.js ──► Meet and Play API
                               └► other  → server/static.js (public/, SPA fallback)
```

**Proxy** (`server/proxy.js`)

- Forwards `GET`/`HEAD` only, and only for an allow-list of public read endpoints. Anything
  authenticated (user, messages, admin, favourites, …) returns `404`.
- Rejects dot-segments and encoded slashes, so a request can't climb out of the allow-list.
- Caches successful responses in memory (about 1 minute for results-related data, 10 minutes for
  reference data), collapses concurrent identical requests, and serves stale data for up to an
  hour if the upstream is unreachable.
- Adds `ETag`/`304` support and gzip.

**Front end** (`public/`) is plain HTML, CSS and ES modules with no build step:

- `js/router.js` – History API router, scroll restoration, focus management.
- `js/lib/` – API client, domain logic (fixture status, form, points race, match-card maths),
  formatting, calendar export, storage.
- `js/components/` – shared UI (fixtures, tables, charts, search palette, tooltips).
- `js/views/` – one module per page family.

All API text is inserted with `textContent`. League and club descriptions, which are HTML,
go through an allow-list sanitiser. The server sends a strict Content-Security-Policy.

## Notes on the data

- Anonymous API responses hide player ids in squads and line-ups. Courtside links players by
  matching names against the club's player list, and only when the match is unambiguous.
- The "archive" endpoints aren't labelled with a season, so the label (e.g. 2024–25) comes from
  the dates of the archived fixtures.
- Times from the API are UK local time and are shown as-is.
