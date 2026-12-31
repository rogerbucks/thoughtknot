// Less on screen (#3499): one next step and one part at a time. Off until the user turns it on, and never suggested from
// what they do. It only hides, and Show everything brings all of it back, so nothing is out of reach.

import { startNote } from './app-steps.js';
import { icon, mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const PREF = 'less';
const MARK = 'data-tk-less';
const OFF = 'data-tk-part-off';
/** Screens made of parts. The review inbox and a page to print have an order of their own, so they stay whole. */
const ROOTS = '#lensStage, #research-wrap';
const WHOLE = '#btnReview.active, #lensPublisher.active, #btn-view-review.active, #btn-view-publisher.active';

const say = wordsFor('less', {
  search: 'focus calm quiet simple fewer busy adhd overwhelmed declutter one at a time',
  title: 'Less on screen',
  hint: 'One next step and one part of a screen at a time. Show everything brings the rest back.',
  off: 'Off',
  on: 'On',
  all: 'Show everything',
  fewer: 'Show less',
  bar: 'Next step',
  check: { one: 'Check {count} new thing', other: 'Check {count} new things' },
  write: 'Write a note',
  before: 'Part before',
  after: 'Next part',
  part: 'Part {at} of {count}: {name}',
});

const prefs = () => globalThis.window?.__TK_UI_PREFS__;
export const isLess = () => prefs()?.getPrefs?.()[PREF] === true;

/** The one thing to do next: what waits for the user first, and a new note otherwise. */
export function nextStep({ waiting = 0, isReviewing = false } = {}) {
  if (waiting > 0 && !isReviewing) return { id: 'check', label: say('check', { count: waiting }) };
  return { id: 'write', label: say('write') };
}

/** The name of a part without the picture before it and the count after it. */
export const partName = (text) =>
  String(text ?? '')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .trim();

/** Puts the cards of a screen into parts. A card with no heading belongs to the one before it, or else to the first. */
export function groupParts(cards) {
  const parts = [];
  const early = [];
  for (const { el, name } of cards) {
    if (name) parts.push({ name, els: parts.length === 0 ? [...early, el] : [el] });
    else (parts.at(-1)?.els ?? early).push(el);
  }
  return parts;
}

/** The button in the note screen. The style sheet shows it only while the setting is on. */
export function everythingButton(doc, key) {
  const b = mk(doc, 'button', 'tk-nb tk-less-only');
  b.type = 'button';
  b.dataset.k = key;
  // Both names are there, and the style sheet shows the one that fits. So the bars are not drawn again for it.
  b.append(
    icon(doc, 'more'),
    mk(doc, 'span', 'tk-nb-text tk-less-all', say('all')),
    mk(doc, 'span', 'tk-nb-text tk-less-fewer', say('fewer')),
  );
  b.onclick = () => globalThis.window?.__TK_LESS__?.toggleAll();
  return b;
}

function settingsCard(redraw) {
  const doc = globalThis.document;
  const card = mk(doc, 'div', 'tk-settings-card tk-less-card');
  const row = mk(doc, 'div', 'tk-settings-chips');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', say('title'));
  for (const on of [false, true]) {
    const b = mk(doc, 'button', `tk-settings-chip${on === isLess() ? ' active' : ''}`, say(on ? 'on' : 'off'));
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on === isLess()));
    b.onclick = () => {
      prefs().setPref(PREF, on);
      redraw();
      doc.querySelectorAll('.tk-less-card button')[Number(on)]?.focus();
    };
    row.append(b);
  }
  card.append(
    mk(doc, 'h3', 'tk-settings-card-title', say('title')),
    row,
    mk(doc, 'span', 'tk-settings-hint', say('hint')),
  );
  return card;
}

