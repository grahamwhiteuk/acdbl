// Small hand-rolled SVG charts. Colours come from the validated categorical
// palette (--series-1..8) and are assigned per entity in a fixed order so a
// team keeps its colour no matter how the list is filtered or sorted.

import { h, s } from '../lib/dom.js';
import { formatDateShort, formatNumber } from '../lib/format.js';
import { hideTooltip, showTooltip } from './ui.js';

const SERIES = 8;

export function seriesVar(slot) {
  return `var(--series-${(slot % SERIES) + 1})`;
}

function niceMax(max) {
  if (max <= 0) return 4;
  const step = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= max) return m * step;
  return 10 * step;
}

function ticksFor(max, count = 4) {
  const top = niceMax(max);
  const step = top / count;
  return Array.from({ length: count + 1 }, (_, i) => Math.round(i * step * 100) / 100);
}

/**
 * Cumulative line chart with crosshair tooltip and direct end labels.
 * series: [{ id, label, slot, values: number[] }], dates: Date[]
 */
export function lineChart({ series, dates, valueLabel = 'points', ariaLabel, height = 260 }) {
  const width = 720;
  const margin = { top: 12, right: 132, bottom: 28, left: 36 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const max = Math.max(1, ...series.flatMap((x) => x.values));
  const ticks = ticksFor(max);
  const top = ticks[ticks.length - 1];
  const n = dates.length;
  const x = (i) => margin.left + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const y = (v) => margin.top + innerH - (v / top) * innerH;

  const svg = s('svg', {
    class: 'chart-svg',
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': ariaLabel,
    preserveAspectRatio: 'xMidYMid meet',
  });

  for (const t of ticks) {
    svg.append(s('line', { class: t === 0 ? 'baseline' : 'gridline', x1: margin.left, x2: margin.left + innerW, y1: y(t), y2: y(t) }));
    svg.append(s('text', { class: 'tick', x: margin.left - 8, y: y(t) + 4, 'text-anchor': 'end', text: formatNumber(t) }));
  }

  // At most ~6 date ticks so labels never collide.
  const every = Math.max(1, Math.ceil(n / 6));
  dates.forEach((d, i) => {
    if (i % every !== 0 && i !== n - 1) return;
    if (i !== n - 1 && n - 1 - i < every / 2) return;
    svg.append(s('text', { class: 'tick', x: x(i), y: height - 8, 'text-anchor': n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle', text: formatDateShort(d) }));
  });

  const lines = new Map();
  for (const ser of series) {
    const colour = seriesVar(ser.slot);
    const d = ser.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
    const path = s('path', { class: 'series-line', d: n === 1 ? `M${x(0) - 6},${y(ser.values[0])}L${x(0) + 6},${y(ser.values[0])}` : d, stroke: colour });
    lines.set(ser.id, path);
    svg.append(path);
  }

  // End dots + direct labels, nudged apart; long nudges get a leader line.
  const ends = series
    .map((ser) => ({ ser, v: ser.values[n - 1] ?? 0 }))
    .map((e) => ({ ...e, y: y(e.v), labelY: y(e.v) }))
    .sort((a, b) => a.y - b.y);
  const gap = 15;
  for (let i = 1; i < ends.length; i++) if (ends[i].labelY - ends[i - 1].labelY < gap) ends[i].labelY = ends[i - 1].labelY + gap;
  const overflow = ends.length ? ends[ends.length - 1].labelY - (margin.top + innerH) : 0;
  if (overflow > 0) for (const e of ends) e.labelY -= overflow;
  for (let i = ends.length - 2; i >= 0; i--) if (ends[i + 1].labelY - ends[i].labelY < gap) ends[i].labelY = ends[i + 1].labelY - gap;

  const endX = x(n - 1);
  for (const e of ends) {
    const colour = seriesVar(e.ser.slot);
    if (Math.abs(e.labelY - e.y) > 3) svg.append(s('path', { class: 'leader', d: `M${endX + 6},${e.y}L${endX + 14},${e.labelY}`, fill: 'none' }));
    svg.append(s('circle', { class: 'end-dot', cx: endX, cy: e.y, r: 4.5, fill: colour }));
    svg.append(s('text', { class: 'end-label', x: endX + 18, y: e.labelY + 4, text: `${truncate(e.ser.label, 15)} ${formatNumber(e.v)}` }));
  }

  // Crosshair + tooltip, snapped to the nearest match day.
  const cross = s('line', { class: 'crosshair', y1: margin.top, y2: margin.top + innerH, visibility: 'hidden' });
  const dots = series.map((ser) => s('circle', { class: 'hover-dot', r: 4.5, fill: seriesVar(ser.slot), visibility: 'hidden' }));
  svg.append(cross, ...dots);
  const hit = s('rect', { x: margin.left - 10, y: 0, width: innerW + 20, height, fill: 'transparent' });
  svg.append(hit);

  const showAt = (clientX, clientY) => {
    const box = svg.getBoundingClientRect();
    const scale = width / box.width;
    const px = (clientX - box.left) * scale;
    const i = n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - margin.left) / innerW) * (n - 1))));
    cross.setAttribute('x1', x(i));
    cross.setAttribute('x2', x(i));
    cross.setAttribute('visibility', 'visible');
    series.forEach((ser, k) => {
      dots[k].setAttribute('cx', x(i));
      dots[k].setAttribute('cy', y(ser.values[i]));
      dots[k].setAttribute('visibility', 'visible');
    });
    const rows = [...series].sort((a, b) => b.values[i] - a.values[i]);
    const content = h(
      'div',
      null,
      h('div', { class: 'tip-title', text: `After ${formatDateShort(dates[i])}` }),
      h(
        'div',
        { class: 'tip-rows' },
        rows.map((ser) => [
          h('span', { class: 'tip-key', style: { background: seriesVar(ser.slot) } }),
          h('span', { class: 'tip-value', text: formatNumber(ser.values[i]) }),
          h('span', { class: 'tip-label', text: ser.label }),
        ]),
      ),
    );
    showTooltip(content, svg, { x: clientX, y: clientY });
  };
  const hide = () => {
    cross.setAttribute('visibility', 'hidden');
    for (const d of dots) d.setAttribute('visibility', 'hidden');
    hideTooltip();
  };
  hit.addEventListener('pointermove', (e) => showAt(e.clientX, e.clientY));
  hit.addEventListener('pointerdown', (e) => showAt(e.clientX, e.clientY));
  hit.addEventListener('pointerleave', hide);

  const legend = h(
    'ul',
    { class: 'chart-legend' },
    series.map((ser) =>
      h(
        'li',
        {
          class: 'legend-item',
          onpointerenter: () => {
            svg.classList.add('is-dimmed');
            lines.get(ser.id)?.classList.add('is-focus');
          },
          onpointerleave: () => {
            svg.classList.remove('is-dimmed');
            lines.get(ser.id)?.classList.remove('is-focus');
          },
        },
        h('span', { class: 'legend-key', style: { '--key': seriesVar(ser.slot) } }),
        ser.label,
      ),
    ),
  );

  return h('div', { class: 'chart' }, legend, svg, h('p', { class: 'chart-note', text: `Cumulative ${valueLabel} after each match day. Hover or tap the chart to compare.` }));
}

function truncate(text, max) {
  const t = String(text);
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

// Single-series bar inside a table cell (slot 1 colour, value printed beside it).
export function inlineBar(value, max, label) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return h(
    'span',
    { class: 'bar-cell' },
    h('span', { class: 'bar-track', 'aria-hidden': 'true' }, h('span', { class: 'bar-fill', style: { width: `${(pct * 100).toFixed(1)}%` } })),
    h('span', { class: 'bar-value', text: label }),
  );
}
