// How highlights move while the words under them are being changed (#3377). It knows nothing of the screen: it gets the
// text after each change, and works out where every highlight is now.

/** How many words and signs can differ before two texts count as different ones. */
const MAX_DIFFERENT = 2000;
/** How many changes can be undone to exactly what was. The first text always can. */
const MAX_STATES = 1000;
/** A drawing, a comment and the Now record of a to-do move with the words too, but the highlight button leaves them alone. */
const isKept = (one) => Boolean(one.drawing || one.comment || one.plan);
const isBlank = (text) => !text.trim();
const isCut = (text, at) => at > 0 && /[\uD800-\uDBFF]/.test(text[at - 1]) && /[\uDC00-\uDFFF]/.test(text[at] ?? '');

/** A short name for a text, so that Undo can find what was marked in it without keeping every version. */
function nameOf(text) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return `${text.length}/${a >>> 0}/${b >>> 0}`;
}

/**
 * What changed: the old text from `p` to `q` is now `ins`. With `chosen`, what was selected before the change, that is
 * known. Without it, the cursor tells where the change ended, so that the same letter twice can't be mistaken.
 */
export function changeOf(old, now, caret, chosen = null) {
  if (chosen) {
    const [p, q] = chosen;
    const end = now.length - (old.length - q);
    const isIt =
      (q > p || end > p) && end >= p && old.slice(0, p) === now.slice(0, p) && old.slice(q) === now.slice(end);
    if (isIt) return { p, q, ins: now.slice(p, end) };
  }
  let tail = Math.max(0, now.length - caret);
  if (tail > old.length || old.slice(old.length - tail) !== now.slice(now.length - tail)) tail = 0;
  let p = 0;
  while (p < Math.min(old.length, now.length) - tail && old[p] === now[p]) p += 1;
  // Words that were put in the place of others can end the same way.
  while (old.length - tail > p && now.length - tail > p && old.at(-1 - tail) === now.at(-1 - tail)) tail += 1;
  if (isCut(old, p) || isCut(now, p)) p -= 1;
  if (isCut(old, old.length - tail) || isCut(now, now.length - tail)) tail -= 1;
  return { p, q: old.length - tail, ins: now.slice(p, now.length - tail) };
}

/**
 * Which of two lists of words are the same, by the shortest way from one to the other (Myers). It takes long only when
 * much is different, so a few corrections in a long note are found at once. Null when too much is.
 */
