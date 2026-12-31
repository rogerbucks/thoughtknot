// The panel for the lines on a canvas (#3609): what a line stands for, leading it another way without a mouse, and the
// lines of one item. What is linked and not here is in `note-screen-lines-away.js`.

import { columnWords } from './data-table-map.js';
import { findBy } from './list-index.js';
import { optionsOf, setOptions } from './note-options.js';
import { MOST_LINES, keepWay, linesBack, stepped } from './note-screen-lines.js';
import { mapFor } from './note-screen-map.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { goToItem } from './note-screen-used.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-lines', {
  lines: 'Lines between linked items',
  between: '{from} and {to}',
  oneWay: '{kind}: {from} to {to}',
  bothWays: '{kind}: {from} and {to}',
  checked: 'Checked',
  unchecked: 'Not checked, so the line is dashed',
  goTo: 'Go to {name}',
  lead: 'Lead the line another way',
  left: 'Left',
  up: 'Up',
  down: 'Down',
  right: 'Right',
  automatic: 'Automatic',
  automaticIs: 'the app finds the way',
  round: 'An item stands on the way you chose, so the line goes round it for now.',
  shut: 'There is no way round the items here, so the line goes straight, under them.',
  noWay: 'It has no part that can go that way.',
  itemRow: 'Its lines',
  cut: 'There are more than {count} lines, so only those of what is selected show.',
  untitled: 'Untitled',
  related: 'related',
});

const STEP = 24;
export const nodeOf = ({ local }, id) => findBy(local.nodes, 'id', id)[0] ?? null;
export const nameOf = (node) => node?.title || say('untitled');
const kindOf = ({ kind }) => String(kind || say('related')).replaceAll('_', ' ');

/** Opens the panel with one line, the lines of an item, or what is not here, and fills it again when that changes. */
export function showLinePanel(ctx, what, anchor) {
  const { local, screen } = ctx;
  // One that was open for another line lets go of that line first.
  screen.panels.close({ refocus: false });
  local.linePanel = what;
  local.lineOn = what.key ?? null;
  screen.fill.line = () => fillLinePanel(ctx);
  // Opening it fills it.
  screen.panels.open('line', anchor);
  linesBack(ctx);
}

export const openLine = (ctx, key, anchor) => showLinePanel(ctx, { key }, anchor);

export function fillLinePanel(ctx) {
  const { doc, local, screen } = ctx;
  if (screen.panels.current() !== 'line') {
    if (!local.lineOn) return;
    local.lineOn = null;
    return void linesBack(ctx);
  }
  const body = screen.body.line;
  const had = body.contains(doc.activeElement) ? doc.activeElement.dataset?.k : null;
  body.textContent = '';
  const { key, item, fillWith } = local.linePanel;
  if (fillWith) fillWith(ctx, body);
  else if (item) fillItem(ctx, body, item);
  else fillLine(ctx, body, key);
  if (had) body.querySelector(`[data-k="${had}"]`)?.focus?.();
}

/** Fills it again after the lines were drawn, if it is open. */
export const lineChanged = (ctx) => void (ctx.screen.panels.current() === 'line' && fillLinePanel(ctx));

const pairFor = ({ local }, key) => local.lines?.pairs.find((pair) => pair.key === key) ?? null;

function goRow(ctx, id) {
  const name = nameOf(nodeOf(ctx, id));
  const run = () => {
    ctx.screen.panels.close({ refocus: false });
    goToItem(ctx, id, nodeOf(ctx, ctx.local.activeContainerId));
  };
  return menuRow(ctx.doc, { key: `line-go-${id}`, label: say('goTo', { name }), run });
}

