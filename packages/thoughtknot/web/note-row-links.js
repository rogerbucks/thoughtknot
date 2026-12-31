// A field of a note that links to rows of a data table (#3542), such as Supplier. It stands with the other fields under the
// title, and pressing it opens a panel to pick rows, go to one, or give the field another name. The links are not in the note
// itself: the server keeps them beside it, and only the user's own window can ask for them.

import { canHaveFields } from './field-values.js';
import { linksOf, reload } from './data-table-model.js';
import { askLinks, goToRow, linkBox, nameOfLink } from './data-table-pick.js';
import { sayDone, send, undoable } from './data-table-save.js';
import { barButton, keepFocus, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { linkWords, readRef } from './row-links.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteRowLinks', {
  open: '{name}: {rows}. Change it',
  toRow: 'Open {name}',
  rows: 'Rows of {table}',
  saved: '{name} is now {rows}.',
  cleared: '{name} was cleared.',
  notSaved: 'Not saved. {why}',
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
const isSame = (a, b) => a.table === b.table && a.name.toLowerCase() === b.name.toLowerCase();

/** What is known of the links of a note. It stays until it is read again. */
function knownOf(ctx, id) {
  const all = (ctx.local.noteRowLinks ??= new Map());
  const key = `${ctx.coreBase()}/${id}`;
  if (!all.has(key)) all.set(key, { shown: null, fields: [], known: [], links: new Map(), box: null });
  return all.get(key);
}

async function read(ctx, id, known) {
  const turn = (known.turn = {});
  const { fields, known: others, links } = await askLinks(ctx, 'note', { note: id });
  if (known.turn === turn) Object.assign(known, { fields, known: others, links: linksOf(links) });
}

const wordsOf = (known, { links }) => linkWords(known.links, links.join('\n'));

function drawOne(ctx, node, known, field) {
  const { doc } = ctx;
  const wrap = mk(doc, 'div', 'tk-f');
  const rows = wordsOf(known, field);
  const button = barButton(doc, {
    ...{ key: `rows-${field.table}-${field.name}`, label: say('open', { name: field.name, rows }), text: field.name },
    ...{ cls: 'tk-f-name tk-f-rows', menu: true, run: (el) => openLink(ctx, node, field, el) },
  });
  button.dataset.panel = PANEL;
  button.dataset.each = 'rows';
  button.append(mk(doc, 'span', 'tk-f-rows-names', rows));
  wrap.append(button);
  return wrap;
}

/** The fields of a note that link to rows. They come once they are read, and what was there stays until then. */
export function renderRowLinks(ctx, node) {
  if (!canLink(ctx, node)) return null;
  const known = knownOf(ctx, node.id);
  known.box = mk(ctx.doc, 'div', 'tk-f-links');
  const draw = () => {
    known.box.textContent = '';
    known.box.append(...known.fields.map((field) => drawOne(ctx, node, known, field)));
  };
  known.draw = draw;
  draw();
  if (known.shown === ctx.shown) return known.box;
  known.shown = ctx.shown;
  read(ctx, node.id, known).then(
    () => keepFocus(ctx.doc, known.box, () => known.draw()),
    () => (known.shown = null),
  );
  return known.box;
}

/** Sends one change, says so with Undo, and reads the note again. True when it was saved. */
async function save(ctx, { node, field }, requests, words) {
  const known = knownOf(ctx, node.id);
  try {
    const out = await ctx.asStep(() => send(ctx, ctx.coreBase(), requests));
    await read(ctx, node.id, known);
    // A row that was added for it can be on the screen as well.
    for (const model of ctx.local.dataTables?.values() ?? [])
      if (requests.length > 1 && model.id === field.table) reload(ctx, model);
    await ctx.loadStage();
    sayDone(ctx, words(known), undoable(out));
    return true;
  } catch (err) {
    ctx.setStatus(say('notSaved', { why: err.message }));
    return false;
  }
}

/** The box that rows are picked in. What was picked is saved when the user leaves it. */
function pickBox(ctx, open, { known, links, redraw }) {
  const { node, field } = open;
  const about = { kind: 'link', link: { table: field.table, title: field.title, several: true }, links: known.links };
  let isBusy = false;
  const pick = linkBox(ctx, about, links.join('\n') || null, { onPick: () => done() });
  const { box, list, told } = pick;
  const finish = async () => {
    if (isBusy || !pick.picked) return;
    const lost = pick.chosen.filter((one) => one.words && !one.add).map(({ name }) => name);
    const chosen = pick.chosen.filter((one) => one.ref || one.add);
    const set = chosen.map(({ ref, name }) => ref ?? name);
    const table = field.title || untitled();
    if (lost.length > 0) ctx.setStatus(say('noRow', { table, typed: lost.join(', ') }));
    if (set.join('\n') === links.join('\n')) return;
    isBusy = true;
    const link = { op: 'link_note', table: field.table, note: node.id, name: field.name, set, was: links };
    const made = chosen.flatMap((one) => one.before ?? []);
    const rows = chosen.map(({ name }) => name).join(', ');
    const said = () => (rows ? say('saved', { name: field.name, rows }) : say('cleared', { name: field.name }));
    if (await save(ctx, open, [...made, link], said)) redraw();
    else isBusy = false;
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
  if (links.length === 0) setTimeout(() => box.isConnected && box.ownerDocument.activeElement === box && pick.open());
  return [box, list, told];
}

function nameLine(ctx, open, redraw) {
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
    const request = { op: 'rename_note_links', table: field.table, name: from, to };
    // Until the answer is there, leaving the box again sends nothing.
    field.name = to;
    const isSaved = await save(ctx, open, [request], () => say('renamed', { name: from, to }));
    if (!isSaved) field.name = from;
    redraw();
  };
  box.onchange = () => void rename();
  line.append(mk(doc, 'span', '', say('name')), box);
  return line;
}

/** Fills the panel of one field. */
function fill(ctx, open) {
  const { doc, screen } = ctx;
  const { node, field } = open;
  const body = screen.body[PANEL];
  const known = knownOf(ctx, node.id);
  const links = known.fields.find((one) => isSame(one, field))?.links ?? [];
  const redraw = () => {
    if (screen.panels.current() !== PANEL || ctx.local.openRowLink !== open) return;
    keepFocus(doc, body, () => fill(ctx, open));
    screen.panels.holdFocus();
  };
  body.textContent = '';
  const line = mk(doc, 'div', 'tk-f-row tk-f-wide');
  line.append(mk(doc, 'span', '', say('rows', { table: field.title || untitled() })));
  if (links.length > 0) line.append(mk(doc, 'p', 'tk-dt-row-links', linkWords(known.links, links.join('\n'))));
  line.append(...pickBox(ctx, open, { known, links, redraw }));
  body.append(line);
  const about = { links: known.links };
  for (const ref of links) {
    const { state } = known.links.get(ref) ?? {};
    const name = nameOfLink(about, ref);
    if (state) body.append(mk(doc, 'p', 'tk-nm-note', state === 'bin' ? say('inBin', { name }) : say('isGone')));
    else {
      const { table, row } = readRef(ref);
      const run = () => void goToRow(ctx, table, row);
      body.append(menuRow(doc, { key: `note-link-${row}`, label: say('toRow', { name }), iconName: 'open', run }));
    }
  }
  if (links.length === 0) return;
  const off = async () => {
    const request = { op: 'link_note', table: field.table, note: node.id, name: field.name, set: [], was: links };
    if (await save(ctx, open, [request], () => say('tookOff', { name: field.name }))) screen.panels.close();
  };
  body.append(nameLine(ctx, open, redraw), menuRow(doc, { key: 'note-link-off', label: say('takeOff'), run: () => void off() })); // prettier-ignore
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

/**
 * What the panel that adds a field offers for this: the fields of links that other notes have, and a new one. `name` is what
 * was typed, and `list` is where the rows go. `back` draws the panel as it was.
 */
export function addRowLinks(ctx, node, { name, list, back }) {
  if (!canLink(ctx, node)) return;
  const { doc } = ctx;
  const known = knownOf(ctx, node.id);
  const anchor = () => ctx.ui.treeHost.querySelector?.('[data-k="add-field"]');
  const others = known.known.filter(
    (one) => !known.fields.some((own) => isSame(own, one)) && one.name.toLowerCase().includes(name.toLowerCase()),
  );
  const isTaken = [...known.known, ...ctx.local.fields].some((one) => one.name.toLowerCase() === name.toLowerCase());
  const choose = async () => {
    try {
      const { tables } = await askLinks(ctx, 'tables', {});
      list.textContent = '';
      list.append(menuHeading(doc, name ? say('which', { name }) : say('whichFirst')));
      for (const { id, title } of tables) {
        const field = { table: id, title, name: name || title || untitled() };
        const run = () => openLink(ctx, node, { ...field, name: field.name.slice(0, 80) }, anchor());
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
    list.append(menuRow(doc, { key: `use-rows-${one.table}-${one.name}`, label: one.name, hint, run }));
  }
  if (isNew) list.append(menuRow(doc, { key: 'new-rows', label: say('link'), hint: say('linkHint'), run: () => void choose() })); // prettier-ignore
}
