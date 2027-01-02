// "Data from" (#3841): a view can show the items of another note, with a layout, a filter and an order of its own. The items
// stay where they are. One that is added here goes in that note, and where they are put is changed there. Which note it is
// stands in the view, which only the user reads. The note itself, its first tab, always shows its own.

import { untitled } from './common-words.js';
import { showFrom } from './note-view-jobs.js';
import { barButton, menuRow, mk, panelButton } from './note-screen-menus.js';
import { whereItIs } from './note-screen-used.js';
import { canShowFrom, isTable, openView, sourceOf } from './note-views.js';
import { goTo } from './side-bar-way.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataFrom', {
  row: 'Data from',
  from: 'Data from: {name}',
  own: 'This note',
  gone: 'What this view showed can’t be opened now, so it shows this note.',
  choose: 'Choose other data',
  find: 'Find by name',
  findWhat: 'Find a note or a table to show here',
  open: 'Open “{name}”',
  openHint: 'to change what is in it',
  newView: 'It opens as a new view. Nothing is copied or moved.',
  none: 'No other note with items, and no table, by that name.',
  more: { one: '{count} more. Type a name to narrow it down.', other: '{count} more. Type a name to narrow it down.' },
});
const PANEL = 'data-from';
/** The same list under +, where a choice is always a new view. */
const NEW = 'new-from';
const MOST_LISTED = 40;
const nameOf = ({ local }, id) => local.nodes.find((n) => n.id === id)?.title || untitled();

/** The notes with items and the data tables that this screen was given, the last changed first. */
function sourcesFor(ctx, id, query) {
  const { nodes, placements } = ctx.local;
  const holders = new Set(placements.filter((p) => !p.deleted_at).map((p) => p.parent_id));
  const wanted = query.trim().toLowerCase();
  const isNamed = (n) => (n.title || untitled()).toLowerCase().includes(wanted);
  return nodes
    .filter(
      (n) => (holders.has(n.id) || isTable(n)) && isNamed(n) && n.kind !== 'section' && canShowFrom(ctx, n.id, id),
    )
    .sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')));
}

function fill(ctx, panel) {
  const { doc, local, screen } = ctx;
  const body = screen.body[panel];
  screen.body[panel === NEW ? PANEL : NEW].textContent = '';
  const id = local.activeContainerId;
  const isNew = panel === NEW || openView(ctx, id).isFirst;
  const now = panel === NEW ? null : sourceOf(ctx, id);
  const pick = (from) => () => {
    screen.panels.close();
    void showFrom(ctx, from, { name: from && nameOf(ctx, from), isNew: panel === NEW });
  };
  const input = mk(doc, 'input', 'tk-nm-input');
  Object.assign(input, { type: 'search', placeholder: say('find'), value: body.querySelector?.('input')?.value ?? '' });
  Object.assign(input.dataset, { k: 'data-from-find', first: '1' });
  input.setAttribute('aria-label', say('findWhat'));
  const list = mk(doc, 'div', 'tk-nm-list');
  const draw = () => {
    const found = sourcesFor(ctx, id, input.value);
    const left = found.length - MOST_LISTED;
    const rows = found.slice(0, MOST_LISTED).map((note) => {
      const props = { label: note.title || untitled(), hint: whereItIs(local, note.id), checked: note.id === now?.id };
      return menuRow(doc, { key: `from-note-${note.id}`, ...props, run: pick(note.id) });
    });
    list.textContent = '';
    list.append(
      ...rows,
      ...(rows.length === 0 ? [mk(doc, 'p', 'tk-nm-note', say('none'))] : []),
      ...(left > 0 ? [mk(doc, 'p', 'tk-nm-note', say('more', { count: left }))] : []),
    );
  };
  input.oninput = draw;
  draw();
  const open = () => (screen.panels.close({ refocus: false }), void goTo(ctx, now.id));
  const name = now?.isHere && nameOf(ctx, now.id);
  body.textContent = '';
  body.append(
    ...(name ? [menuRow(doc, { key: 'data-from-open', label: say('open', { name }), hint: say('openHint'), run: open })] : []), // prettier-ignore
    ...(panel === NEW ? [] : [menuRow(doc, { key: 'data-from-own', label: say('own'), checked: !now, run: pick(null) })]), // prettier-ignore
    input,
    list,
    ...(isNew ? [mk(doc, 'p', 'tk-nm-note', say('newView'))] : []),
  );
}

export function bindDataFrom(ctx, screen) {
  for (const panel of [PANEL, NEW]) screen.fill[panel] = () => fill(ctx, panel);
}

/** The row in the menu of a tab, and in that for a new one. `button` is what the panel stands beside. */
export function dataFromRow(ctx, button, { isNew = false } = {}) {
  const { doc, local, screen } = ctx;
  const now = sourceOf(ctx, local.activeContainerId);
  // A new view has none yet.
  const hint = isNew ? null : now?.isHere ? nameOf(ctx, now.id) : say('own');
  return menuRow(doc, {
    key: 'view-data-from',
    label: say('row'),
    hint,
    run: () => screen.panels.open(isNew ? NEW : PANEL, button()),
  });
}

/** The line that says so, above a view that shows another note. Why one can't be shown is the same for every reason. */
export function dataLine(ctx, note) {
  const { doc, local, screen } = ctx;
  const from = local.dataFrom?.note === note.id ? local.dataFrom : null;
  if (!from) return [];
  const button = (text) => panelButton(screen, doc, 'data-from', PANEL, { label: text, text });
  const isUser = Boolean(ctx.userApi());
  if (!from.isHere) return [mk(doc, 'span', '', say('gone')), ...(isUser ? [button(say('choose'))] : [])];
  const text = say('from', { name: nameOf(ctx, from.id) });
  if (isUser) return [button(text)];
  const run = () => void goTo(ctx, from.id);
  return [barButton(doc, { key: 'data-from', label: text, text, run })];
}
