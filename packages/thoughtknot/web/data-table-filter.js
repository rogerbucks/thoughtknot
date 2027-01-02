// The filter of a data table (#3542), and how the panels of a data table open.

import { bare, changeRule, setOptions } from './note-options.js';
import { opsFor } from './note-rules.js';
import { ruleEditor } from './note-rules-panel.js';
import { keepFocus, menuRow, mk } from './note-screen-menus.js';
import { waysIn, waysOf } from './data-table-model.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataFilter', {
  filterAdd: 'Filter by a column',
  filterMore: 'Add another filter',
  all: 'All are true',
  any: 'Any is true',
  clear: 'Clear the filter',
  howMany: 'How many of these must be true',
  showing: 'Showing {count} of {all}.',
});

const presses = new WeakMap();
/** What `draw` does waits while a button in the panel is held down, or the press would land on nothing. */
function afterPress(body, draw) {
  if (!presses.has(body)) {
    const press = { isDown: false, late: null };
    presses.set(body, press);
    const end = () => {
      press.isDown = false;
      const { late } = press;
      press.late = null;
      late?.();
    };
    body.addEventListener('pointerdown', () => (press.isDown = true));
    body.addEventListener('click', () => setTimeout(end));
    // A press that ended elsewhere, or a drag, gives no click. On a phone the click comes a little later.
    for (const name of ['pointerup', 'pointercancel', 'pointerleave']) {
      body.addEventListener(name, () => press.isDown && setTimeout(end, 400));
    }
  }
  const press = presses.get(body);
  if (press.isDown) press.late = draw;
  else draw();
}

/** Opens a panel that is filled again with every change of the table, unless the user is typing in it. */
export function openPanel(view, key, button, fill, { isFresh = false, title = null } = {}) {
  const { ctx, model } = view;
  const { doc, screen } = ctx;
  const body = screen.body[key];
  const mine = button?.dataset.k;
  const isOpen = () => screen.panels.current() === key && ctx.local.dataPanel === mine;
  if (isOpen() && !isFresh) return void screen.panels.close();
  const drawNow = () => {
    const at = doc.activeElement;
    if (at?.dataset?.typed && body.contains(at)) return;
    keepFocus(doc, body, () => {
      body.textContent = '';
      if (title) screen.panels.nameAs(key, title());
      fill(body);
    });
  };
  const draw = () => afterPress(body, () => isOpen() && drawNow());
  ctx.local.dataPanel = mine;
  screen.fill[key] = draw;
  model.refill = () => isOpen() && draw();
  if (isOpen()) {
    draw();
    if (isFresh) body.querySelector('[data-first]')?.focus();
  } else screen.panels.open(key, button);
}

export const seg = (doc, label, ...rows) => {
  const box = mk(doc, 'div', 'tk-nm-seg');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', label);
  box.append(...rows);
  return box;
};

export const filterKey = ({ model, nth }) => `data-filter-${model.id}|${nth}`;

export const changeFilter = ({ ctx, model }, fn) =>
  setOptions(ctx, model.id, (kept) => {
    const next = fn(waysIn(model, kept).filter);
    return next && { filter: { any: next.any, rules: next.rules.map(bare) } };
  });

export const addRule = (view, field) =>
  changeFilter(view, (now) => {
    const rule = { id: crypto.randomUUID(), field, part: null, op: opsFor(field, null)[0][0], value: '', to: '' };
    return { ...now, rules: [...now.rules, rule] };
  });

export const clearFilter = (view) => changeFilter(view, () => ({ any: false, rules: [] }));

/** Which rows show. */
export function openFilter(view, button) {
  const { ctx, model } = view;
  const { doc } = ctx;
  const fill = (body) => {
    const { any, rules } = waysOf(ctx, model).filter;
    for (const [i, rule] of rules.entries()) {
      const put = (patch) =>
        changeFilter(view, (now) => {
          const next = changeRule(now.rules, rule.id, patch);
          return next && { ...now, rules: next };
        });
      const remove = async () => {
        await put(null);
        // The last rule took its buttons with it.
        if (!body.contains(doc.activeElement)) body.querySelector('[data-k="data-f-add"]')?.focus();
      };
      body.append(ruleEditor(ctx, rule, { key: `data-f-${i}`, fields: model.fields, forColour: false, put, remove }));
    }
    const setAny = (value) => () => void changeFilter(view, (now) => ({ ...now, any: value }));
    if (rules.length > 1) {
      const both = [
        menuRow(doc, { key: 'data-f-all', label: say('all'), checked: !any, run: setAny(false) }),
        menuRow(doc, { key: 'data-f-any', label: say('any'), checked: any, run: setAny(true) }),
      ];
      body.append(seg(doc, say('howMany'), ...both));
    }
    const label = say(rules.length > 0 ? 'filterMore' : 'filterAdd');
    if (model.fields.length > 0)
      body.append(menuRow(doc, { key: 'data-f-add', label, run: () => void addRule(view, model.fields[0]) }));
    const clear = async () => {
      await clearFilter(view);
      if (!body.contains(doc.activeElement)) body.querySelector('[data-k="data-f-add"]')?.focus();
    };
    if (rules.length > 0)
      body.append(
        menuRow(doc, { key: 'data-f-clear', label: say('clear'), run: () => void clear() }),
        mk(doc, 'p', 'tk-nm-note', say('showing', { count: model.count, all: model.all })),
      );
  };
  openPanel(view, 'data-filter', button, fill, { isFresh: ctx.screen.panels.current() !== 'data-filter' });
}
