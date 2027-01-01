// The shortcut keys that no screen reads itself, the list of all of them, and their hints on buttons (#3425). What each
// key does is in the list of actions, so a new action needs only its `keys`.

import { GROUPS, groupName } from './common-words.js';
import { drawKeys, nameKeys } from './app-palette.js';
import { icon, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('appShortcuts', {
  nextPrevious: 'Next and previous',
  choose: 'Choose it',
  then: 'then',
  accept: 'Accept',
  keepWorking: 'Keep as working',
  snoozeThreeDays: 'Snooze for three days',
  dismiss: 'Dismiss',
  showMore: 'Show more of it',
  openRecord: 'Open its record',
  undo: 'Undo',
  searchDoAnything: 'Search or do anything',
  allShortcuts: 'All shortcuts',
  go: 'Go to',
  keyboardShortcuts: 'Keyboard shortcuts',
  findShortcut: 'Find a shortcut',
  close: 'Close',
  oneLetterShortcuts: 'One-letter shortcuts',
  noShortcutName: 'No shortcut by that name.',
  didNotWork: 'That did not work: {message}',
});

const KEPT_AS = 'tk-studio:letter-keys';
const WAIT = 4000;

export const isTyping = (el) =>
  /^(?:INPUT|TEXTAREA|SELECT)$/i.test(el?.tagName || '') || Boolean(el?.isContentEditable) || el?.role === 'textbox';
/** One letter or sign, or G and then a letter. People who speak to their computer can turn these off. */
const isLetters = (keys) => !/^(?:mod|alt|ctrl)\+|^(?:enter|backspace|f\d+)$/.test(keys);

/** The keys of the review inbox, which reads them itself. First the name of its words above. */
export const REVIEW_KEYS = Object.freeze([
  ['nextPrevious', 'j', 'k'],
  ['choose', 'x'],
  ['accept', 'a'],
  ['keepWorking', 'w'],
  ['snoozeThreeDays', 's'],
  ['dismiss', 'd'],
  ['showMore', 'o'],
  ['openRecord', 'e'],
  ['undo', 'u'],
]);

/** The keys of all actions, as { group, rows: [{ label, keys }] }. What this window can never do is left out. */
export function listKeys(actions, hasReview = false) {
  const groups = new Map();
  const add = (group, row) => groups.set(group, [...(groups.get(group) || []), row]);
  add(GROUPS.anywhere, { label: say('searchDoAnything'), keys: ['mod+k', '/'] });
  add(GROUPS.anywhere, { label: say('allShortcuts'), keys: ['?'] });
  for (const { scope, group, label, keys, state } of actions) {
    if (keys && (scope !== 'app' || !state || state())) add(group, { label, keys });
  }
  if (hasReview) for (const [name, ...keys] of REVIEW_KEYS) add(GROUPS.review, { label: say(name), keys });
  return [...groups].map(([group, rows]) => ({ group, rows }));
}

/** Shows the keys of an action in the hint of its button. */
export function hintKeys(button, keys) {
  if (!button || !keys?.length || button.getAttribute('aria-keyshortcuts')) return;
  const said = nameKeys(keys[0]).map((press) => press.join(' '));
  const own = button.querySelector?.('.tk-nm-label') ?? button;
  button.title = `${button.title || button.getAttribute('aria-label') || own.textContent.trim()} (${said.join(` ${say('then')} `)})`;
  // There is no way to say G and then F there, so a screen reader hears it from the hint.
  if (!keys[0].includes(' ')) {
    // The names that the browser has for them, so these are not translated.
    // eslint-disable-next-line thoughtknot/words-in-a-list -- codes for the browser
    const names = { mod: 'Control', shift: 'Shift', alt: 'Alt', backspace: 'Backspace' };
    const parts = keys[0].split('+').map((part) => names[part] || part.toUpperCase());
    button.setAttribute('aria-keyshortcuts', parts.join('+'));
  }
}

/** Whether one of these can be seen. One in a screen that was left is still in the page. */
export const isOnShow = (doc, selector) =>
  [...(doc.querySelectorAll?.(selector) || [])].some((el) => el.getClientRects?.().length > 0);

export function startShortcuts({ doc, list, palette, setStatus, canOpen, storage = null, hasReview = false }) {
  let areLettersOn = true;
  try {
    areLettersOn = storage?.getItem(KEPT_AS) !== 'off';
  } catch {}
  // The review inbox reads letters itself, and looks here.
  const tellOthers = () => void (doc.documentElement.dataset.letterKeys = areLettersOn ? 'on' : 'off');
  tellOthers();
  let waiting = null;
  let helper = null;
  let sheet = null;

  const stopWaiting = () => {
    clearTimeout(waiting);
    waiting = null;
    helper?.remove();
    helper = null;
  };
  const chords = () => {
    const all = list.list().filter(({ action, off }) => !off && action.keys?.some((keys) => keys.startsWith('g ')));
    return all.map(({ action }) => action);
  };
  const waitForMore = () => {
    const all = chords();
    if (all.length === 0) return false;
    helper = mk(doc, 'div', 'tk-keys-helper');
    helper.setAttribute('role', 'status');
    helper.append(mk(doc, 'strong', '', say('go')));
    for (const { label, keys } of all) {
      const one = mk(doc, 'span', '');
      one.append(mk(doc, 'kbd', '', keys[0].at(-1).toUpperCase()), mk(doc, 'span', '', ` ${label}`));
      helper.append(one);
    }
    // In the open window, because nothing can be seen over that.
    ([...(doc.querySelectorAll('dialog[open]') || [])].at(-1) || doc.body).append(helper);
    waiting = setTimeout(stopWaiting, WAIT);
    return true;
  };

  const setLetters = (on) => {
    areLettersOn = on;
    tellOthers();
    try {
      storage?.setItem(KEPT_AS, on ? 'on' : 'off');
    } catch {}
  };

  const buildSheet = () => {
    const dialog = mk(doc, 'dialog', 'tk-palette tk-keys-sheet');
    dialog.setAttribute('aria-label', say('keyboardShortcuts'));
    const head = mk(doc, 'div', 'tk-palette-head');
    const input = mk(doc, 'input', 'tk-palette-input');
    Object.assign(input, { type: 'text', autocomplete: 'off', placeholder: say('findShortcut') });
    input.setAttribute('aria-label', say('findShortcut'));
    const shut = mk(doc, 'button', 'tk-palette-close');
    shut.type = 'button';
    shut.setAttribute('aria-label', say('close'));
    shut.append(icon(doc, 'close'));
    shut.onclick = () => dialog.close();
    head.append(icon(doc, 'search'), input, shut);
    const body = mk(doc, 'div', 'tk-keys-all');
    body.tabIndex = 0;
    body.setAttribute('role', 'region');
    body.setAttribute('aria-label', say('allShortcuts'));
    const foot = mk(doc, 'label', 'tk-keys-switch');
    const box = mk(doc, 'input', '');
    box.type = 'checkbox';
    box.setAttribute('role', 'switch');
    box.onchange = () => setLetters(box.checked);
    foot.append(box, say('oneLetterShortcuts'));
    dialog.append(head, body, foot);
    const fill = () => {
      const asked = input.value.trim().toLowerCase();
      body.textContent = '';
      for (const { group, rows } of listKeys(list.every(), hasReview)) {
        const found = rows.filter(({ label }) => `${groupName(group)} ${label}`.toLowerCase().includes(asked));
        if (found.length === 0) continue;
        const part = mk(doc, 'section', '');
        part.append(mk(doc, 'h3', 'tk-palette-group', groupName(group)));
        for (const { label, keys } of found) {
          const row = mk(doc, 'div', 'tk-keys-row');
          row.append(mk(doc, 'span', '', label), ...keys.map((one) => drawKeys(doc, one)));
          part.append(row);
        }
        body.append(part);
      }
      if (!body.firstChild) body.append(mk(doc, 'p', 'tk-palette-said', say('noShortcutName')));
    };
    input.oninput = fill;
    dialog.addEventListener('click', (ev) => ev.target === dialog && dialog.close());
    // The screen under it has keys of its own, and they may not hear these.
    dialog.addEventListener('keydown', (ev) => ev.stopPropagation());
    doc.body.append(dialog);
    sheet = { dialog, input, box, fill };
  };
  const openSheet = () => {
    if (!sheet) buildSheet();
    sheet.input.value = '';
    sheet.box.checked = areLettersOn;
    sheet.fill();
    if (!sheet.dialog.open) sheet.dialog.showModal();
    sheet.input.focus();
  };

  const start = async (action) => {
    if (action.press) return void action.press();
    if (action.choices) return void palette.open(action.id);
    try {
      const why = await list.run(action.id);
      if (why) setStatus?.(why);
    } catch (err) {
      setStatus?.(say('didNotWork', { message: err.message }));
    }
  };

  const target = doc.defaultView || doc;
  // First of all, because the letter after G may mean something else on the screen.
  target.addEventListener?.(
    'keydown',
    (ev) => {
      if (!waiting || /^(?:Shift|Control|Alt|Meta)$/.test(ev.key)) return;
      const all = chords();
      stopWaiting();
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      const pressed = `g ${String(ev.key).toLowerCase()}`;
      const action = all.find(({ keys }) => keys.includes(pressed));
      if (action) void start(action);
    },
    true,
  );
  // Last of all, so that a screen that uses a key itself has it.
  target.addEventListener?.('keydown', (ev) => {
    if (ev.defaultPrevented || ev.isComposing || ev.repeat || isTyping(ev.target) || !canOpen()) return;
    if (doc.body?.dataset?.tkCovered !== undefined) return;
    if (sheet?.dialog.open || palette.isOpen()) return;
    // An open panel of the note screen has the keys until it closes.
    if (isOnShow(doc, '.tk-nm:not([hidden])')) return;
    const isPlain = !ev.ctrlKey && !ev.metaKey && !ev.altKey;
    if (isPlain && areLettersOn) {
      if (ev.key === '?') return void (ev.preventDefault(), openSheet());
      if (String(ev.key).toLowerCase() === 'g' && !ev.shiftKey && waitForMore()) return void ev.preventDefault();
    }
    const action = list.forKey(ev);
    if (!action || (!areLettersOn && action.keys.every(isLetters))) return;
    ev.preventDefault();
    void start(action);
  });
  return { openSheet, areLettersOn: () => areLettersOn };
}
