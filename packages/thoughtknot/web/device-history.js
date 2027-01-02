// The history of the settings that this device keeps for itself (#3509), such as the text size. It stays on this device,
// next to the settings, and the History screen shows it among the other changes. What it keeps are choices from a list,
// never words of the user.

import { wordsFor } from './words.js';

const say = wordsFor('deviceHistory', {
  access: 'Accessibility view',
  arbux: 'Arbux',
  auto: 'As the device',
  bodySize: '{side}: body size',
  bodyWeight: '{side}: body weight',
  'blue-white': 'Blue White',
  changed: 'Changed the setting "{name}"',
  changedMore: {
    one: 'Changed the setting "{name}" and {count} more',
    other: 'Changed the setting "{name}" and {count} more',
  },
  colour: 'Emoji everywhere',
  corners: 'Corners',
  dark: 'Dark',
  darkTheme: 'Dark theme',
  'deep-forest': 'Deep Forest',
  headWeight: '{side}: heading weight',
  less: 'Less on screen',
  letters: 'Lettering',
  light: 'Light',
  lightTheme: 'Light theme',
  menus: 'Emoji in menus',
  'midnight-slate': 'Midnight Slate',
  'near-black': 'Near Black',
  off: 'Off',
  on: 'On',
  plain: 'Plain',
  round: 'Round',
  signs: 'Icons',
  slight: 'Slightly rounded',
  smallSize: '{side}: small size',
  smallWeight: '{side}: small weight',
  'soft-paper': 'Soft Paper',
  square: 'Square',
  swipes: 'Swipes',
  system: 'Device',
  textSize: 'Text size',
  themeMode: 'Light or dark',
  uiZoom: 'UI Zoom',
  usual: 'The usual',
  'warm-linen': 'Warm Linen',
});

const KEY = 'tk-studio:device-history';
/** Where web/ui-access.js keeps the settings themselves. */
const PREFS_KEY = 'tk-studio:ui-prefs';
/** These are left out of what the browser keeps while they are the usual ones. */
const USUAL = Object.freeze(
  Object.fromEntries(
    ['textSize', 'corners', 'letters', 'signs', 'access', 'less', 'swipes'].map((key) => [key, undefined]),
  ),
);
const MOST = 200;
/** One press can change several settings, and a size is often pressed a few times. Each of these is one change. */
const [ONE_PRESS_MS, SAME_SETTING_MS] = [1500, 60_000];

const percent = (n) => `${Math.round(n * 100)}%`;
const px = (n) => `${n}px`;
const isOn = (value) => say(value === true ? 'on' : 'off');
const chosen = (value) => (say.has(value) ? say(value) : String(value));
const plain = (key, show) => ({ name: () => say(key), show });
const onSide = (side, key, show) => ({ name: () => say(key, { side: say(side) }), show });
/** Every setting that is followed, and how its value reads. Of any other one nothing is kept. */
const NAMED = Object.freeze({
  textSize: plain('textSize', percent),
  uiZoom: plain('uiZoom', percent),
  themeMode: plain('themeMode', chosen),
  lightTheme: plain('lightTheme', chosen),
  darkTheme: plain('darkTheme', chosen),
  corners: plain('corners', chosen),
  letters: plain('letters', chosen),
  signs: plain('signs', chosen),
  access: { ...plain('access', isOn), base: false },
  less: { ...plain('less', isOn), base: false },
  swipes: { ...plain('swipes', isOn), base: true },
  ...Object.fromEntries(
    ['light', 'dark'].flatMap((side) => [
      [`${side}FontSize`, onSide(side, 'bodySize', px)],
      [`${side}FontWeight`, onSide(side, 'bodyWeight', String)],
      [`${side}HeadWeight`, onSide(side, 'headWeight', String)],
      [`${side}SmallSize`, onSide(side, 'smallSize', px)],
      [`${side}SmallWeight`, onSide(side, 'smallWeight', String)],
    ]),
  ),
});

const valueOf = (prefs, key) => prefs[key] ?? NAMED[key].base ?? null;
const textOf = (key, value) => (value === null ? say('usual') : NAMED[key].show(value));
const isEntry = (one) =>
  Boolean(one?.id && one.at && Array.isArray(one.changes)) && one.changes.every(({ key }) => Object.hasOwn(NAMED, key));

