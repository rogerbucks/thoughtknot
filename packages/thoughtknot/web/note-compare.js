// Side by side (#3654): two to four items of a note as columns, with a row for each field. The cells are those of a table,
// so a value is changed where it stands.

import { MOST_COMPARED } from './amounts.js';
import { untitled } from './common-words.js';
import { compareNumbers } from './exact-decimals.js';
import { canHaveFields, isNumberKind, readValue } from './field-values.js';
import { inWords, rawOf } from './note-fields-data.js';
import { columnsOf, optionsOf, setOptions } from './note-options.js';
import { CHECKED } from './note-rules.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { cellMoves, drawCell } from './note-table.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-compare', {
  label: '{names}, side by side',
  field: 'Field',
  differs: 'differs',
  lowest: 'lowest',
  highest: 'highest',
  some: '{part} of {all} items are here.',
  which: 'Choose which',
  heading: 'Which stand side by side',
  up: 'Two to four. Take one off to choose another.',
  few: 'Put two or more items in this note to see them side by side.',
  enter: 'Press Enter or an arrow to go in, and Escape to come out.',
});

const LEAST = 2;
const MOST_LISTED = 60;

/** Which of the items stand side by side: the ones that were chosen and are still here, or else the first ones. */
export function comparedOf(items, all) {
  const chosen = all.filter((id) => items?.includes(id));
  return chosen.length >= LEAST ? chosen : all.slice(0, MOST_COMPARED);
}

const valueOf = (node, field) => {
  if (field === CHECKED) return node.trust_status === 'official' ? 'yes' : '';
  return canHaveFields(node) ? inWords(field, rawOf(node, field)) : '';
};

/** Which items have the lowest and the highest number of a row, where these are not the same. */
function endsOf(nodes, field) {
  if (!isNumberKind(field.kind)) return new Map();
  const numbers = nodes.flatMap((node) => {
    const { empty, fits, value } = canHaveFields(node) ? readValue(field, rawOf(node, field)) : { empty: true };
    return empty || !fits ? [] : [[node, value]];
  });
  const sorted = numbers.toSorted((a, b) => compareNumbers(a[1], b[1]));
  if (sorted.length < 2 || compareNumbers(sorted[0][1], sorted.at(-1)[1]) === 0) return new Map();
  const ends = [
    ['lowest', sorted[0][1]],
    ['highest', sorted.at(-1)[1]],
  ];
  return new Map(
    numbers.flatMap(([node, value]) => {
      const end = ends.find(([, one]) => compareNumbers(one, value) === 0);
      return end ? [[node, say(end[0])]] : [];
    }),
  );
}

/** The name of an item over its column. */
function headFor(ctx, node) {
  const { doc } = ctx;
  const head = mk(doc, 'th', 'tk-element tk-mini tk-cmp-head');
  head.setAttribute('scope', 'col');
  head.dataset.nodeId = node.id;
  head.tabIndex = 0;
  head.append(mk(doc, 'span', 'tk-element-title', node.title || untitled()));
  const isDrawing = () => ctx.inkController?.getState().drawMode;
  head.onclick = (ev) => {
    ev?.stopPropagation?.();
    if (!isDrawing()) ctx.selectItem(node.id);
  };
  head.ondblclick = (ev) => {
    ev?.stopPropagation?.();
    if (!isDrawing()) ctx.openNote(node.id);
  };
  return head;
}

function barFor(ctx, part, all) {
  const { doc, screen } = ctx;
  const bar = mk(doc, 'div', 'tk-read-bar');
  const words = mk(doc, 'span', '', say('some', { part, all }));
  words.dir = 'auto';
  bar.append(words);
  const run = (button) => screen.panels.open('layout', button);
  bar.append(barButton(doc, { key: 'compare:which', label: say('which'), text: say('which'), run, menu: true }));
  return bar;
}

