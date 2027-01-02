// Setting a field on several items at once (#3346): for the selected ones from their bar, and for a dragged one by letting
// it go in another group. Each is one step of Undo.

import { canHaveFields, formulaOf } from './field-values.js';
import { isFormula } from './formula-parse.js';
import { makeBox } from './note-fields.js';
import { draftKey, fieldsFor, inWords, noteOf, readTyped } from './note-fields-data.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { readingLine } from './note-typed.js';
import { undoThis } from './note-screen-undo.js';
import { ownFields } from './record-facts.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { itemCount } from './common-words.js';
import { wordsFor } from './words.js';

const words = wordsFor('noteMany', {
  whichField: 'Which field',
  chooseField: 'Choose a field',
  cleared: 'Cleared {name} on {how}.',
  isSet: 'Set {name} to {value} on {how}.',
  dateNotComplete: 'That date is not complete.',
  fillValueFirst: 'Fill in a value first, or press Clear.',
  set: 'Set on {how}',
  clear: 'Clear on {how}',
  setField: 'Set a field on {how}',
  theseItemsHave: 'These items have no fields.',
  thereNoFields: 'There are no fields yet. Add one to a note first.',
});

const SHOWN_MS = 10_000;
export const counted = itemCount;

/** Saves a change to several items. After a failure the screen shows what is there now, so the next try starts from that. */
export async function saveMany(ctx, save, message) {
  const { doc, hostEl } = ctx;
  try {
    await save();
  } finally {
    await ctx.loadStage();
  }
  await ctx.onChecked().catch(() => {});
  showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx), durationMs: SHOWN_MS });
}

/** Sets fields on these items, all or none. `setFor` gives what each one gets, as `[field, value]` pairs. */
export function setAllOnMany(ctx, nodes, setFor, message) {
  const save = async () => {
    const touched = [];
    // One that has nothing to change since is left out, and the others go on.
    const changes = nodes.flatMap(({ id }) => {
      const now = noteOf(ctx, id);
      const pairs = setFor(now);
      if (pairs.length === 0) return [];
      touched.push(...pairs.map(([field]) => draftKey(ctx, now, field)));
      const set = Object.fromEntries(pairs.map(([field, value]) => [field.id, value]));
      return { node_id: id, expected_rev: now.rev, set };
    });
    if (changes.length === 0) return;
    await ctx.api(`${ctx.coreBase()}/fields/values`, { method: 'POST', body: { changes } });
    for (const key of touched) ctx.local.fieldDrafts.delete(key);
  };
  return saveMany(ctx, save, message);
}

/** Sets a field on these items. `valueFor` gives the value of each one, and null clears it. */
export const setOnMany = (ctx, nodes, field, valueFor, message) =>
  setAllOnMany(ctx, nodes, (node) => [[field, valueFor(node)]], message);

function fieldPicker(ctx, nodes, now, pick) {
  const { doc } = ctx;
  const own = fieldsFor(ctx, nodes);
  // What a record says of itself is no field that a note can get.
  const rest = ownFields(ctx.local.fields).filter((f) => !own.includes(f));
  const all = [...own, ...rest].filter((f) => !formulaOf(f) && !f.isFixed);
  const box = mk(doc, 'select', 'tk-nm-input');
  box.dataset.k = 'set-field';
  box.setAttribute('aria-label', words('whichField'));
  for (const { id, name } of [{ id: '', name: words('chooseField') }, ...all]) {
    const option = mk(doc, 'option', '', name);
    option.value = id;
    option.selected = id === now;
    box.append(option);
  }
  box.value = now;
  box.onchange = () => pick(all.find((f) => f.id === box.value) ?? null);
  return { box, hasAny: all.length > 0 };
}

/** Fills the panel that sets one field on the selected items. */
export function fillSetMany(ctx, body, readNodes) {
  const { doc, screen } = ctx;
  const nodes = readNodes().filter(canHaveFields);
  const how = counted(nodes.length);
  const value = mk(doc, 'div', 'tk-nm-part');
  const draw = (field) => {
    value.textContent = '';
    if (!field) return;
    const { box, isPick } = makeBox(doc, field, '', true);
    const reading = isPick ? null : readingLine(doc, field, box);
    if (reading) box.oninput = reading.show;
    box.className = 'tk-nm-input';
    box.dataset.k = 'set-value';
    box.setAttribute('aria-label', field.name);
    const why = mk(doc, 'p', 'tk-t-why');
    why.setAttribute('role', 'alert');
    const send = (typed) => {
      const read = readTyped(ctx, field, typed);
      why.textContent = read.why ?? '';
      if (read.why) return;
      const value = read.value === null ? null : isFormula(typed.trim()) ? typed.trim() : inWords(field, read.value);
      const say =
        value === null ? words('cleared', { name: field.name, how }) : words('isSet', { name: field.name, value, how });
      void screen.run(() => setOnMany(ctx, nodes, field, () => read.value, say));
    };
    const set = () => {
      if (box.validity?.badInput) why.textContent = words('dateNotComplete');
      else if (box.value.trim() === '') why.textContent = words('fillValueFirst');
      else send(box.value);
    };
    box.onkeydown = (ev) => {
      if (ev.key !== 'Enter' || ev.isComposing) return;
      ev.preventDefault();
      set();
    };
    value.append(
      box,
      ...(reading ? [reading.line] : []),
      why,
      menuRow(doc, { key: 'set-go', label: words('set', { how }), run: set }),
      menuRow(doc, { key: 'set-clear', label: words('clear', { how }), run: () => send('') }),
    );
  };
  const { box, hasAny } = fieldPicker(ctx, nodes, '', draw);
  body.textContent = '';
  body.append(menuHeading(doc, words('setField', { how })));
  if (nodes.length === 0) body.append(mk(doc, 'p', 'tk-nm-note', words('theseItemsHave')));
  else if (!hasAny) body.append(mk(doc, 'p', 'tk-nm-note', words('thereNoFields')));
  else body.append(box, value);
}
