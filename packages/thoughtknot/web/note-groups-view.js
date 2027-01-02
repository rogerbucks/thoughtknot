// The headings of groups, and the totals under a table (#3346).

import { canHaveFields, isEmptyValue } from './field-values.js';
import { isFormula } from './formula-parse.js';
import { mixedCurrencyBanner, mixedCurrencyNotesIn } from './money-groups.js';
import { openTotalFormula } from './note-formula-jobs.js';
import { isShownInWords } from './note-embed-line.js';
import { fieldsFor, isShort, rawOf } from './note-fields-data.js';
import { countedIn, groupsIn, itemsIn, leftIn, optionsOf, setTotal } from './note-options.js';
import { LANED, makeLanes, ownBody } from './note-lanes.js';
import { barButton, icon, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { keyIn } from './note-way.js';
import { totalInWords, totalKind, totalName, totalOf, totalsFor } from './note-totals.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteGroupTotals', {
  notAll: 'No total, because not all rows are loaded',
  rows: { one: '{count} row', other: '{count} rows' },
  rowsLeft: { one: '{left} of {count} row', other: '{left} of {count} rows' },
  leftOut: { one: '{count} row left out', other: '{count} rows left out' },
  countedOnce: 'each counted once',
  notLoaded: 'not all loaded',
  of: '{name}: {total}',
  ofNothing: 'of nothing',
  named: '{name} {total}',
  totalOf: 'Total of {name}',
  total: 'Total',
  none: 'None',
  change: 'Change your formula',
  own: 'Your own formula',
});

function totalText(ctx, noteId, field, nodes) {
  const kind = totalKind(optionsOf(ctx, noteId).totals, field);
  if (!kind) return null;
  const name = totalName(field, kind);
  // A total of only a part would look right and be wrong.
  if (isShort(ctx, noteId)) return { kind, name, text: '', leftOut: 0, why: say('notAll') };
  return { kind, name, ...totalOf(field, kind, countedIn(ctx, noteId, nodes), ctx.local.fields) };
}

/** The button that folds a group, with its name and how many are in it. */
function foldButton(ctx, noteId, group) {
  const { doc, local } = ctx;
  const b = mk(doc, 'button', 'tk-g-fold');
  b.type = 'button';
  b.dataset.k = `group-${noteId}|${group.key}`;
  b.setAttribute('aria-expanded', String(!group.isFolded));
  b.append(icon(doc, group.isFolded ? 'closed' : 'opened'), mk(doc, 'span', 'tk-g-name', group.name));
  b.append(mk(doc, 'span', 'tk-g-count', region().number(group.nodes.length)));
  b.onclick = (ev) => {
    ev?.stopPropagation?.();
    if (group.isFolded) local.foldedGroups.delete(group.id);
    else {
      local.foldedGroups.add(group.id);
      // A new or changed item keeps its group open only until the user folds it.
      for (const { id } of group.nodes) {
        local.newItems.delete(id);
        if (local.changedRow === id) local.changedRow = null;
      }
    }
    ctx.renderStage();
  };
  return b;
}

/** The heading of a group between the rows of a table. */
export function groupRow(table, noteId, group) {
  const { ctx, cols } = table;
  const { doc } = ctx;
  const tr = mk(doc, 'tr', 'tk-g-row');
  tr.dataset.group = group.key;
  const head = mk(doc, 'th');
  head.setAttribute('scope', 'rowgroup');
  head.append(foldButton(ctx, noteId, group));
  tr.append(head);
  for (const col of cols.slice(1)) {
    const total = totalText(ctx, noteId, col, group.nodes);
    tr.append(mk(doc, 'td', table.isNumber(col) ? 'is-number' : '', total?.text ?? ''));
  }
  // The line goes on under the button that adds a column.
  if (table.canAdd) tr.append(mk(doc, 'td'));
  return tr;
}

/** Puts the headings of one note between its items, and on a board makes the lanes. */
export function headGroups(ctx, id, body, groups) {
  const { doc } = ctx;
  const slots = [...body.children].filter((one) => one.classList.contains('tk-slot'));
  const inside = groups.flatMap((group) => group.nodes);
  const fields = fieldsFor(ctx, inside.filter(canHaveFields));
  for (const group of groups) {
    const head = mk(doc, 'h3', 'tk-g-head');
    head.dataset.group = group.key;
    head.append(foldButton(ctx, id, group));
    const totals = fields.map((field) => [field, totalText(ctx, id, field, group.nodes)]).filter(([, t]) => t?.text);
    const words = totals.map(([field, { kind, text }]) =>
      say('of', { name: field.name, total: totalInWords(field, kind, text) }),
    );
    if (words.length > 0) head.append(mk(doc, 'span', 'tk-g-totals', words.join(' · ')));
    body.insertBefore(head, slots[group.from] ?? null);
  }
  if (LANED.some((mode) => body.classList.contains(`layout-body-${mode}`))) makeLanes(doc, body);
}

const SELF_WARNED = ['table', 'pivot', 'chart', 'dashboard', 'blocks', 'scatter', 'hill'];

