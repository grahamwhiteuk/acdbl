// Tiny DOM helpers. Everything is built with createElement/textContent so API
// data never reaches innerHTML; the one exception (league/club descriptions)
// goes through sanitizeHtml(), which rebuilds an allow-listed copy.

import { withBase } from './base.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function classList(value) {
  return Array.isArray(value) ? value.filter(Boolean).join(' ') : value;
}

function appendChildren(el, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) appendChildren(el, child);
    else if (child instanceof Node) el.append(child);
    else el.append(String(child));
  }
}

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === 'class') el.className = classList(value);
      else if (key === 'text') el.textContent = value;
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key === 'style') {
        for (const [prop, v] of Object.entries(value)) if (v != null) el.style.setProperty(prop, v);
      } else if (key === 'value' || key === 'checked' || key === 'selected') el[key] = value;
      else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
      // App links are written root-relative ("/league/1"); point them under the deployment prefix.
      else if (key === 'href' && tag === 'a') el.setAttribute(key, withBase(value));
      else el.setAttribute(key, value === true ? '' : value);
    }
  }
  appendChildren(el, children);
  return el;
}

export function s(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === 'class') el.setAttribute('class', classList(value));
      else if (key === 'text') el.textContent = value;
      else if (key === 'style') {
        for (const [prop, v] of Object.entries(value)) if (v != null) el.style.setProperty(prop, v);
      } else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value);
    }
  }
  appendChildren(el, children);
  return el;
}

export function icon(name, { label, className } = {}) {
  return s(
    'svg',
    {
      class: ['icon', className],
      'aria-hidden': label ? null : 'true',
      role: label ? 'img' : null,
      'aria-label': label,
      focusable: 'false',
    },
    s('use', { href: `#i-${name}` }),
  );
}

let uidCounter = 0;
export function uid(prefix = 'id') {
  uidCounter += 1;
  return `${prefix}-${uidCounter}`;
}

export function debounce(fn, wait) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

const DROP = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'svg', 'math', 'form', 'input',
  'button', 'select', 'textarea', 'link', 'meta', 'title', 'head', 'img', 'video', 'audio', 'picture',
  'source', 'canvas', 'frame', 'frameset',
]);

const KEEP = {
  p: 'p', div: 'p', br: 'br', b: 'strong', strong: 'strong', i: 'em', em: 'em', u: 'u',
  ul: 'ul', ol: 'ol', li: 'li', a: 'a', blockquote: 'blockquote', hr: 'hr',
  h1: 'h3', h2: 'h3', h3: 'h4', h4: 'h4', h5: 'h4', h6: 'h4',
};

const BLOCK = new Set(['p', 'ul', 'ol', 'blockquote', 'h3', 'h4']);

function copyChildren(from, to, depth) {
  if (depth > 24) return;
  for (const node of from.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      to.append(node.nodeValue);
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = node.localName;
    if (DROP.has(tag)) continue;
    let mapped = KEEP[tag];
    // Avoid nesting block elements inside paragraphs (e.g. <p><div>..</div></p>).
    if (mapped === 'p' && to.nodeName === 'P') mapped = null;
    if (!mapped) {
      copyChildren(node, to, depth + 1);
      continue;
    }
    const el = document.createElement(mapped);
    if (mapped === 'a') {
      const href = (node.getAttribute('href') || '').trim();
      if (!/^(https?:|mailto:|tel:)/i.test(href)) {
        copyChildren(node, to, depth + 1);
        continue;
      }
      el.href = href;
      el.target = '_blank';
      el.rel = 'noopener noreferrer nofollow';
    }
    copyChildren(node, el, depth + 1);
    if (BLOCK.has(mapped) && !el.textContent.trim() && !el.querySelector('br,hr')) continue;
    to.append(el);
  }
}

export function sanitizeHtml(html) {
  const frag = document.createDocumentFragment();
  if (!html) return frag;
  // DOMParser builds an inert document: scripts don't run and nothing loads.
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  copyChildren(doc.body, frag, 0);
  return frag;
}

export function htmlToText(html) {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  for (const el of doc.body.querySelectorAll('p,div,br,li,h1,h2,h3,h4')) el.append(' ');
  return doc.body.textContent.replace(/\s+/g, ' ').trim();
}