function fillLine(ctx, body, key) {
  const { doc, local } = ctx;
  const pair = pairFor(ctx, key);
  if (!pair) return void ctx.screen.panels.close();
  const line = local.lines.found.get(key);
  const name = (id) => nameOf(nodeOf(ctx, id));
  const note = (text) => body.append(mk(doc, 'p', 'tk-nm-note', text));
  body.append(menuHeading(doc, say('between', { from: name(pair.from), to: name(pair.to) })));
  for (const link of pair.links) {
    if (link.column) {
      note(columnWords(link, name(link.from_id), name(link.to_id)));
      continue;
    }
    const isOne = !link.direction_mode || link.direction_mode === 'directed';
    note(say(isOne ? 'oneWay' : 'bothWays', { kind: kindOf(link), from: name(link.from_id), to: name(link.to_id) }));
  }
  // A column is as it is, so there is nothing to check.
  if (pair.links.some((link) => !link.column)) note(say(pair.isChecked ? 'checked' : 'unchecked'));
  if (line.isRound) note(say('round'));
  if (line.isShut) note(say('shut'));
  body.append(goRow(ctx, pair.from), goRow(ctx, pair.to));
  if (!ctx.userApi() || line.isShut) return;
  const note_ = local.activeContainerId;
  const seg = mk(doc, 'div', 'tk-nm-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', say('lead'));
  for (const way of ['left', 'up', 'down', 'right']) {
    const run = () => {
      // As it is by now, because a press before this one may have led it on.
      const now = pairFor(ctx, key);
      const via = now && stepped(local.lines.found.get(key), now.via, way, STEP);
      return via ? void keepWay(ctx, note_, key, via) : void ctx.setStatus(say('noWay'));
    };
    seg.append(menuRow(doc, { key: `line-${way}`, label: say(way), run }));
  }
  const isAutomatic = pair.via.length === 0;
  const back = () => void (isAutomatic || keepWay(ctx, note_, key, []));
  body.append(
    menuHeading(doc, say('lead')),
    seg,
    menuRow(doc, { key: 'line-automatic', label: say('automatic'), hint: say('automaticIs'), checked: isAutomatic, run: back }), // prettier-ignore
  );
}

const linesOf = ({ local }, id) => (local.lines?.pairs ?? []).filter(({ from, to }) => from === id || to === id);

function fillItem(ctx, body, id) {
  body.append(menuHeading(ctx.doc, nameOf(nodeOf(ctx, id))));
  for (const pair of linesOf(ctx, id)) {
    const other = pair.from === id ? pair.to : pair.from;
    const hint = [...new Set(pair.links.map(kindOf))].join(', ');
    const run = () => {
      Object.assign(ctx.local, { linePanel: { key: pair.key }, lineOn: pair.key });
      fillLinePanel(ctx);
      linesBack(ctx);
      ctx.screen.panels.holdFocus();
    };
    body.append(menuRow(ctx.doc, { key: `line-of-${other}`, label: nameOf(nodeOf(ctx, other)), hint, run }));
  }
}

/** The row in the menu of an item on a canvas that has lines. */
export function lineRow(ctx, body, { target, nodes, from }) {
  if (nodes.length !== 1 || from !== ctx.local.activeContainerId || !mapFor(ctx, from)) return;
  const count = linesOf(ctx, nodes[0].id).length;
  if (count === 0) return;
  const run = () => showLinePanel(ctx, { item: nodes[0].id }, ctx.screen.moreButton());
  body.append(menuRow(ctx.doc, { key: `${target}-lines`, label: say('itemRow'), hint: String(count), run }));
}

/** The switch for all lines, in the panel of the layout. */
export function linesSwitch(ctx, body, note) {
  if (!ctx.userApi()) return;
  const { links } = optionsOf(ctx, note.id);
  const run = () => void setOptions(ctx, note.id, (now) => ({ links: { ...now.links, isOff: !links.isOff } }));
  body.append(menuRow(ctx.doc, { key: 'lines-show', label: say('lines'), checked: !links.isOff, run }));
  if (ctx.local.lines?.isCut) body.append(mk(ctx.doc, 'p', 'tk-nm-note', say('cut', { count: MOST_LINES })));
}