/** Draws a note with some of its items side by side. */
export function renderCompare(ctx, note, { items: places }, nodesById) {
  const { doc, local } = ctx;
  const all = places.map((p) => p.child_id).filter((id) => nodesById.has(id));
  // The panel offers what shows.
  local.treeItems.set(note.id, all);
  const nodes = comparedOf(optionsOf(ctx, note.id).measures.items, all).map((id) => nodesById.get(id));
  const wrap = mk(doc, 'div', 'tk-table tk-cmp');
  if (nodes.length < LEAST) {
    wrap.append(mk(doc, 'p', 'tk-linked-say', say('few')));
    if (nodes.length === 0) return wrap;
  }
  if (all.length > nodes.length && note.id === local.activeContainerId)
    wrap.append(barFor(ctx, nodes.length, all.length));
  const fields = columnsOf(ctx, note, nodes.filter(canHaveFields));
  const table = { ctx, wrap, cols: fields, rows: [], isFixed: !ctx.userApi(), widths: {}, drawers: new Map() };
  const goBack = () => wrap.focus({ preventScroll: true });
  Object.assign(table, cellMoves(table), { toHead: goBack, toFoot: () => {} });
  const grid = mk(doc, 'table', 'tk-t');
  grid.setAttribute('role', 'grid');
  const names = nodes.map((node) => node.title || untitled()).join(', ');
  grid.setAttribute('aria-label', say('label', { names }));
  const top = mk(doc, 'tr');
  const corner = mk(doc, 'td', 'tk-cmp-field');
  top.append(corner, ...nodes.map((node) => headFor(ctx, node)));
  const thead = mk(doc, 'thead');
  thead.append(top);
  const tbody = mk(doc, 'tbody');
  for (const field of fields) {
    const isDifferent = new Set(nodes.map((node) => valueOf(node, field))).size > 1;
    const row = mk(doc, 'tr', isDifferent ? 'is-different' : '');
    const name = mk(doc, 'th', 'tk-cmp-field', field.name);
    name.setAttribute('scope', 'row');
    if (isDifferent) name.append(mk(doc, 'span', 'tk-cmp-note', say('differs')));
    const ends = endsOf(nodes, field);
    const cells = nodes.map((node) => drawCell(table, { node, col: field, copy: 0, hits: [], isLost: () => false }));
    for (const { td, node } of cells) if (ends.has(node)) td.dataset.end = ends.get(node);
    row.append(name, ...cells.map(({ td }) => td));
    table.rows.push(cells);
    tbody.append(row);
  }
  grid.append(thead, tbody);
  const scroll = mk(doc, 'div', 'tk-t-scroll');
  scroll.append(grid);
  wrap.append(scroll);
  Object.assign(wrap, { tabIndex: 0 }).dataset.k = `compare-${note.id}`;
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', `${say('label', { names })}. ${say('enter')}`);
  wrap.onkeydown = (ev) => {
    if (ev.target !== wrap || !['Enter', 'ArrowDown', 'ArrowRight'].includes(ev.key) || !table.rows[0]) return;
    ev.preventDefault();
    ev.stopPropagation();
    table.choose(table.rows[0][0]);
  };
  return wrap;
}

/** Which items stand side by side, under the layouts in the picker. */
export function compareRows(ctx, body, note) {
  const { doc, local } = ctx;
  const all = local.treeItems.get(note.id) ?? [];
  const now = comparedOf(optionsOf(ctx, note.id).measures.items, all);
  body.append(menuHeading(doc, say('heading')), mk(doc, 'p', 'tk-nm-note', say('up')));
  for (const id of all.slice(0, MOST_LISTED)) {
    const checked = now.includes(id);
    const disabled = checked ? now.length <= LEAST : now.length >= MOST_COMPARED;
    // From what is chosen by then, because a press before this one may still be on its way.
    const change = ({ measures }) => {
      const had = comparedOf(measures.items, all);
      const items = checked ? had.filter((one) => one !== id) : [...had, id];
      return items.length < LEAST || items.length > MOST_COMPARED ? null : { measures: { ...measures, items } };
    };
    const label = local.nodes.find((node) => node.id === id)?.title || untitled();
    const run = () => void setOptions(ctx, note.id, change);
    body.append(menuRow(doc, { key: `compare-${id}`, label, checked, disabled, run }));
  }
}
