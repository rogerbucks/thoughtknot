// A field of a note that links to rows of a data table (#3542), such as Supplier. It stands with the other fields under the
// title, and pressing it opens a panel to pick rows, go to one, or give the field another name. The links are not in the note
// itself: the server keeps them beside it, and only the user's own window can ask for them.

import { canHaveFields } from './field-values.js';
import { showsFields } from './note-fields-shown.js';
import { askLinks, goToRow, linkBox, nameOfLink } from './data-table-pick.js';
import {
  changeOf,
  rowsOf,
  keyOf,
  knownOf,
  pickedNothing,
  picking,
  readKnown,
  saveField,
  shownFields,
} from './note-row-links-save.js';
import { barButton, keepFocus, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { readRef } from './row-links.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteRowLinks', {
  open: '{name}: {rows}. Change it',
  toRow: 'Open {name}',
  rows: 'Rows of {table}',
  rowsFor: '{name}: rows of {table}',
  another: 'Add another',
  unread: 'The links to tables could not be read.',
  again: 'Try again',
  saved: '{name} is now {rows}.',
  savedOnly: '{name} was saved.',
  cleared: '{name} was cleared.',
  noRow: 'No row in {table} is called "{typed}", or more than one is. Pick one in the list.',
  inBin: '{name} is in the Bin.',
  isGone: 'A row was removed for good. Its link goes with "Take off this note", or in the list.',
  name: 'Name of the field',
  renamed: '{name} is now called {to}, on every note.',
  takeOff: 'Take off this note',
  tookOff: 'Took {name} off this note.',
  heading: 'Rows of a data table',
  link: 'Link to a data table',
  linkHint: 'pick rows from it, such as a supplier',
  which: 'Which table should {name} link to?',
  whichFirst: 'Which table?',
  linksTo: 'links to {table}',
  back: 'Back',
  failed: 'The tables could not be read. {why}',
  none: 'There is no data table yet.',
});

const PANEL = 'note-link';
const hasTables = ({ local }) => local.nodes.some((node) => node.kind === 'dataset' && !node.deleted_at);
const canLink = (ctx, node) =>
  Boolean(ctx.userApi()) && canHaveFields(node) && !['dataset', 'row_note'].includes(node.kind) && hasTables(ctx);
const isSame = (a, b) => keyOf(a) === keyOf(b);

const refsOf = (rows) => rows.flatMap(({ ref }) => ref ?? []);

function drawOne(ctx, node, { field, words }) {
  const { doc } = ctx;
  const wrap = mk(doc, 'div', 'tk-f');
  const button = barButton(doc, {
    ...{ key: `rows-${keyOf(field)}`, label: say('open', { name: field.name, rows: words }), text: field.name },
    ...{ cls: 'tk-f-name tk-f-rows', menu: true, run: (el) => openLink(ctx, node, field, el) },
  });
  button.dataset.panel = PANEL;
  button.dataset.each = 'rows';
  button.append(mk(doc, 'span', 'tk-f-rows-names', words));
  wrap.append(button);
  return wrap;
}

function drawUnread(ctx, again) {
  const { doc } = ctx;
  const wrap = mk(doc, 'div', 'tk-f');
  const button = barButton(doc, { key: 'rows-again', label: say('again'), text: say('again'), run: again });
  wrap.append(mk(doc, 'p', 'tk-nm-note', say('unread')), button);
  return wrap;
}