/** One change, in the shape that the History screen draws. */
function shownAs({ id, at, changes }) {
  const [first, ...more] = changes;
  const name = NAMED[first.key].name();
  return {
    step: `device/${id}`,
    at,
    by: 'me',
    isDevice: true,
    label: more.length > 0 ? say('changedMore', { name, count: more.length }) : say('changed', { name }),
    parts: changes.map(({ key, was, now }) => ({
      name: NAMED[key].name(),
      title: null,
      was: textOf(key, was),
      now: textOf(key, now),
      isValue: true,
    })),
    more: 0,
    setting: { can: true },
  };
}

function storageHere() {
  try {
    return globalThis.window?.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createDeviceHistory({
  prefs = () => globalThis.window?.__TK_UI_PREFS__,
  storage = storageHere,
  now = Date.now,
} = {}) {
  let last = null;
  let isBack = false;

  const read = () => {
    try {
      const all = JSON.parse(storage()?.getItem(KEY) ?? '[]');
      return Array.isArray(all) ? all.filter(isEntry) : [];
    } catch {
      return [];
    }
  };
  const write = (all) => {
    try {
      storage()?.setItem(KEY, JSON.stringify(all.slice(-MOST)));
    } catch {
      // The setting itself is not kept here either.
    }
  };

  /** Whether a change goes on with the one before it. */
  function goesOn(before, changes) {
    if (!before || before.isBack || isBack) return false;
    const since = now() - Date.parse(before.at);
    const isSame = before.changes.length === 1 && changes.length === 1 && before.changes[0].key === changes[0].key;
    return since >= 0 && since <= (isSame ? SAME_SETTING_MS : ONE_PRESS_MS);
  }

  function changed(next) {
    const changes = Object.keys(NAMED)
      .map((key) => ({ key, was: valueOf(last, key), now: valueOf(next, key) }))
      .filter((one) => one.was !== one.now);
    last = next;
    if (changes.length === 0 || prefs().isKeptHere?.() === false) return;
    const all = read();
    const before = all.at(-1);
    let own = changes;
    if (goesOn(before, changes)) {
      all.pop();
      const both = new Map(before.changes.map((one) => [one.key, one]));
      for (const one of changes)
        both.set(one.key, { ...one, was: both.has(one.key) ? both.get(one.key).was : one.was });
      own = [...both.values()].filter((one) => one.was !== one.now);
    }
    if (own.length > 0) {
      // A page that is not on a secure address has no `randomUUID`.
      const id = `${now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      all.push({ id, at: new Date(now()).toISOString(), changes: own, ...(isBack && { isBack }) });
    }
    write(all);
  }

  /** The settings as another tab left them, when this one has older ones. */
  const newest = () => {
    try {
      const kept = JSON.parse(storage()?.getItem(PREFS_KEY) ?? 'null');
      return { ...prefs().getPrefs(), ...(kept && { ...USUAL, ...kept }) };
    } catch {
      return prefs().getPrefs();
    }
  };

  return {
    /** Safe to call again. The page can make its display settings after this one is made. */
    watch() {
      if (last || !prefs()?.subscribe) return;
      last = prefs().getPrefs();
      prefs().subscribe(changed);
    },
    /** The changes on this device, the newest first. `words` are looked for in what the screen shows of them. */
    list({ words = '' } = {}) {
      const query = words.trim().toLowerCase();
      const has = ({ label, parts }) =>
        [label, ...parts.flatMap(({ name, was, now }) => [name, was, now])].some((text) => text.toLowerCase().includes(query)); // prettier-ignore
      return read().map(shownAs).filter(has).reverse();
    },
    /** Puts the settings of one change back. False when one of them was changed again since, or it is not there now. */
    putBack(step) {
      const one = read().find(({ id }) => `device/${id}` === step);
      if (!one || !prefs()?.usePrefs) return false;
      const here = newest();
      if (one.changes.some(({ key, now }) => valueOf(here, key) !== now)) return false;
      isBack = true;
      // What another tab changed is in the history already.
      last = here;
      try {
        prefs().usePrefs({
          ...here,
          ...Object.fromEntries(one.changes.map(({ key, was }) => [key, was ?? undefined])),
        });
      } finally {
        isBack = false;
      }
      return true;
    },
  };
}

/** The one of this page. */
export const deviceHistory = createDeviceHistory();
