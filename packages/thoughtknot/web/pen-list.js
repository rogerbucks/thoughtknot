// The pens that the user keeps on this device, and the one in use (#3337). Changing the pen in use changes nothing that is
// kept until it is saved.

import { INK_COLORS } from './note-screen-ink-dots.js';
import { WAYS } from './ink-tidy.js';
import { WIDTH, readPen } from './ink-style.js';

const KEY = 'tk-pens';
const MOST = 20;
/** For an app that can't show a colour of the theme. It can be seen on light and dark. */
const PLAIN = '#64748b';

/** Their names are with the bar that shows them, so that they follow the language. */
const START = [
  { id: 'everyday', color: PLAIN, width: 3, pen: { tone: 'ink' } },
  { id: 'highlighter', color: INK_COLORS.yellow, width: 20, pen: { tip: 'flat', strength: 0.4 } },
  { id: 'chalk', color: PLAIN, width: 8, pen: { tone: 'ink', grain: 'chalk' } },
  { id: 'arrow', color: INK_COLORS.pink, width: 4, pen: { tone: 'pink', end: 'end' } },
  { id: 'dashed', color: INK_COLORS.blue, width: 3, pen: { tone: 'blue', dash: 'dash' } },
  { id: 'brush', color: INK_COLORS.green, width: 12, pen: { tone: 'green', tip: 'brush' } },
  { id: 'flow', color: INK_COLORS.blue, width: 4, pen: { tone: 'violet', move: 'flow' } },
];

/** One pen that can be used, or null. */
function readOne(raw) {
  const { id, name, color, width } = raw ?? {};
  const isRight =
    typeof id === 'string' &&
    id !== '' &&
    /^#[0-9a-f]{6}$/i.test(color) &&
    Number.isFinite(width) &&
    width >= WIDTH.least &&
    width <= WIDTH.most;
  if (!isRight) return null;
  return {
    id,
    name: String(name ?? '').slice(0, 30),
    color,
    width,
    pen: readPen(raw.pen),
    way: WAYS.includes(raw.way) ? raw.way : 'free',
  };
}

const lookOf = ({ color, width, pen, way = 'free' }) => ({ color, width, pen, way });
const isSame = (a, b) => {
  const flat = ({ color, width, pen, way }) =>
    JSON.stringify([pen.tone ? '' : color.toLowerCase(), width, way ?? 'free', Object.entries(pen).sort()]);
  return flat(a) === flat(b);
};

/** `storage` can be missing or full, and then the pens last until the app is closed. */
export function createPens(storage) {
  let list = START;
  let using = START[0].id;
  try {
    const kept = JSON.parse(storage?.getItem(KEY) ?? 'null');
    const read = (Array.isArray(kept?.list) ? kept.list : []).map(readOne).filter(Boolean);
    const own = read.filter((one, i) => read.findIndex(({ id }) => id === one.id) === i).slice(0, MOST);
    if (own.length > 0) list = own;
    if (list.some(({ id }) => id === kept?.using)) using = kept.using;
  } catch {}
  const current = () => list.find(({ id }) => id === using) ?? list[0];
  let now = lookOf(current());

  const keep = () => {
    try {
      storage?.setItem(KEY, JSON.stringify({ list, using }));
    } catch {}
  };
  const place = () => list.indexOf(current());
  const use = (id) => {
    if (!list.some((one) => one.id === id)) return;
    using = id;
    now = lookOf(current());
    keep();
  };
  return {
    all: () => list,
    current,
    /** How the next line will look. */
    now: () => now,
    isChanged: () => !isSame(now, current()),
    use,
    /** Changes the pen in use, without keeping it. */
    change({ pen, ...look }) {
      now = { ...now, ...look, pen: readPen({ ...now.pen, ...pen }) };
    },
    save() {
      list = list.map((one) => (one.id === using ? { ...one, ...now } : one));
      keep();
    },
    back() {
      now = lookOf(current());
    },
    canAdd: () => list.length < MOST,
    /** One without a name is shown with the name that the bar has for it. */
    add(name = '') {
      if (list.length >= MOST) return;
      const id = `pen-${Date.now().toString(36)}-${list.length}`;
      list = list.toSpliced(place() + 1, 0, { id, name, ...now });
      using = id;
      keep();
    },
    rename(name) {
      const next = name.trim().slice(0, 30);
      if (!next) return;
      list = list.map((one) => (one.id === using ? { ...one, name: next } : one));
      keep();
    },
    /** Moves it one place, back or on. */
    move(by) {
      const [at, one] = [place(), current()];
      if (at + by < 0 || at + by >= list.length) return;
      list = list.toSpliced(at, 1).toSpliced(at + by, 0, one);
      keep();
    },
    /** Lines that were drawn with it stay as they are. */
    remove() {
      if (list.length < 2) return;
      const at = place();
      list = list.toSpliced(at, 1);
      use(list[Math.max(0, at - 1)].id);
    },
  };
}
