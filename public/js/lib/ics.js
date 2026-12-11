// Builds an iCalendar file from fixtures, entirely in the browser.

import { parseDate } from './format.js';
import { teamLabel } from './data.js';
import { withBase } from './base.js';

const VTIMEZONE = [
  'BEGIN:VTIMEZONE',
  'TZID:Europe/London',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0000',
  'TZOFFSETTO:+0100',
  'TZNAME:BST',
  'DTSTART:19700329T010000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0000',
  'TZNAME:GMT',
  'DTSTART:19701025T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

function escapeText(text) {
  return String(text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/([,;])/g, '\\$1');
}

// Lines longer than 75 octets must be folded.
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const len = new TextEncoder().encode(ch).length;
    if (size + len > (out.length ? 74 : 75)) {
      out.push(current);
      current = '';
      size = 0;
    }
    current += ch;
    size += len;
  }
  out.push(current);
  return out.join('\r\n ');
}

export function fixturesToIcs(fixtures, { calendarName = 'Badminton fixtures', durationMinutes = 150 } = {}) {
  const now = new Date();
  const utc = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Courtside//Fixtures//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escapeText(calendarName)}`, 'X-WR-TIMEZONE:Europe/London', ...VTIMEZONE];
  for (const f of fixtures) {
    const start = parseDate(f.dateTime);
    if (!start) continue;
    const end = new Date(start.getTime() + durationMinutes * 60_000);
    const home = teamLabel(f.homeClubShortName, f.homeTeamName, f.matchFormatName);
    const away = teamLabel(f.awayClubShortName, f.awayTeamName, f.matchFormatName);
    const location = [f.venueName, f.venuePostcode].filter(Boolean).join(', ');
    const description = [
      `${f.matchFormatName} ${f.divisionName}`,
      f.leagueName,
      f.venueMap ? `Map: ${f.venueMap}` : null,
      globalThis.location ? `${globalThis.location.origin}${withBase(`/fixture/${f.fixtureId}`)}` : null,
    ]
      .filter(Boolean)
      .join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:fixture-${f.fixtureId}@courtside`,
      `DTSTAMP:${utc}`,
      `DTSTART;TZID=Europe/London:${stamp(start)}`,
      `DTEND;TZID=Europe/London:${stamp(end)}`,
      `SUMMARY:${escapeText(`${home} v ${away}`)}`,
      location ? `LOCATION:${escapeText(location)}` : null,
      `DESCRIPTION:${escapeText(description)}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.filter(Boolean).map(fold).join('\r\n')}\r\n`;
}

export function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFilename(name) {
  return String(name || 'fixtures')
    .replace(/[^\w\s-]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase() || 'fixtures';
}
