// localStorage-backed preferences: theme, current league and followed clubs.

const PREFIX = 'courtside:';

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable: preferences just won't persist */
  }
}

const listeners = new Set();
let following = new Set(load('following', []).map(Number).filter(Number.isFinite));

export const follows = {
  has(clubId) {
    return following.has(Number(clubId));
  },
  ids() {
    return [...following];
  },
  get size() {
    return following.size;
  },
  toggle(clubId) {
    const id = Number(clubId);
    if (following.has(id)) following.delete(id);
    else following.add(id);
    save('following', [...following]);
    for (const fn of listeners) fn();
    return following.has(id);
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

window.addEventListener('storage', (event) => {
  if (event.key !== `${PREFIX}following`) return;
  following = new Set(load('following', []).map(Number).filter(Number.isFinite));
  for (const fn of listeners) fn();
});
