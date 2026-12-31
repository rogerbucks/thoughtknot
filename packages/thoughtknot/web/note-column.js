// The headings of a table (#3346). Pressing one opens the panel of its column, and dragging its edge makes it wider.

import { isFromRight, keyIn } from './note-way.js';
import { formulaOf, isNumberKind } from './field-values.js';
import { formulaSign } from './note-formula-panel.js';
import { openColumn } from './note-options-panel.js';
import { WIDTH, optionsOf, setWidth, sortOf } from './note-options.js';
import { icon, mk, panelButton } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteColumn', {
  addColumn: 'Add a column',
});

const zoomOf = (th) => th.currentCSSZoom ?? 1;
const widthOf = (th) => (th?.getBoundingClientRect?.().width || WIDTH.usual) / (th ? zoomOf(th) : 1);
const within = (w) => Math.min(WIDTH.most, Math.max(WIDTH.least, w));

/** The width goes on each cell, because a table without fixed columns makes them as wide as what is in them. */
export function sizeCell(el, width) {
  const size = width ? `${width}px` : '';
  Object.assign(el.style, { width: size, minWidth: size, maxWidth: size });
}

function bindEdge(table, note, col, th, edge) {
  const { ctx } = table;
  const cells = () => [
    th,
    ...table.rows
      .flat()
      .filter((cell) => cell.col === col)
      .map((cell) => cell.td),
  ];
  const show = (w) => cells().forEach((el) => sizeCell(el, w));
  let from = null;
  edge.onpointerdown = (ev) => {
    if (ev.button) return;
    ev.preventDefault();
    ev.stopPropagation();
    edge.setPointerCapture?.(ev.pointerId);
    from = { x: ev.clientX, was: table.widths[col.id] ?? null, width: widthOf(th), now: null };
  };
  edge.onpointermove = (ev) => {
    if (!from) return;
    from.now = within(from.width + ((ev.clientX - from.x) * (isFromRight(th) ? -1 : 1)) / zoomOf(th));
    show(from.now);
  };
  edge.onpointerup = () => {
    const { now } = from ?? {};
    from = null;
    if (now) void setWidth(ctx, note.id, col.id, now);
  };
  edge.onpointercancel = () => {
    if (from) show(from.was);
    from = null;
  };
  edge.onclick = (ev) => ev.stopPropagation();
  edge.ondblclick = (ev) => {
    ev.stopPropagation();
    if (table.widths[col.id]) void setWidth(ctx, note.id, col.id, null);
  };
}

function headButton(table, note, nodes, col, rule) {
  const { ctx } = table;
  const { doc } = ctx;
  const b = mk(doc, 'button', 'tk-t-head');
  b.type = 'button';
  b.dataset.k = `head-${note.id}|${col.id}`;
  b.dataset.panel = 'column';
  b.dataset.each = '1';
  b.setAttribute('aria-haspopup', 'dialog');
  b.setAttribute('aria-expanded', 'false');
  b.append(mk(doc, 'span', 'tk-t-title', col.name));
  if (formulaOf(col)) b.prepend(formulaSign(doc));
  if (rule) b.append(icon(doc, rule.down ? 'down' : 'up'));
  // The table is drawn again while the panel is open, so the heading is looked up each time.
  const widthNow = () => {
    const heads = [...(ctx.hostEl.querySelectorAll?.('.tk-t-head') ?? [])];
    return widthOf(heads.find((one) => one.dataset.k === b.dataset.k)?.closest('th'));
  };
  b.onclick = (ev) => {
    ev?.stopPropagation?.();
    openColumn(ctx, { note, nodes, col, button: b, widthNow });
  };
  return b;
}

function bindKeys(table, buttons) {
  for (const [i, b] of buttons.entries()) {
    b.tabIndex = -1;
    b.onkeydown = (ev) => {
      const to = { ArrowLeft: buttons[i - 1], ArrowRight: buttons[i + 1], Home: buttons[0], End: buttons.at(-1) };
      if (![...Object.keys(to), 'ArrowDown', 'ArrowUp', 'Escape'].includes(ev.key)) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === 'Escape') table.wrap.focus({ preventScroll: true });
      else if (ev.key === 'ArrowDown') {
        const row = table.rows[0];
        if (row) table.choose(row[Math.min(i, row.length - 1)]);
      } else to[keyIn(ev.key, b)]?.focus();
    };
  }
  /** Goes from the first row up to the heading of the same column. */
  table.toHead = (x) => buttons[x]?.focus();
}

/** The row of headings. `nodes` are the items whose fields can show. */
export function drawHeads(table, note, nodes, { canAdd }) {
  const { ctx, cols, isFixed } = table;
  const { doc, ui } = ctx;
  const tr = mk(doc, 'tr');
  const rules = sortOf(ctx, note.id);
  const buttons = [];
  for (const col of cols) {
    const th = mk(doc, 'th', isNumberKind(col.kind) ? 'is-number' : '');
    th.setAttribute('scope', 'col');
    const rule = rules.find((one) => one.field.id === col.id);
    if (rule && rule === rules[0]) th.setAttribute('aria-sort', rule.down ? 'descending' : 'ascending');
    sizeCell(th, table.widths[col.id]);
    if (isFixed) th.append(mk(doc, 'span', 'tk-t-title', col.name));
    else {
      const edge = mk(doc, 'span', 'tk-t-edge');
      edge.setAttribute('aria-hidden', 'true');
      bindEdge(table, note, col, th, edge);
      const b = headButton(table, note, nodes, col, rule);
      buttons.push(b);
      th.append(b, edge);
    }
    tr.append(th);
  }
  if (canAdd) {
    const add = panelButton(ctx.screen, doc, 'add-column', 'options', { label: say('addColumn'), iconName: 'add' });
    const open = add.onclick;
    add.onclick = (ev) => {
      ui.showOptions('fields');
      open(ev);
      if (ctx.screen.panels.current()) ctx.hostEl.querySelector?.('[data-k="col-find"]')?.focus();
    };
    const th = mk(doc, 'th', 'tk-t-add');
    th.append(add);
    buttons.push(add);
    tr.append(th);
  }
  bindKeys(table, buttons);
  return tr;
}

export const widthsOf = (ctx, note) => optionsOf(ctx, note.id).widths;
