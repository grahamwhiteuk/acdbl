// Formatting helpers. The API sends UK local times without an offset, so dates
// are parsed field-by-field as local time rather than via Date.parse.

const LOCALE = 'en-GB';
const formatters = new Map();

function dtf(options) {
  const key = JSON.stringify(options);
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(LOCALE, options);
    formatters.set(key, formatter);
  }
  return formatter;
}

export function parseDate(value) {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(value);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
}

export function startOfDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function dayKey(date) {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
}

export function daysBetween(from, to) {
  return Math.round((startOfDay(to) - startOfDay(from)) / 86_400_000);
}

export const formatTime = (d) => (d ? dtf({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d) : '');
export const formatDayShort = (d) => dtf({ weekday: 'short', day: 'numeric', month: 'short' }).format(d);
export const formatDayLong = (d) => dtf({ weekday: 'long', day: 'numeric', month: 'long' }).format(d);
export const formatDate = (d) => dtf({ day: 'numeric', month: 'short', year: 'numeric' }).format(d);
export const formatDateShort = (d) => dtf({ day: 'numeric', month: 'short' }).format(d);
export const formatMonthShort = (d) => dtf({ month: 'short' }).format(d);

export function relativeDay(date, now = new Date()) {
  const diff = daysBetween(now, date);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return null;
}

export function dayHeading(date, now = new Date()) {
  const long = formatDayLong(date);
  const withYear = date.getFullYear() === now.getFullYear() ? long : `${long} ${date.getFullYear()}`;
  return { relative: relativeDay(date, now), label: withYear };
}

const numberFormat = new Intl.NumberFormat(LOCALE);

export function formatNumber(n) {
  return n == null || Number.isNaN(n) ? '–' : numberFormat.format(n);
}

export function formatPoints(n) {
  return n == null || Number.isNaN(n) ? '–' : numberFormat.format(Math.round(n * 10) / 10);
}

export function formatSigned(n) {
  if (n == null || Number.isNaN(n)) return '–';
  if (n > 0) return `+${numberFormat.format(n)}`;
  if (n < 0) return `−${numberFormat.format(-n)}`;
  return '0';
}

export function formatPercent(n) {
  return n == null || Number.isNaN(n) ? '–' : `${numberFormat.format(Math.round(n * 10) / 10)}%`;
}

export function plural(n, one, many = `${one}s`) {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

export function ordinal(n) {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'}`;
}

// Badminton seasons run from late summer to early summer: Sep 2026 → "2026–27".
export function seasonLabel(date) {
  if (!date) return null;
  const start = date.getMonth() >= 6 ? date.getFullYear() : date.getFullYear() - 1;
  return `${start}–${String((start + 1) % 100).padStart(2, '0')}`;
}

export function initials(name, max = 2) {
  const clean = String(name || '').replace(/[^\p{L}\p{N}&\s'-]/gu, ' ').trim();
  if (!clean) return '?';
  if (/^[\p{Lu}\p{N}&]{2,4}$/u.test(clean)) return clean.slice(0, 3);
  const words = clean.split(/\s+/).filter((w) => !/^(of|the|and|&)$/i.test(w));
  return words.slice(0, max).map((w) => w[0].toUpperCase()).join('') || clean[0].toUpperCase();
}

export function personName(p) {
  if (!p) return '';
  const given = (p.givenNames || p.preferredName || '').trim();
  const family = (p.familyName || '').trim();
  return [given, family].filter(Boolean).join(' ');
}

export function compareText(a, b) {
  return String(a ?? '').localeCompare(String(b ?? ''), LOCALE, { sensitivity: 'base', numeric: true });
}

export function normalise(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}