/** The fields of a note that link to rows. They come once they are read, and what was there stays until then. */
export function renderRowLinks(ctx, node) {
  if (!canLink(ctx, node)) return null;
  // While fields are hidden nobody sees them, so a move need not draw the whole note again for them.
  if (showsFields()) ctx.readsItself = true;
  const known = knownOf(ctx, node.id);
  known.box = mk(ctx.doc, 'div', 'tk-f-links');
  const redraw = () => keepFocus(ctx.doc, known.box, draw);
  const readAgain = (then = () => {}) =>
    readKnown(ctx, known).then(
      () => (redraw(), then()),
      () => {
        Object.assign(known, { shown: null, isUnread: true });
        redraw();
      },
    );
  const draw = () => {
    known.box.textContent = '';
    known.box.append(...shownFields(known).map((one) => drawOne(ctx, node, one)));
    if (known.isUnread) known.box.append(drawUnread(ctx, () => void readAgain(() => anchorIn(ctx)?.focus())));
  };
  known.draw = redraw;
  draw();
  if (known.shown === ctx.shown) return known.box;
  known.shown = ctx.shown;
  void readAgain();
  return known.box;
}

/** Saves what was put in and taken out. */
function saveChange(ctx, open, known, { put, out, redraw, isOff = false }) {
  const { node, field } = open;
  const job = { field, put, out };
  // A row that an earlier change made was only a name then.
  const refNow = ({ ref, name }) => {
    const own = known.fields.find((one) => isSame(one, field))?.links ?? [];
    return ref ?? own.find((one) => known.links.get(one)?.name === name) ?? name;
  };
  let made = [];
  job.requests = () => {
    made = job.put.filter((one) => one.add && !one.isMade);
    for (const one of made) one.isMade = true;
    const which = field.field ? { field: field.field } : { name: field.name };
    const [set, was] = [job.put, job.out].map((list) => list.map(refNow));
    const link = { op: 'link_note', table: field.table, note: node.id, ...which, set, was };
    return [...made.flatMap(({ before }) => before), link];
  };
  job.refused = () => made.forEach((one) => (one.isMade = false));
  job.done = () => {
    // A choice that was made meanwhile is not drawn over, and nor is what is being typed.
    open.isStale = Boolean(open.chosen || open.isInUse?.());
    if (open.isStale) return;
    open.saw = null;
    redraw();
  };
  job.said = (isRead) => {
    if (!isRead) return say('savedOnly', { name: field.name });
    const rows = rowsOf(known, field).map(({ name }) => name).join(', '); // prettier-ignore
    return rows ? say('saved', { name: field.name, rows }) : say(isOff ? 'tookOff' : 'cleared', { name: field.name });
  };
  return saveField(ctx, known, job);
}

/** The box that rows are picked in. What was picked is saved when the user leaves it. */
function pickBox(ctx, open, { known, rows, redraw }) {
  const { field } = open;
  const about = { kind: 'link', link: { table: field.table, title: field.title, several: true }, links: known.links };
  const pick = linkBox(ctx, about, refsOf(rows).join('\n') || null, { onPick: () => done() });
  const { box, list, told } = pick;
  // What was picked stays when the panel is drawn again, until it is saved.
  const isKnown = ({ ref }) => ref && known.links.has(ref);
  pick.chosen =
    open.chosen ?? rows.map((one) => (isKnown(one) && pick.chosen.find(({ ref }) => ref === one.ref)) || one);
  open.isInUse = () => box.isConnected && (box.value.trim() !== '' || !list.hidden);
  if (open.chosen) pick.picked = { isMany: true };
  if (pick.chosen.length > 0) box.placeholder = say('another');
  open.saw ??= pick.chosen;
  pick.onChange = () => {
    open.chosen = pick.chosen;
    picking(ctx, known, field);
  };
  const nothing = () => {
    pickedNothing(ctx, known, field);
    if (!open.isStale || open.isInUse()) return;
    Object.assign(open, { isStale: false, saw: null });
    redraw();
  };
  const finish = async () => {
    if (!open.chosen) return void nothing();
    const lost = open.chosen.filter((one) => one.words && !one.add).map(({ name }) => name);
    const chosen = open.chosen.filter((one) => one.ref || one.add);
    const change = changeOf(open.saw, chosen);
    const table = field.title || untitled();
    if (lost.length > 0) ctx.setStatus(say('noRow', { table, typed: lost.join(', ') }));
    // What is picked from now on is another change.
    Object.assign(open, { chosen: null, saw: chosen });
    if (change.put.length + change.out.length === 0) return void nothing();
    await saveChange(ctx, open, known, { ...change, redraw });
  };
  const done = () => {
    pick.close();
    const wait = pick.leave?.();
    if (wait) return void wait.then(finish);
    void finish();
  };
  Object.assign(box.dataset, { k: 'note-link-box', first: '1' });
  box.setAttribute('aria-label', field.name);
  box.oninput = () => pick.typed();
  box.onclick = () => pick.open();
  box.onkeydown = (ev) => {
    if (ev.isComposing || pick.key(ev, null)) return;
    if (ev.key === 'Enter') return void (ev.preventDefault(), done());
    if (ev.key !== 'Escape' || list.hidden) return;
    // The first Escape closes the list, and the next one the panel.
    ev.preventDefault();
    ev.stopPropagation();
    box.value = '';
    pick.close();
  };
  box.onblur = () => setTimeout(done);
  // A new field is there to be filled in.
  if (rows.length === 0) setTimeout(() => box.isConnected && box.ownerDocument.activeElement === box && pick.open());
  return [box, list, told];
}

