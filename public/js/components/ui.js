// Shared UI building blocks.

import { h, icon, uid } from '../lib/dom.js';
import { contrast, inkFor, safeColour } from '../lib/colour.js';
import { clubColour, crestText } from '../lib/data.js';

/* Crests & team chips --------------------------------------------------------- */

export function crest(text, { bg, fg, size, label } = {}) {
  const background = safeColour(bg) || '#0d7a5f';
  const own = safeColour(fg);
  const ink = own && contrast(own, background) >= 4.5 ? own : inkFor(background);
  return h('span', {
    class: ['crest', size && `crest-${size}`],
    style: { '--crest-bg': background, '--crest-ink': ink },
    'aria-hidden': label ? null : 'true',
    role: label ? 'img' : null,
    'aria-label': label,
    text: crestText(text),
  });
}

export function clubCrest(clubId, shortName, opts = {}) {
  const c = clubColour(clubId);
  return crest(shortName, { bg: c.bg, fg: c.fg, ...opts });
}

// Team colours from the API, unless the team is still on the league default.
export function teamCrest({ clubId, clubShort, back, defaultColour, size }) {
  const bg = safeColour(back);
  if (bg && bg !== defaultColour && bg !== '#ffffff' && bg !== '#effbfa') return crest(clubShort, { bg, size });
  return clubCrest(clubId, clubShort, { size });
}

export function teamChip({ name, sub, href, crestNode, className, star }) {
  const text = h('span', { class: 'team-text' }, h('span', { class: 'team-name' }, name, star ? [' ', star] : null), sub ? h('span', { class: 'team-sub', text: sub }) : null);
  return href ? h('a', { class: ['team', className], href }, crestNode, text) : h('span', { class: ['team', className] }, crestNode, text);
}

export function followStar() {
  return icon('star', { className: 'follow-star', label: 'Club you follow' });
}

/* Status badges --------------------------------------------------------------- */

export function statusBadge(state, { short = false } = {}) {
  if (!state) return null;
  return h(
    'span',
    { class: ['badge', `badge-${state.key}`], 'data-tip': state.tip },
    icon(state.icon),
    short && state.short ? state.short : state.label,
  );
}

/* Page furniture -------------------------------------------------------------- */

export function crumbs(items) {
  return h(
    'nav',
    { class: 'crumbs', 'aria-label': 'Breadcrumb' },
    h(
      'ol',
      null,
      items.map((item, i) =>
        h('li', null, item.href && i < items.length - 1 ? h('a', { href: item.href, text: item.label }) : h('span', { 'aria-current': i === items.length - 1 ? 'page' : null, text: item.label })),
      ),
    ),
  );
}

export function pageHead({ eyebrow, title, sub, actions, lead }) {
  return h(
    'header',
    { class: 'page-head' },
    h(
      'div',
      { class: 'page-head-main' },
      lead,
      h('div', null, eyebrow ? h('p', { class: 'page-eyebrow', text: eyebrow }) : null, h('h1', { class: 'page-title', text: title }), sub ? h('p', { class: 'page-sub' }, sub) : null),
    ),
    actions ? h('div', { class: 'page-actions' }, actions) : null,
  );
}

export function sectionHead({ title, iconName, note, link, level = 'h2', id }) {
  return h(
    'div',
    { class: 'section-head' },
    h(level, { class: 'section-title', id }, iconName ? icon(iconName) : null, title),
    note ? h('span', { class: 'section-note' }, note) : null,
    link ? h('a', { class: 'section-link', href: link.href }, link.label, icon('arrow-right')) : null,
  );
}

export function section({ title, iconName, note, link, id }, ...children) {
  const headingId = id || uid('sec');
  return h('section', { class: 'section', 'aria-labelledby': headingId }, sectionHead({ title, iconName, note, link, id: headingId }), children);
}

export function statTile({ label, value, meta, meter, tip }) {
  return h(
    'div',
    { class: 'stat', 'data-tip': tip },
    h('span', { class: 'stat-label', text: label }),
    h('span', { class: 'stat-value', text: value }),
    meta ? h('span', { class: 'stat-meta' }, meta) : null,
    meter != null
      ? h(
          'div',
          { class: 'meter', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(meter * 100)), 'aria-label': label },
          h('div', { class: 'meter-fill', style: { width: `${Math.max(0, Math.min(100, meter * 100))}%` } }),
        )
      : null,
  );
}

export function emptyState({ title, text, iconName = 'info', action }) {
  return h('div', { class: 'empty' }, icon(iconName), h('p', { class: 'empty-title', text: title }), text ? h('p', null, text) : null, action);
}