/** Starts it for the whole app. Answers with its action for the list. */
export function startLess({ doc, list, setStatus, isOverNotes }) {
  const root = doc.documentElement;
  let isAll = false;
  let at = 0;
  let here = null;
  let drawn = '';
  let bar = null;
  let seen = null;
  let waiting = 0;

  const placeOf = () => {
    if (isOverNotes()) return 'notes';
    return doc.querySelector('.mm-tab.active, #btnReview.active, [id^="btn-view-"].active')?.id || '';
  };
  const readParts = () => {
    if (isOverNotes() || doc.querySelector(WHOLE)) return [];
    const from = [...doc.querySelectorAll(ROOTS)].find((el) => !el.hidden);
    const cards = [...(from?.querySelectorAll('.mm-card') || [])].filter((el) => !el.parentElement.closest('.mm-card'));
    return groupParts(cards.map((el) => ({ el, name: partName(el.querySelector('h2, h3')?.textContent) })));
  };
  /** How many wait in the review inbox. The number is on its button in both apps. */
  const countWaiting = () => {
    const el = doc.querySelector('#btnReview, #btn-view-review');
    return Number(/\((\d+)\)/.exec(el?.textContent || '')?.[1] || 0);
  };
  const showPart = (parts) => {
    const shown = new Set(isAll ? parts.flatMap(({ els }) => els) : parts[at]?.els);
    let isChanged = false;
    for (const el of parts.flatMap(({ els }) => els)) {
      isChanged ||= el.hasAttribute(OFF) === shown.has(el);
      el.toggleAttribute(OFF, !shown.has(el));
    }
    return isChanged;
  };
  const go = (step) => {
    at += step;
    refresh();
    doc.querySelector(ROOTS)?.scrollIntoView?.({ block: 'nearest' });
    globalThis.window.scrollTo?.(0, 0);
    // The end of the row has no way further, so the focus goes to the other one.
    const [before, after] = bar.querySelectorAll('.tk-less-part button');
    const wanted = step > 0 ? after : before;
    (wanted.disabled ? (wanted === after ? before : after) : wanted).focus();
  };
  const button = (label, cls, run) => {
    const b = mk(doc, 'button', `tk-less-btn ${cls}`, label);
    b.type = 'button';
    b.onclick = run;
    return b;
  };
  const take = async (step) => {
    const why = await (step.id === 'check' ? list.run('go.review') : startNote(list));
    if (why) setStatus(why);
  };
  const drawBar = (parts) => {
    const step = nextStep({ waiting: countWaiting(), isReviewing: Boolean(doc.querySelector('#btnReview.active')) });
    const name = parts[at]?.name;
    const now = JSON.stringify([isAll, step, at, name, parts.length, region().language]);
    if (bar && now === drawn) return;
    drawn = now;
    const had = bar?.contains(doc.activeElement);
    if (!bar) {
      bar = mk(doc, 'div', 'tk-less-bar');
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', say('bar'));
      doc.body.append(bar);
    }
    bar.textContent = '';
    if (!isAll) {
      bar.append(button(step.label, 'is-main', () => void take(step)));
      if (parts.length > 1) {
        const row = mk(doc, 'div', 'tk-less-part');
        const to = (key, iconName, by) => {
          const b = button('', 'is-icon', () => go(by));
          b.append(icon(doc, iconName));
          b.setAttribute('aria-label', say(key));
          b.title = say(key);
          b.disabled = !parts[at + by];
          return b;
        };
        const text = mk(doc, 'span', '', say('part', { at: at + 1, count: parts.length, name }));
        text.setAttribute('role', 'status');
        row.append(to('before', 'back', -1), text, to('after', 'closed', 1));
        bar.append(row);
      }
    }
    bar.append(button(say(isAll ? 'fewer' : 'all'), 'is-all', toggleAll));
    if (had && !bar.contains(doc.activeElement)) bar.querySelector('.is-all').focus();
  };
  const stop = () => {
    seen?.disconnect();
    seen = null;
    bar?.remove();
    bar = null;
    here = null;
    isAll = false;
    root.removeAttribute(MARK);
    for (const el of doc.querySelectorAll(`[${OFF}]`)) el.removeAttribute(OFF);
  };
  function refresh() {
    if (!isLess()) return stop();
    const place = placeOf();
    // Another screen starts small again.
    if (place !== here) [here, isAll, at] = [place, false, 0];
    // To draw over a screen, or to find a word on it, all of it has to be there.
    if (doc.querySelector('#globalInkOverlay.drawing') || doc.getElementById('filterInput')?.value) isAll = true;
    root.setAttribute(MARK, isAll ? 'all' : 'on');
    const parts = readParts();
    at = Math.max(0, Math.min(at, parts.length - 1));
    const isChanged = showPart(parts);
    drawBar(parts);
    // A map or chart that was hidden has to measure itself again.
    if (isChanged) globalThis.window.dispatchEvent(new Event('resize'));
    if (!seen) watch();
  }
  const later = () => {
    waiting ||= requestAnimationFrame(() => {
      waiting = 0;
      refresh();
    });
  };
  function watch() {
    seen = new MutationObserver(later);
    seen.observe(doc.body, { subtree: true, childList: true, attributeFilter: ['class', 'hidden', 'open'] });
  }
  function toggleAll() {
    isAll = !isAll;
    refresh();
  }
  doc.addEventListener('input', (ev) => ev.target?.id === 'filterInput' && isLess() && later());
  globalThis.window.__TK_LESS__ = { settingsCard, toggleAll };
  prefs()?.subscribe(later);
  refresh();
}

/** Turns it on or off from the palette. */
export const lessAction = () => ({
  id: 'app.less',
  scope: 'app',
  group: 'View',
  get label() {
    return say('title');
  },
  get words() {
    return say('search');
  },
  icon: 'options',
  state: () => (prefs()?.setPref ? { off: '' } : null),
  choices: () => [
    { value: 'on', label: say('on') },
    { value: 'off', label: say('off') },
  ],
  run: (choice) => prefs().setPref(PREF, choice === 'on'),
});