function nameLine(ctx, open, { known, redraw }) {
  const { doc } = ctx;
  const { field } = open;
  const line = mk(doc, 'label', 'tk-f-row tk-f-wide');
  const box = mk(doc, 'input', 'tk-f-in');
  Object.assign(box, { type: 'text', value: field.name, maxLength: 80, autocomplete: 'off' });
  box.dataset.k = 'note-link-name';
  const rename = async () => {
    const to = box.value.replace(/\s+/g, ' ').trim();
    if (!to || to === field.name) return void (box.value = field.name);
    const from = field.name;
    // Until the answer is there, leaving the box again sends nothing.
    field.name = to;
    const requests = () => [{ op: 'rename_note_links', table: field.table, field: field.field, to }];
    const job = { field: { ...field, field: `name/${field.field}` }, requests };
    const how = await saveField(ctx, known, { ...job, said: () => say('renamed', { name: from, to }) });
    if (how === 'refused') field.name = from;
    if (!open.chosen) redraw();
  };
  box.onchange = () => void rename();
  line.append(mk(doc, 'span', '', say('name')), box);
  return line;
}

const headingOf = ({ name, title }) => {
  const table = title || untitled();
  return say(name === table ? 'rows' : 'rowsFor', { name, table });
};
const anchorIn = (ctx) => ctx.ui.treeHost.querySelector?.('[data-k="add-field"]');

/** Fills the panel of one field. */
function fill(ctx, open) {
  const { doc, screen } = ctx;
  const { node, field } = open;
  const body = screen.body[PANEL];
  const known = knownOf(ctx, node.id);
  // Another panel may have made this field meanwhile.
  const isMade = ({ table, name }) => table === field.table && name.toLowerCase() === field.name.toLowerCase();
  field.field ??= known.fields.find(isMade)?.field;
  const rows = rowsOf(known, field);
  const redraw = () => {
    if (screen.panels.current() !== PANEL || ctx.local.openRowLink !== open) return;
    keepFocus(doc, body, () => fill(ctx, open));
    screen.panels.holdFocus();
  };
  body.textContent = '';
  body.classList.add('tk-f-pick-rows');
  const line = mk(doc, 'div', 'tk-f-row tk-f-wide');
  line.append(mk(doc, 'span', '', headingOf(field)));
  if (rows.length > 0) line.append(mk(doc, 'p', 'tk-dt-row-links', rows.map(({ name }) => name).join(', ')));
  line.append(...pickBox(ctx, open, { known, rows, redraw }));
  body.append(line);
  for (const { ref, name: called } of rows.filter((one) => one.ref)) {
    const { state } = known.links.get(ref) ?? {};
    const name = known.links.has(ref) ? nameOfLink(known, ref) : called;
    if (state) body.append(mk(doc, 'p', 'tk-nm-note', state === 'bin' ? say('inBin', { name }) : say('isGone')));
    else {
      const { table, row } = readRef(ref);
      const run = () => void goToRow(ctx, table, row);
      body.append(menuRow(doc, { key: `note-link-${row}`, label: say('toRow', { name }), iconName: 'open', run }));
    }
  }
  if (rows.length === 0) return;
  const off = async () => {
    open.chosen = null;
    const how = await saveChange(ctx, open, known, { put: [], out: rows, redraw, isOff: true });
    if (how === 'refused') return;
    // The button that opened the panel is gone with the field.
    screen.panels.close({ refocus: false });
    anchorIn(ctx)?.focus();
  };
  // A new field can get another name once it is there.
  if (field.field) body.append(nameLine(ctx, open, { known, redraw }));
  body.append(menuRow(doc, { key: 'note-link-off', label: say('takeOff'), run: () => void off() })); // prettier-ignore
}