export function errorBox(err, retry) {
  const message = err?.message || 'Something went wrong while loading this.';
  return h(
    'div',
    { class: 'error-box', role: 'alert' },
    icon('alert'),
    h('p', { text: message }),
    retry ? h('button', { type: 'button', class: 'btn btn-sm', onclick: retry, text: 'Try again' }) : null,
  );
}

export function skeleton(kind = 'list', rows = 5) {
  if (kind === 'page') {
    return h(
      'div',
      { class: 'page', 'aria-busy': 'true', 'aria-label': 'Loading' },
      h('div', { class: 'skeleton' }, h('div', { class: 'sk sk-line', style: { width: '18%' } }), h('div', { class: 'sk sk-title' }), h('div', { class: 'sk sk-line', style: { width: '55%' } })),
      h('div', { class: 'sk sk-block' }),
      h('div', { class: 'skeleton' }, Array.from({ length: rows }, () => h('div', { class: 'sk sk-row' }))),
    );
  }
  if (kind === 'cards') {
    return h('div', { class: 'grid grid-3', 'aria-busy': 'true' }, Array.from({ length: rows }, () => h('div', { class: 'sk sk-block' })));
  }
  return h('div', { class: 'skeleton', 'aria-busy': 'true' }, Array.from({ length: rows }, () => h('div', { class: 'sk sk-row' })));
}

// Renders a placeholder immediately and swaps in the real content when the promise settles.
export function deferred(promise, render, { placeholder = skeleton('list', 3), onError } = {}) {
  const slot = h('div', { class: 'deferred' }, placeholder);
  const run = (p) =>
    Promise.resolve(p)
      .then((data) => {
        const node = render(data);
        slot.replaceChildren(...(node == null ? [] : Array.isArray(node) ? node.filter(Boolean) : [node]));
      })
      .catch((err) => {
        if (onError) {
          const node = onError(err);
          slot.replaceChildren(...(node ? [node] : []));
          return;
        }
        console.error(err);
        slot.replaceChildren(errorBox(err));
      });
  run(promise);
  return slot;
}

/* Controls ----------------------------------------------------------------------- */

export function segmented({ options, value, onChange, label }) {
  const group = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  const buttons = options.map((opt) =>
    h(
      'button',
      {
        type: 'button',
        class: 'seg-btn',
        'aria-pressed': String(opt.value === value),
        'data-tip': opt.tip,
        onclick: () => {
          if (opt.value === value) return;
          value = opt.value;
          for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.value === String(value)));
          onChange(opt.value);
        },
        dataset: { value: String(opt.value) },
      },
      opt.iconName ? icon(opt.iconName) : null,
      opt.label,
      opt.count != null ? h('span', { class: 'seg-count', text: String(opt.count) }) : null,
    ),
  );
  group.append(...buttons);
  return group;
}

export function chipGroup({ options, value, onChange, label }) {
  const group = h('div', { class: 'chips', role: 'group', 'aria-label': label });
  const chips = options.map((opt) =>
    h(
      'button',
      {
        type: 'button',
        class: 'chip',
        'aria-pressed': String(String(opt.value) === String(value)),
        'data-tip': opt.tip,
        dataset: { value: String(opt.value) },
        onclick: () => {
          value = opt.value;
          for (const c of chips) c.setAttribute('aria-pressed', String(c.dataset.value === String(value)));
          onChange(opt.value);
        },
      },
      opt.iconName ? icon(opt.iconName) : null,
      opt.label,
    ),
  );
  group.append(...chips);
  return group;
}

export function select({ options, value, onChange, label, id = uid('sel') }) {
  const el = h(
    'select',
    { class: 'select', id, 'aria-label': label, onchange: (e) => onChange(e.target.value) },
    options.map((opt) =>
      opt.group
        ? h('optgroup', { label: opt.group }, opt.options.map((o) => h('option', { value: String(o.value), selected: String(o.value) === String(value), text: o.label })))
        : h('option', { value: String(opt.value), selected: String(opt.value) === String(value), text: opt.label }),
    ),
  );
  return el;
}

export function searchField({ value = '', placeholder, onInput, label }) {
  const input = h('input', {
    class: 'input',
    type: 'search',
    value,
    placeholder,
    'aria-label': label || placeholder,
    autocomplete: 'off',
    spellcheck: 'false',
    oninput: (e) => onInput(e.target.value),
  });
  return h('label', { class: 'field field-grow' }, icon('search'), input);
}

export function toggleSwitch({ label, checked, onChange, tip }) {
  return h('label', { class: 'switch', 'data-tip': tip }, h('input', { type: 'checkbox', role: 'switch', checked, onchange: (e) => onChange(e.target.checked) }), label);
}