/** Puts the headings between the items of the layouts that are not a table. */
export function showGroups(ctx) {
  for (const el of ctx.ui.treeHost.querySelectorAll?.('[data-node-id]') ?? []) {
    // What is shown in the words has them already.
    if (isShownInWords(el)) continue;
    const id = el.dataset.nodeId;
    const body = ownBody(el);
    if (!body) continue;
    const isSelfWarned = SELF_WARNED.some((m) => body.classList.contains(`layout-body-${m}`));
    const hasBanner = [...(body.children ?? [])].some((one) => one.classList?.contains('tk-mixed-currency-warning'));
    if (!isSelfWarned && !hasBanner) {
      const nodes = countedIn(ctx, id, itemsIn(ctx, id)).filter(canHaveFields);
      const fields = fieldsFor(ctx, nodes);
      const warnings = mixedCurrencyNotesIn(fields, nodes, {
        mode: 'present',
        hasValue: (n, f) => !isEmptyValue(rawOf(n, f)),
      });
      for (const warning of warnings.toReversed())
        body.insertBefore(mixedCurrencyBanner(ctx.doc, warning), body.firstChild);
    }
    const groups = groupsIn(ctx, id);
    if (!groups || body.classList.contains('layout-body-table')) continue;
    headGroups(ctx, id, body, groups);
  }
}

function openTotal(ctx, { note, nodes, col, button }) {
  const { doc, screen, local } = ctx;
  const key = button.dataset.k;
  if (screen.panels.current() === 'total' && local.openTotal === key) return void screen.panels.close();
  local.openTotal = key;
  screen.fill.total = () => {
    const body = screen.body.total;
    const now = totalKind(optionsOf(ctx, note.id).totals, col);
    body.textContent = '';
    body.append(menuHeading(doc, col.name));
    const row = (kind, label, hint) => {
      const run = () => void setTotal(ctx, note.id, col.id, kind ?? 'none');
      body.append(menuRow(doc, { key: `total-${kind ?? 'none'}`, label, hint, checked: now === kind, run }));
    };
    row(null, say('none'), null);
    for (const [kind, label] of Object.entries(totalsFor(col)))
      row(kind, label, isShort(ctx, note.id) ? '' : totalOf(col, kind, countedIn(ctx, note.id, nodes)).text);
    const mine = isFormula(now);
    if (col.kind === 'choice' || col.isFixed) return;
    const set = (kind) => setTotal(ctx, note.id, col.id, kind);
    const run = () =>
      openTotalFormula(ctx, {
        noteId: note.id,
        nodes: countedIn(ctx, note.id, nodes),
        col,
        text: mine ? now : null,
        button,
        set,
      });
    const label = say(mine ? 'change' : 'own');
    body.append(menuRow(doc, { key: 'total-formula', label, checked: mine, run }));
  };
  screen.panels.open('total', button);
}

function totalCell(table, note, nodes, col) {
  const { ctx, isFixed } = table;
  const { doc } = ctx;
  const total = totalText(ctx, note.id, col, nodes);
  const td = mk(doc, 'td', table.isNumber(col) ? 'is-number' : '');
  if (isFixed) {
    if (total) td.append(mk(doc, 'span', 'tk-t-title', say('named', { name: total.name, total: total.text })));
    return { td };
  }
  const said = total && totalInWords(col, total.kind, total.text || total.why || say('ofNothing'));
  const label = total ? say('of', { name: col.name, total: said }) : say('totalOf', { name: col.name });
  const b = barButton(doc, { key: `total-${note.id}|${col.id}`, label, menu: true, cls: 'tk-g-total' });
  b.onclick = (ev) => {
    ev?.stopPropagation?.();
    openTotal(ctx, { note, nodes, col, button: b });
  };
  b.dataset.panel = 'total';
  b.dataset.each = '1';
  if (total) b.append(mk(doc, 'span', 'tk-g-kind', total.name), mk(doc, 'b', '', total.text || '–'));
  else b.append(mk(doc, 'span', 'tk-g-kind', say('total')));
  td.append(b);
  // A value that doesn't fit is not zero, so the total says that it is not in it.
  if (total?.why) td.append(mk(doc, 'span', 'tk-t-why', total.why));
  if (total?.leftOut > 0) td.append(mk(doc, 'span', 'tk-t-why', say('leftOut', { count: total.leftOut })));
  return { td, b };
}

/** The last line of a table: how many rows show, and the totals. `nodes` are the items, each one once. */
export function drawFoot(table, note, nodes) {
  const { ctx, cols } = table;
  const { doc } = ctx;
  const tr = mk(doc, 'tr');
  const count = leftIn(ctx, note.id);
  const isTwice = (groupsIn(ctx, note.id) ?? []).reduce((sum, group) => sum + group.nodes.length, 0) > nodes.length;
  const words = count ? say('rowsLeft', { left: count.left, count: count.all }) : say('rows', { count: nodes.length });
  const more = [isTwice && say('countedOnce'), isShort(ctx, note.id) && say('notLoaded')].filter(Boolean);
  const first = mk(doc, 'th', 'tk-g-rows', [words, ...more].join(', '));
  first.setAttribute('scope', 'row');
  tr.append(first);
  const buttons = [];
  for (const col of cols.slice(1)) {
    const { td, b } = totalCell(table, note, nodes, col);
    if (b) buttons.push(b);
    tr.append(td);
  }
  for (const [i, b] of buttons.entries()) {
    b.tabIndex = -1;
    b.onkeydown = (ev) => {
      const to = { ArrowLeft: buttons[i - 1], ArrowRight: buttons[i + 1], Home: buttons[0], End: buttons.at(-1) };
      if (![...Object.keys(to), 'ArrowUp', 'ArrowDown', 'Escape'].includes(ev.key)) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === 'Escape') table.wrap.focus({ preventScroll: true });
      else if (ev.key === 'ArrowUp' && table.rows.length > 0) table.choose(table.rows.at(-1)[i + 1]);
      else to[keyIn(ev.key, b)]?.focus();
    };
  }
  /** Goes from the last row down to the total of the same column. */
  table.toFoot = (x) => buttons[Math.max(0, x - 1)]?.focus();
  const foot = mk(doc, 'tfoot');
  foot.append(tr);
  return foot;
}
