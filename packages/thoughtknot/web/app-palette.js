// The command palette: one box to find and do anything (#3425). What it shows comes from its sources, and how it is
// ordered from palette-search.js. It remembers which actions were used, by id, on this device. It never keeps a name or
// a word from a note.

import { GROUPS, groupName } from './common-words.js';
import { createSearch } from './palette-search.js';
import { icon, isMac, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('appPalette', {
  ctrl: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  enter: 'Enter',
  backspace: 'Backspace',
  esc: 'Esc',
  searchDoAnything: 'Search or do anything',
  close: 'Close',
  results: 'Results',
  choose: 'choose',
  do: 'do it',
  shut: 'close',
  nothingNameTry: 'Nothing by that name. Try fewer words.',
  notAllSearched: 'Not everything was searched: {message}',
  lookingYourNotes: 'Looking in your notes…',
  backEverything: '{title}. Back to everything',
  back: 'Back',
  then: 'then',
  chooseType: 'Choose or type',
  didNotWork: 'That did not work: {message}',
});

const SHOWN = 12;
const REMEMBERED = 5;
const KEPT_AS = 'tk-studio:palette';

const MAC = { mod: '⌘', shift: '⇧', alt: '⌥', enter: '↵', backspace: '⌫' };
const others = () => ({
  mod: say('ctrl'),
  shift: say('shift'),
  alt: say('alt'),
  enter: say('enter'),
  backspace: say('backspace'),
});
const ARROWS = { arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→' };

/** The keys of 'mod+shift+z' or 'g f', as they are on this keyboard. */
export function nameKeys(keys, mac = isMac()) {
  const names = { ...ARROWS, escape: say('esc'), ...(mac ? MAC : others()) };
  const nameOf = (key) => names[key] || (key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1));
  return keys
    .split(' ')
    .map((press) => (press.endsWith('++') ? [...press.slice(0, -2).split('+'), '+'] : press.split('+')).map(nameOf));
}

export function drawKeys(doc, keys) {
  const all = mk(doc, 'span', 'tk-keys');
  for (const [i, press] of nameKeys(keys).entries()) {
    if (i > 0) all.append(mk(doc, 'span', 'tk-keys-then', say('then')));
    all.append(...press.map((key) => mk(doc, 'kbd', '', key)));
  }
  return all;
}

/** What was used, lately and often. A browser that keeps nothing only loses this order. */
export function createMemory(storage) {
  let kept = null;
  // The notes that were opened belong to one workspace. The first one also has what was kept before there were more.
  const space = globalThis.__TK_SPACE__;
  const keptAs = space?.key(KEPT_AS) ?? KEPT_AS;
  const load = () => {
    kept = { recent: [], counts: {} };
    try {
      const text = storage?.getItem(keptAs) || (space?.isFirst() && storage?.getItem(KEPT_AS)) || '{}';
      const read = JSON.parse(text);
      const isId = (id) => typeof id === 'string';
      const counts = Object.entries(read.counts || {}).filter(([, n]) => Number.isFinite(n));
      kept = {
        recent: (Array.isArray(read.recent) ? read.recent : []).filter(isId),
        counts: Object.fromEntries(counts),
      };
    } catch {}
    return kept;
  };
  return {
    // Not before it is needed: by then the page knows whether this is the first workspace.
    read: () => kept ?? load(),
    add(id) {
      if (!kept) load();
      const recent = [id, ...kept.recent.filter((one) => one !== id)].slice(0, REMEMBERED);
      kept = { recent, counts: { ...kept.counts, [id]: (kept.counts[id] || 0) + 1 } };
      try {
        storage?.setItem(keptAs, JSON.stringify(kept));
      } catch {}
    },
  };
}

/** With nothing typed: what was used lately, then the rest by group. What deletes is last and never the first row. */
export function arrange(results, { recent }, firstGroup = null) {
  const can = results.filter((one) => !one.off && !one.isRisky);
  const lately = recent.flatMap((id) => can.find((one) => one.id === id) || []);
  const groups = new Map();
  for (const one of can.filter((each) => !lately.includes(each))) {
    groups.set(one.group, [...(groups.get(one.group) || []), one]);
  }
  const fitOf = (group) => (group[0].group === firstGroup ? 2 : Math.max(...group.map((one) => one.fit ?? 0)));
  const rest = [...groups.values()].sort((a, b) => fitOf(b) - fitOf(a)).flat();
  const risky = results.filter((one) => one.isRisky && !one.off);
  return [
    ...lately.map((one) => ({ ...one, group: GROUPS.lately })),
    ...rest,
    ...risky.map((one) => ({ ...one, group: GROUPS.away })),
  ];
}

/** The first ones, and what always comes last. */
const cut = (all) => [...all.filter((one) => !one.isLast).slice(0, SHOWN), ...all.filter((one) => one.isLast)];

export function createPalette({
  doc,
  setStatus,
  canOpen = () => true,
  storage = null,
  firstGroup = null,
  search = createSearch(),
}) {
  const sources = [];
  const memory = createMemory(storage);
  let ui = null;
  let step = null;
  let rows = [];
  let at = 0;
  let turn = 0;

  const isOpen = () => Boolean(ui?.dialog.open);
  const close = () => isOpen() && ui.dialog.close();

  const build = () => {
    const dialog = mk(doc, 'dialog', 'tk-palette');
    dialog.setAttribute('aria-label', say('searchDoAnything'));
    const head = mk(doc, 'div', 'tk-palette-head');
    const back = mk(doc, 'button', 'tk-palette-step');
    back.type = 'button';
    back.onclick = () => stepOut();
    const input = mk(doc, 'input', 'tk-palette-input');
    Object.assign(input, { type: 'text', autocomplete: 'off', spellcheck: false, enterKeyHint: 'go' });
    for (const [name, value] of [
      ['role', 'combobox'],
      ['aria-expanded', 'true'],
      ['aria-controls', 'tk-palette-list'],
      ['aria-autocomplete', 'list'],
      ['aria-label', say('searchDoAnything')],
    ])
      input.setAttribute(name, value);
    const shut = mk(doc, 'button', 'tk-palette-close');
    shut.type = 'button';
    shut.setAttribute('aria-label', say('close'));
    shut.append(icon(doc, 'close'));
    shut.onclick = close;
    head.append(icon(doc, 'search'), back, input, shut);
    const list = mk(doc, 'div', 'tk-palette-list');
    list.id = 'tk-palette-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', say('results'));
    const foot = mk(doc, 'div', 'tk-palette-foot');
    for (const [keys, does] of [
      ['arrowdown', say('choose')],
      ['enter', say('do')],
      ['escape', say('shut')],
    ]) {
      const one = mk(doc, 'span', '');
      one.append(drawKeys(doc, keys), mk(doc, 'span', '', does));
      foot.append(one);
    }
    const said = mk(doc, 'p', 'tk-palette-said');
    said.setAttribute('role', 'status');
    dialog.append(head, list, said, foot);
    input.oninput = () => {
      void fill();
    };
    // Nothing of a note stays behind, in case the vault is locked next.
    dialog.addEventListener('close', () => {
      turn += 1;
      rows = [];
      ui.rows = [];
      list.textContent = '';
      input.value = '';
      for (const source of sources) source.onClose?.();
    });
    dialog.addEventListener('click', (ev) => ev.target === dialog && close());
    dialog.addEventListener('cancel', (ev) => {
      if (!step) return;
      ev.preventDefault();
      stepOut();
    });
    (doc.body || doc.documentElement).append(dialog);
    ui = { dialog, back, input, list, said, rows: [] };
  };

  const point = (next) => {
    at = next;
    for (const [i, el] of ui.rows.entries()) el.setAttribute('aria-selected', String(i === at));
    const el = ui.rows[at];
    if (!el) return ui.input.removeAttribute('aria-activedescendant');
    ui.input.setAttribute('aria-activedescendant', el.id);
    el.scrollIntoView?.({ block: 'nearest' });
  };

  const draw = () => {
    const { list } = ui;
    const isAsked = Boolean(ui.input.value.trim());
    list.textContent = '';
    let group = null;
    ui.rows = rows.map((one, i) => {
      if (!isAsked && !step && one.group !== group) {
        group = one.group;
        const title = mk(doc, 'div', 'tk-palette-group', groupName(group));
        title.setAttribute('role', 'presentation');
        list.append(title);
      }
      const row = mk(doc, 'div', 'tk-palette-row');
      row.id = `tk-palette-${i}`;
      row.setAttribute('role', 'option');
      if (one.off) row.setAttribute('aria-disabled', 'true');
      row.append(icon(doc, one.icon || 'closed'));
      row.append(mk(doc, 'span', 'tk-palette-title', one.step ? `${one.title} …` : one.title));
      const hint = one.off || (isAsked && !step ? groupName(one.group) : null);
      if (hint) row.append(mk(doc, 'span', 'tk-palette-hint', hint));
      if (one.keys && !one.off) row.append(drawKeys(doc, one.keys));
      row.onclick = () => void choose(i);
      list.append(row);
      return row;
    });
    ui.said.textContent = rows.length === 0 ? say('nothingNameTry') : '';
    point(Math.min(at, Math.max(0, rows.length - 1)));
  };

  /** Asks every source. What comes later goes below, so that the row about to be chosen stays where it is. */
  const fill = async () => {
    const mine = ++turn;
    const query = ui.input.value;
    const context = memory.read();
    at = 0;
    if (step) {
      rows = search.rank(step.step(), query, context);
      return draw();
    }
    const asked = sources.map((source) => source.find(query, context));
    const isLater = (one) => typeof one?.then === 'function';
    const now = asked.filter((one) => !isLater(one)).flat();
    const order = (all) =>
      query.trim() ? cut(search.rank(all, query, context)) : arrange(all, context, firstGroup?.());
    const all = order(now);
    const isWaiting = asked.some(isLater);
    const last = isWaiting ? all.filter((one) => one.isLast) : [];
    const shown = all.filter((one) => !last.includes(one));
    rows = shown;
    draw();
    if (isWaiting && rows.length === 0) ui.said.textContent = say('lookingYourNotes');
    let failed = null;
    for (const later of asked.filter(isLater)) {
      const found = await later.catch((err) => {
        failed = err;
        return [];
      });
      const more = found.filter((one) => !rows.some((each) => each.id === one.id));
      if (mine !== turn || !isOpen()) continue;
      const ranked = search.rank(more, query, context);
      if (ranked.length === 0) continue;
      rows = [...rows, ...ranked.slice(0, SHOWN)];
      draw();
    }
    // What always comes last waits for them, so that it is never moved.
    if (!isWaiting || mine !== turn || !isOpen()) return;
    rows = [...rows, ...last];
    draw();
    // Or it would look as if there is no such thing.
    if (failed) ui.said.textContent = say('notAllSearched', { message: failed.message });
  };

  const enter = (next) => {
    step = next;
    ui.back.hidden = !step;
    ui.back.textContent = step ? `${step.title} ×` : '';
    ui.back.setAttribute('aria-label', step ? say('backEverything', { title: step.title }) : say('back'));
    ui.input.value = '';
    ui.input.placeholder = step ? say('chooseType') : say('searchDoAnything');
    ui.input.focus();
    return fill();
  };
  function stepOut() {
    void enter(null);
  }

  async function choose(i) {
    const one = rows[i];
    if (!one) return;
    if (one.off) return void (ui.said.textContent = one.off);
    if (one.step) return void enter(one);
    // First, so that the focus is back where it was and the action can move it.
    close();
    try {
      const why = await one.run();
      if (typeof why === 'string' && why) return void setStatus?.(why);
      if (one.canRemember) memory.add(one.id);
    } catch (err) {
      setStatus?.(say('didNotWork', { message: err.message }));
    }
  }

  const onKey = (ev) => {
    if (!isOpen() || ev.isComposing) return;
    // The screen under it has keys of its own, and they may not hear these.
    ev.stopImmediatePropagation();
    const take = () => ev.preventDefault();
    const by = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
    if (by && rows.length > 0) {
      take();
      point((at + by + rows.length) % rows.length);
    } else if (ev.key === 'Enter' && ev.target === ui.input) {
      take();
      void choose(at);
    } else if (ev.key === 'Escape') {
      take();
      if (step) stepOut();
      else close();
    } else if (ev.key === 'Backspace' && step && !ui.input.value) {
      take();
      stepOut();
    } else if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
      take();
      close();
    }
  };
  // On the window, which hears a key before any screen does.
  (doc.defaultView || doc).addEventListener?.('keydown', onKey, true);

  return {
    isOpen,
    close,
    /** Opens it, with the list of one action when its id is given. Answers whether it did. */
    open(id = null) {
      // Behind the cover of a lock or a sign-out it would open unseen, and take what is typed.
      if (!canOpen() || doc.body?.dataset?.tkCovered !== undefined) return false;
      if (!ui) build();
      if (!isOpen()) ui.dialog.showModal();
      const first =
        id &&
        sources.flatMap((source) => (source.id === 'actions' ? source.find('') : [])).find((one) => one.id === id);
      void enter(first?.step && !first.off ? first : null);
      return true;
    },
    addSource: (source) => void sources.push(source),
  };
}

let palette = null;
/** The palette of this page, for a button on any screen. It answers false where there is none. */
export const openPalette = (id) => palette?.open(id) ?? false;
/** For when the notes it searched are no longer the open ones. */
export const closePalette = () => palette?.close();
export const usePalette = (one) => (palette = one);
