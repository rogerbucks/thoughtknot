// "Data from" (#3841): a view can show the items of another note, with a layout, a filter and an order of its own. The items
// stay where they are. One that is added here goes in that note, and where they are put is changed there. Which note it is
// stands in the view, which only the user reads. The note itself, its first tab, always shows its own.

import { isScreen } from './app-screens.js';
import { CALC_KINDS, calcOf, isCalc, readCalc } from './calc-source.js';
import { untitled } from './common-words.js';
import { isLive, liveNodes, liveOf, LIVE_KINDS, readLive } from './live-search.js';
import { showFrom } from './note-view-jobs.js';
import { barButton, menuHeading, menuRow, mk, panelButton } from './note-screen-menus.js';
import { whereItIs } from './note-screen-used.js';
import { canShowFrom, isTable, openView, sourceOf } from './note-views.js';
import { titleOfKind } from './record-kinds.js';
import { goTo } from './side-bar-way.js';
import { isMirroredTopicNode } from './stage2-slash-actions.js';
import { kindWithFacts } from './record-facts.js';
import { region } from './region.js';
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
  records: 'Records, kept up to date',
  calcHeading: 'Finance rollups',
  calcCashflow: 'Cashflow projection',
  calcSpend12m: '12-month spend',
  calcAssets: 'Assets & net equity',
  calcContracts: 'Contracts & expiry',
  recordsIn: '{kinds} in {topic}',
  onlyIn: 'Only in {topic}',
  allTopics: 'In all topics',
  found: { one: '{count} in all topics', other: '{count} in all topics' },
  notes: 'Notes and tables',
  none: 'No other note with items, and no table, by that name.',
  more: { one: '{count} more. Type a name to narrow it down.', other: '{count} more. Type a name to narrow it down.' },
});
const PANEL = 'data-from';
/** The same list under +, where a choice is always a new view. */
const NEW = 'new-from';
const MOST_LISTED = 40;
const titleIn = ({ local }, id) => local.nodes.find((n) => n.id === id)?.title || untitled();
const CALC_LABEL_KEY = Object.freeze({
  cashflow: 'calcCashflow',
  spend_12m: 'calcSpend12m',
  assets: 'calcAssets',
  contracts: 'calcContracts',
});
/** The name of what a view shows: a note, or the kinds of records that a live search is for (#3930). */
function nameOf(ctx, id) {
  if (isCalc(id)) {
    const { kind } = readCalc(id) ?? {};
    return kind && CALC_LABEL_KEY[kind] ? say(CALC_LABEL_KEY[kind]) : id;
  }
  if (!isLive(id)) return titleIn(ctx, id);
  const { kinds = [], topic = null } = readLive(id) ?? {};
  const names = region().list(kinds.map(titleOfKind));
  return topic ? say('recordsIn', { kinds: names, topic: titleIn(ctx, topic) }) : names;
}

/** The kinds of records that there are here, by their names, with how many there are. */
function kindsFor({ local }, query) {
  const wanted = query.trim().toLowerCase();
  const byKind = Map.groupBy(liveNodes(local, liveOf(LIVE_KINDS)), kindWithFacts);
  return [...byKind].map(([kind, { length: count }]) => ({ kind, count, name: titleOfKind(kind) })).filter(({ name }) => name.toLowerCase().includes(wanted)); // prettier-ignore
}

/** The topic that the open note is filed in. */
const topicOf = ({ local }, id) => {
  const note = local.nodes.find((n) => n.id === id);
  const isArea = (n) => !n.deleted_at && isMirroredTopicNode(n) && n.topic === note?.topic;
  return note?.topic ? (local.nodes.find(isArea) ?? null) : null;
};

/** Where a live search looks: in all topics, or only in the one of this note. */
function scopeRows(ctx, id, now, pick) {
  const live = now?.isHere ? readLive(now.id) : null;
  const topic = live && topicOf(ctx, id);
  if (!topic && !live?.topic) return [];
  const row = (key, label, at) =>
    menuRow(ctx.doc, { key, label, checked: live.topic === at, run: pick(liveOf(live.kinds, at)) });
  const at = live.topic ?? topic.id;
  return [
    row('data-from-all', say('allTopics'), null),
    row('data-from-topic', say('onlyIn', { topic: titleIn(ctx, at) }), at),
  ];
}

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
    const records = kindsFor(ctx, input.value).map(({ kind, count, name }) => {
      const checked = readLive(now?.id)?.kinds.join() === kind;
      return menuRow(doc, { key: `from-kind-${kind}`, label: name, hint: say('found', { count }), checked, run: pick(liveOf([kind])) }); // prettier-ignore
    });
    const wanted = input.value.trim().toLowerCase();
    const calcs = CALC_KINDS.map((kind) => ({ kind, source: calcOf(kind), name: say(CALC_LABEL_KEY[kind]) }))
      .filter(({ name }) => name.toLowerCase().includes(wanted))
      .map(({ kind, source, name }) =>
        menuRow(doc, { key: `from-calc-${kind}`, label: name, checked: now?.id === source, run: pick(source) }),
      );
    list.textContent = '';
    list.append(
      ...(records.length > 0 ? [menuHeading(doc, say('records')), ...records] : []),
      ...(calcs.length > 0 ? [menuHeading(doc, say('calcHeading')), ...calcs] : []),
      ...((records.length > 0 || calcs.length > 0) && rows.length > 0 ? [menuHeading(doc, say('notes'))] : []),
      ...rows,
      ...(rows.length + records.length + calcs.length === 0 ? [mk(doc, 'p', 'tk-nm-note', say('none'))] : []),
      ...(left > 0 ? [mk(doc, 'p', 'tk-nm-note', say('more', { count: left }))] : []),
    );
  };
  input.oninput = draw;
  draw();
  const open = () => (screen.panels.close({ refocus: false }), void goTo(ctx, now.id));
  const name = now?.isHere && !isLive(now.id) && !isCalc(now.id) && nameOf(ctx, now.id);
  body.textContent = '';
  body.append(
    ...(name ? [menuRow(doc, { key: 'data-from-open', label: say('open', { name }), hint: say('openHint'), run: open })] : []), // prettier-ignore
    ...(panel === NEW ? [] : [menuRow(doc, { key: 'data-from-own', label: say('own'), checked: !now, run: pick(null) })]), // prettier-ignore
    ...scopeRows(ctx, id, now, pick),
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
  // The tabs of the app's own screens say what they show.
  if (!from || isScreen(note.id)) return [];
  const button = (text) => panelButton(screen, doc, 'data-from', PANEL, { label: text, text });
  const isUser = Boolean(ctx.userApi());
  if (!from.isHere) return [mk(doc, 'span', '', say('gone')), ...(isUser ? [button(say('choose'))] : [])];
  const text = say('from', { name: nameOf(ctx, from.id) });
  if (isUser) return [button(text)];
  if (isLive(from.id) || isCalc(from.id)) return [mk(doc, 'span', '', text)];
  const run = () => void goTo(ctx, from.id);
  return [barButton(doc, { key: 'data-from', label: text, text, run })];
}