/** Opens the panel of a field, also of one that has no row yet. That one is only kept once a row is picked. */
export function openLink(ctx, node, field, button) {
  const { screen } = ctx;
  const { openRowLink: was } = ctx.local;
  if (screen.panels.current() === PANEL && was?.node.id === node.id && isSame(was.field, field)) return void screen.panels.close(); // prettier-ignore
  const open = { node, field: { ...field } };
  ctx.local.openRowLink = open;
  screen.fill[PANEL] = () => fill(ctx, open);
  screen.panels.open(PANEL, button);
}

const isNameTaken = (ctx, known, name) =>
  [...known.known, ...ctx.local.fields].some((one) => one.name.toLowerCase() === name.toLowerCase());
/** The name, or the name with a number when another field has it. */
function freeName(ctx, known, name) {
  const short = name.slice(0, 76);
  let free = short;
  for (let n = 2; isNameTaken(ctx, known, free); n += 1) free = `${short} ${n}`;
  return free;
}

/**
 * What the panel that adds a field offers for this: the fields of links that other notes have, and a new one. `name` is what
 * was typed, and `list` is where the rows go. `back` draws the panel as it was.
 */
export function addRowLinks(ctx, node, { name, list, back }) {
  if (!canLink(ctx, node)) return;
  const { doc } = ctx;
  const known = knownOf(ctx, node.id);
  const anchor = () => anchorIn(ctx);
  const others = known.known.filter(
    (one) => !known.fields.some((own) => isSame(own, one)) && one.name.toLowerCase().includes(name.toLowerCase()),
  );
  const isTaken = isNameTaken(ctx, known, name);
  const choose = async () => {
    try {
      const { tables } = await askLinks(ctx, 'tables', {});
      list.textContent = '';
      list.append(menuHeading(doc, name ? say('which', { name }) : say('whichFirst')));
      for (const { id, title } of tables) {
        const field = { table: id, title, name: freeName(ctx, known, name || title || untitled()) };
        const run = () => openLink(ctx, node, field, anchor());
        list.append(menuRow(doc, { key: `link-to-${id}`, label: title || untitled(), run }));
      }
      if (tables.length === 0) list.append(mk(doc, 'p', 'tk-nm-note', say('none')));
      list.append(menuRow(doc, { key: 'link-back', label: say('back'), run: back }));
      list.querySelector?.('button')?.focus();
    } catch (err) {
      ctx.setStatus(say('failed', { why: err.message }));
    }
  };
  const isNew = !name || !isTaken;
  if (others.length === 0 && !isNew) return;
  list.append(menuHeading(doc, say('heading')));
  for (const one of others) {
    const run = () => openLink(ctx, node, one, anchor());
    const hint = say('linksTo', { table: one.title || untitled() });
    list.append(menuRow(doc, { key: `use-rows-${one.field}`, label: one.name, hint, run }));
  }
  if (isNew) list.append(menuRow(doc, { key: 'new-rows', label: say('link'), hint: say('linkHint'), run: () => void choose() })); // prettier-ignore
}