function pairsOf(a, b) {
  const most = Math.min(a.length + b.length, MAX_DIFFERENT);
  const far = new Int32Array(2 * most + 3);
  const mid = most + 1;
  const goesDown = (at, k, d, o) => k === -d || (k !== d && at[o + k - 1] < at[o + k + 1]);
  const trace = [];
  for (let d = 0; d <= most; d += 1) {
    trace.push(far.slice(mid - d - 1, mid + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let i = goesDown(far, k, d, mid) ? far[mid + k + 1] : far[mid + k - 1] + 1;
      while (i < a.length && i - k < b.length && a[i] === b[i - k]) i += 1;
      far[mid + k] = i;
      if (i >= a.length && i - k >= b.length) return walkBack(trace, a.length, b.length, goesDown);
    }
  }
  return null;
}

function walkBack(trace, lengthA, lengthB, goesDown) {
  const pairs = [];
  let [i, j] = [lengthA, lengthB];
  for (let d = trace.length - 1; d >= 0; d -= 1) {
    const at = trace[d];
    const k = i - j;
    const isDown = goesDown(at, k, d, d + 1);
    const start = d === 0 ? 0 : isDown ? at[d + 1 + k + 1] : at[d + 1 + k - 1] + 1;
    while (i > start && j > start - k) pairs.push([(i -= 1), (j -= 1)]);
    if (d === 0) break;
    if (isDown) j -= 1;
    else i -= 1;
  }
  return pairs.reverse();
}

/**
 * Where each letter of some words went when they are still there, such as with one of them corrected. Null when too
 * few of them are, which is for `needed` to say.
 */
function sameWords(was, now, needed = 0.8) {
  const [a, b] = [was, now].map((text) => [...text.matchAll(/[\p{L}\p{N}]+|\s+|./gsu)]);
  const to = new Map();
  let kept = 0;
  const keep = (one, other) => {
    const [word] = one;
    for (let n = 0; n < word.length; n += 1) to.set(one.index + n, other.index + n);
    if (/[\p{L}\p{N}]/u.test(word)) kept += word.length;
  };
  let from = 0;
  while (from < Math.min(a.length, b.length) && a[from][0] === b[from][0]) keep(a[from], b[from++]);
  while (Math.min(a.length, b.length) > from && a.at(-1)[0] === b.at(-1)[0]) keep(a.pop(), b.pop());
  const same = pairsOf(
    a.slice(from).map(([word]) => word),
    b.slice(from).map(([word]) => word),
  );
  if (!same) return null;
  for (const [i, j] of same) keep(a[from + i], b[from + j]);
  const [had, has] = [was, now].map((text) => text.replace(/[^\p{L}\p{N}]/gu, '').length);
  return had > 0 && kept >= had * needed ? { to, isOnlySigns: kept === had && kept === has } : null;
}

/** Where one highlight is after a change, or null when all its words are gone. */
function moveOne(mark, { p, q, ins }, old, same) {
  const { start, end } = mark;
  const by = ins.length - (q - p);
  if (q <= start) return { ...mark, start: start + by, end: end + by };
  // Words typed right after it are not part of it, unless they carry on from those that took its place.
  if (p >= end) {
    const isMore = mark.grows && p === end && q === end && !ins.includes('\n');
    return isMore ? { ...mark, end: end + ins.length } : { ...mark, grows: false };
  }
  // New words in the place of only highlighted ones are highlighted too, whatever they have in common.
  if (same && (same.isOnlySigns || p < start || q > end)) {
    const { to } = same;
    const at = (n) => (n < p ? n : n >= q ? n + by : to.has(n - p) ? p + to.get(n - p) : null);
    const left = Array.from({ length: end - start }, (_, i) => at(start + i)).filter((n) => n !== null);
    left.sort((a, b) => a - b);
    if (left.length > 0) return { ...mark, start: left[0], end: left.at(-1) + 1, grows: false };
  }
  if (p <= start && q >= end) {
    // It was selected, perhaps with a space next to it, and something else was typed.
    const isIt = isBlank(old.slice(p, start)) && isBlank(old.slice(end, q)) && !isBlank(ins);
    if (!isIt) return null;
    const from = p + ins.length - ins.trimStart().length;
    return { ...mark, start: from, end: p + ins.trimEnd().length, grows: true };
  }
  // What takes the place of highlighted words is highlighted, such as a corrected last word.
  if (p >= start && q <= end) return { ...mark, end: end + by, grows: q === end && !isBlank(ins) };
  // One end of it was deleted or typed over, so it keeps the rest.
  return p <= start
    ? { ...mark, start: p + ins.length, end: end + by, grows: false }
    : { ...mark, end: p, grows: false };
}

/** Where a highlight in one text is in a newer one, or null when most of its words are not there. */
export function moveThrough(mark, old, now) {
  if (old === now) return mark;
  const { to } = sameWords(old, now, 0) ?? { to: new Map() };
  const its = Array.from({ length: mark.end - mark.start }, (_, i) => mark.start + i);
  const left = its.filter((n) => to.has(n));
  if (left.length < its.length * 0.8 || !left.some((n) => !isBlank(old[n]))) return null;
  return { ...mark, start: to.get(left[0]), end: to.get(left.at(-1)) + 1 };
}

/** Keeps the highlights of one text while it is being typed. Each is `{ id, start, end, color }`. */
export function followMarks(startText, startMarks) {
  let text = startText;
  let marks = startMarks;
  let caretWas = null;
  let steps = [];
  /** Every text so far with its highlights, as the browser's Undo goes through them, and which one shows. */
  let states = [{ name: nameOf(text), marks }];
  let shown = 0;
  let removedWhileComposing = null;
  const cut = [];
  const cleared = new Set();
  const dropped = new Set();
  const newIds = new Map();
  /** The ones that another screen added or changed. What was before that must not come back with Undo. */
  const later = new Set();
  const first = new Map(startMarks.map((one) => [one.id, one]));
  const idNow = (id) => (newIds.has(id) ? idNow(newIds.get(id)) : id);
  const isIn = (id) => marks.some((one) => one.id === idNow(id));

  const countLost = (fits) =>
    [...first].filter(([id, one]) => fits(one) && !cleared.has(id) && !cleared.has(idNow(id)) && !isIn(id)).length;

  const show = (next) => {
    marks = next.filter((one) => !dropped.has(one.id)).map((one) => ({ ...one, id: idNow(one.id) }));
    states[shown] = { name: nameOf(text), marks };
  };
  const addState = (next) => {
    states.length = shown + 1;
    if (states.length >= MAX_STATES) states.splice(1, 1);
    shown = states.length;
    show(next);
  };

  /** Finds the text that Undo or Redo went to. More than one change can go in one time. */
  const findState = (now, type) => {
    if (!type.startsWith('history')) return -1;
    const name = nameOf(now);
    const back = states.findLastIndex((one, i) => i < shown && one.name === name);
    const on = states.findIndex((one, i) => i > shown && one.name === name);
    return type === 'historyRedo' ? on : back;
  };

  /** Words that were cut and pasted take their highlights with them. */
  const putBack = ({ p, ins }) => {
    const from = cut.findLast((one) => one.words.trim() === ins.trim());
    if (!from || ins.trim().length < 2) return [];
    const { words, marks: its } = from;
    const at = p + ins.length - ins.trimStart().length - (words.length - words.trimStart().length);
    return its.filter((one) => !isIn(one.id)).map((one) => ({ ...one, start: one.start + at, end: one.end + at }));
  };

  /** What a button did to the words is known exactly, and anything else is found out. */
  const readChange = (now, caret, chosen, signs) => {
    const { from: p, to: q, words: ins, kept: to } = signs ?? {};
    if (signs && text.slice(0, p) + ins + text.slice(q) === now) {
      return { change: { p, q, ins }, same: { to, isOnlySigns: true } };
    }
    const change = changeOf(text, now, caret, chosen);
    const isOn = marks.some((one) => one.start < change.q && one.end > change.p);
    return { change, same: isOn && change.ins ? sameWords(text.slice(change.p, change.q), change.ins) : null };
  };

  const type = (now, caret, kind, chosen, signs) => {
    const old = text;
    const at = findState(now, kind);
    const { change, same } = readChange(now, caret, chosen, signs);
    const { p, q, ins } = change;
    const isElsewhere = chosen && chosen[0] !== caretWas;
    const gone = [];
    const next = marks.flatMap((one) => {
      const moved = moveOne(isElsewhere ? { ...one, grows: false } : one, change, old, same);
      if (moved && moved.end > moved.start && !isBlank(now.slice(moved.start, moved.end))) return [moved];
      gone.push({ ...one, grows: false, start: one.start - p, end: one.end - p });
      return [];
    });
    steps = [];
    text = now;
    if (at >= 0) {
      const newer = next.filter((one) => later.has(one.id));
      shown = at;
      caretWas = null;
      show([...states[at].marks.filter((one) => !newer.some(({ id }) => id === idNow(one.id))), ...newer]);
      return;
    }
    const whole = gone.filter((one) => one.start >= 0 && one.end <= q - p);
    if (whole.length > 0) cut.push({ words: old.slice(p, q), marks: whole });
    marks = next;
    caretWas = p + ins.length;
    addState([...next, ...putBack(change)]);
  };

  return {
    list: () => marks,
    /**
     * Takes the text after a change. `kind` is what the browser calls it, `chosen` what was selected before, and
     * `signs` what a button did.
     */
    type(now, caret, kind = '', chosen = null, signs = null) {
      if (now === text) return;
      // Safari takes the letters that are being composed away, and then puts the finished words there.
      const before = kind === 'insertFromComposition' && removedWhileComposing;
      if (before) {
        ({ text, marks, states, shown } = before);
        type(now, caret, kind, null, null);
        removedWhileComposing = null;
        return;
      }
      const was = { text, marks, states: [...states], shown };
      type(now, caret, kind, chosen, signs);
      removedWhileComposing = kind === 'deleteCompositionText' ? was : null;
    },
    /** Puts a new highlight on some words. */
    add(one) {
      steps.push(marks);
      show([...marks, one]);
    },
    /** Whether all of these words are highlighted. */
    isOn(start, end) {
      let at = start;
      const all = marks.filter((one) => !isKept(one)).sort((a, b) => a.start - b.start);
      for (const one of all) if (one.start <= at) at = Math.max(at, one.end);
      return end > start && at >= end;
    },
    /** Takes highlights off some words. One that goes on after them becomes two. */
    clear(start, end, newId) {
      steps.push(marks);
      const next = marks.flatMap((one) => {
        if (isKept(one) || one.start >= end || one.end <= start) return [one];
        const left = { ...one, end: start };
        const right = { ...one, start: end };
        const parts = [left, right].filter((it) => it.end > it.start && !isBlank(text.slice(it.start, it.end)));
        if (parts.length === 0) cleared.add(one.id);
        return parts.map((it, i) => (i === 0 ? it : { ...it, id: newId() }));
      });
      show(next);
    },
    /** Undoes the last of `add` and `clear`, when nothing was typed since. The browser undoes the typing. */
    undo() {
      if (steps.length === 0) return false;
      const was = steps.pop();
      for (const { id } of was) cleared.delete(id);
      show(was);
      return true;
    },
    /** One was removed on another screen, so Undo does not bring it back here. */
    drop(id) {
      if (isIn(id)) first.delete(id);
      dropped.add(id);
      show(marks);
    },
    /** One was added or changed on another screen. */
    put({ grows: _, ...one }) {
      later.add(one.id);
      const find = (all) => all.find(({ id }) => idNow(id) === one.id);
      const mine = find(marks);
      const withIt = (all) => {
        const had = find(all);
        // When the other screen left its place alone, Undo still brings back a part that was taken off here.
        const isHere = had && mine && one.start === mine.start && one.end === mine.end;
        const next = isHere ? { ...one, start: had.start, end: had.end } : one;
        return [...all.filter(({ id }) => idNow(id) !== one.id), next];
      };
      // Nothing was typed since these, so its place is the same in them.
      steps = steps.map(withIt);
      show(withIt(marks));
    },
    /** One is removed for good. If Undo brings it back, it is a new one. */
    retire(id, newId) {
      newIds.set(id, newId);
      show(marks);
    },
    isCleared: (id) => cleared.has(id),
    /** How many went with their words. The ones that the user took off are not counted. */
    lost: () => countLost((one) => !isKept(one)),
    lostDrawings: () => countLost((one) => one.drawing),
  };
}