// Accessible tabs; the active tab is reflected to the URL by the caller.
export function tabs({ items, value, onChange, label }) {
  const list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': label });
  const panels = [];
  const tabEls = items.map((item) => {
    const tabId = uid('tab');
    const panelId = uid('panel');
    const panel = h('div', { class: 'tab-panel', role: 'tabpanel', id: panelId, 'aria-labelledby': tabId, hidden: item.value !== value, tabindex: '0' });
    panel.dataset.value = item.value;
    panels.push({ item, panel, rendered: false });
    return h(
      'button',
      {
        type: 'button',
        role: 'tab',
        class: 'tab',
        id: tabId,
        'aria-controls': panelId,
        'aria-selected': String(item.value === value),
        tabindex: item.value === value ? '0' : '-1',
        dataset: { value: item.value },
        onclick: () => activate(item.value, true),
        onkeydown: (e) => {
          const idx = items.findIndex((i) => i.value === value);
          let next = null;
          if (e.key === 'ArrowRight') next = (idx + 1) % items.length;
          else if (e.key === 'ArrowLeft') next = (idx - 1 + items.length) % items.length;
          else if (e.key === 'Home') next = 0;
          else if (e.key === 'End') next = items.length - 1;
          if (next == null) return;
          e.preventDefault();
          activate(items[next].value, true);
          tabEls[next].focus();
        },
      },
      item.iconName ? icon(item.iconName) : null,
      item.label,
      item.count != null ? h('span', { class: 'seg-count', text: String(item.count) }) : null,
    );
  });
  list.append(...tabEls);

  function ensureRendered(entry) {
    if (entry.rendered) return;
    entry.rendered = true;
    const content = entry.item.render();
    entry.panel.replaceChildren(...(Array.isArray(content) ? content.filter(Boolean) : [content]));
  }

  function activate(v, fromUser) {
    value = v;
    for (const t of tabEls) {
      const on = t.dataset.value === v;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    }
    for (const entry of panels) {
      const on = entry.item.value === v;
      entry.panel.hidden = !on;
      if (on) ensureRendered(entry);
    }
    if (fromUser && onChange) onChange(v);
  }

  activate(value, false);
  return h('div', { class: 'tabset' }, list, panels.map((p) => p.panel));
}

/* Tooltips, toasts, announcements ---------------------------------------------- */

const tooltipEl = () => document.getElementById('tooltip');
let tipOwner = null;
let tipTimer = null;

export function showTooltip(content, anchor, { plain = false, x, y } = {}) {
  const tip = tooltipEl();
  if (!tip) return;
  tip.classList.toggle('is-plain', plain);
  if (typeof content === 'string') tip.textContent = content;
  else tip.replaceChildren(content);
  tip.hidden = false;
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  let left;
  let top;
  if (x != null && y != null) {
    left = x + 14;
    top = y - th - 12;
    if (left + tw > window.innerWidth - 8) left = x - tw - 14;
    if (top < 8) top = y + 16;
  } else {
    const r = anchor.getBoundingClientRect();
    left = r.left + r.width / 2 - tw / 2;
    top = r.top - th - 8;
    if (top < 8) top = r.bottom + 8;
  }
  left = Math.max(8, Math.min(left, window.innerWidth - tw - 8));
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

export function hideTooltip() {
  clearTimeout(tipTimer);
  tipOwner = null;
  const tip = tooltipEl();
  if (tip) tip.hidden = true;
}

export function initTooltips() {
  const open = (el, delay) => {
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => {
      if (!el.isConnected) return;
      tipOwner = el;
      showTooltip(el.dataset.tip, el, { plain: true });
    }, delay);
  };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = e.target.closest?.('[data-tip]');
    if (!el || !el.dataset.tip) return;
    if (el === tipOwner) return;
    open(el, 350);
  });
  document.addEventListener('pointerout', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (!el) return;
    if (e.relatedTarget && el.contains(e.relatedTarget)) return;
    if (el === tipOwner || tipTimer) hideTooltip();
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el?.dataset.tip && el.matches(':focus-visible')) open(el, 150);
  });
  document.addEventListener('focusout', () => hideTooltip());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideTooltip();
  });
  window.addEventListener('scroll', hideTooltip, { passive: true });
}

export function toast(message, iconName = 'check') {
  const region = document.getElementById('toasts');
  if (!region) return;
  const el = h('div', { class: 'toast', role: 'status' }, icon(iconName), message);
  region.append(el);
  setTimeout(() => el.remove(), 2800);
}

export function announce(message) {
  const el = document.getElementById('announcer');
  if (!el) return;
  el.textContent = '';
  requestAnimationFrame(() => {
    el.textContent = message;
  });
}

/* Column header with explanation ------------------------------------------------ */

export function abbrHeader(short, full, { className, numeric = true } = {}) {
  return h(
    'th',
    { scope: 'col', class: [numeric && 'num', className], 'data-tip': full },
    h('span', { 'aria-hidden': 'true', text: short }),
    h('span', { class: 'sr-only', text: full }),
  );
}
