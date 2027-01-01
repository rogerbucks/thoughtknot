// The panel of a row of a data table (#3542): every value of it, one under the other, for a table with many columns or a
// narrow screen. With several rows marked, it says how many and removes them.

import { askIn, noteButton, whatGoes } from './data-table-note.js';
import { rowAt, rowsSeen, tell } from './data-table-model.js';
import { keepCell, leaveCell } from './data-table-keep.js';
import { openPanel } from './data-table-filter.js';
import { LONGEST } from './data-table-edit.js';
import { change, dropDraft, draftOf, inBox, isPick, readCell, saveCell, toStore, signKey } from './data-table-save.js';
import { readValue } from './field-values.js';
import { makeBox } from './note-fields.js';
import { isHalfDate } from './note-fields-data.js';
import { apart, askLinks, fromPick, goToRow, linkBox, nameOfLink, noteNames, stays } from './data-table-pick.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { region } from './region.js';
import { readRef, refsIn } from './row-links.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataRow', {
  row: 'Row {n}',
  many: { one: '{count} row is marked.', other: '{count} rows are marked.' },
  remove: { one: 'Remove this row', other: 'Remove {count} rows' },
  removed: { one: 'Removed {count} row. It is in the Bin.', other: 'Removed {count} rows. They are in the Bin.' },
  open: 'Open {name}',
  inBin: 'That row is in the Bin.',
  uses: 'Used in {table}, {column}',
  usesNotes: 'Notes that link here, in {field}',
  usesMore: { one: 'And {count} more.', other: 'And {count} more.' },
  hint: 'Hold Shift and press another row number to mark all the rows between.',
  notRemoved: 'Nothing was removed. {why}',
  gone: 'This row is not in the table now.',
  clash: 'It says "{now}" since, changed on another device.',
  empty: 'nothing',
  useMine: 'Use mine',
  useTheirs: 'Use the other',
  moved: 'The table changed meanwhile, so those rows are not marked now. Mark them again.',
});

/** Neighbours as one range, so that a request for many rows stays short. */
function asRanges(rows) {
  const ranges = [];
  for (const row of [...rows].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && last[1] === row - 1) last[1] = row;
    else ranges.push([row, row]);
  }
  return ranges;
}

/** Whether the panel of the row is still what the user looks at. */
const isOpenOn = ({ screen }, body) => screen.panels.current() === 'data-row' && screen.body['data-row'] === body;

/** Removes the rows that were marked when the panel was opened: `id` alone, or all from one place to another. */
async function remove(view, { id, range, body }) {
  const { ctx, model } = view;
  const isMany = range[0] !== range[1];
  if (isMany && !model.range?.every((i) => range.includes(i))) {
    ctx.screen.panels.close();
    return void ctx.setStatus(say('moved'));
  }
  const seen = isMany ? await rowsSeen(ctx, model, ...range) : [{ row: id }];
  if (!seen) return void ctx.screen.panels.close();
  const rows = asRanges(seen.map(({ row }) => row));
  // Rows that are not on the screen can have notes too, so the server is asked for each removal.
  const goes = await whatGoes(ctx, model.id, rows).catch((err) => ({ err }));
  if (goes.err) return void ctx.setStatus(say('notRemoved', { why: goes.err.message }));
  const go = async () => {
    ctx.screen.panels.close();
    model.range = null;
    const words = say('removed', { count: seen.length }) + goes.said;
    const out = await change(ctx, model, [{ op: 'remove_rows', table: model.id, rows }], words);
    // Their notes can be on the screen as well.
    if (out) await ctx.loadStage();
  };
  if (!goes.ask) return void (await go());
  if (!isOpenOn(ctx, body)) return;
  // Nothing draws the row over the question.
  model.refill = null;
  ctx.screen.fill['data-row'] = () => {};
  askIn(ctx, body, goes.ask, () => void go());
}

const openLink = (ctx, { table, row }, name, key) =>
  barButton(ctx.doc, {
    ...{ key: `data-open-${key}`, label: say('open', { name }), text: say('open', { name }), iconName: 'open' },
    run: () => void goToRow(ctx, table, row),
  });

/** What points to this row, by table and column. It is read when the panel opens, and stays until it is opened again. */
function usesOf({ ctx, model }, row, kept) {
  const { doc } = ctx;
  const box = mk(doc, 'div', 'tk-dt-uses');
  const draw = () => {
    box.textContent = '';
    for (const { table, title, name, count, rows } of kept.used ?? []) {
      box.append(menuHeading(doc, say('uses', { table: title || untitled(), column: name })));
      for (const one of rows) {
        const label = one.name ?? say('row', { n: one.row });
        const run = () => void goToRow(ctx, table, one.row);
        box.append(menuRow(doc, { key: `data-use-${table}-${one.row}`, label, run }));
      }
      if (count > rows.length) box.append(mk(doc, 'p', 'tk-nm-note', say('usesMore', { count: count - rows.length })));
    }
    for (const { name, count, notes } of kept.notes ?? []) {
      box.append(menuHeading(doc, say('usesNotes', { field: name })));
      for (const { note, title } of notes) {
        const run = () => {
          ctx.screen.panels.close({ refocus: false });
          ctx.openNote(note);
        };
        box.append(menuRow(doc, { key: `data-use-note-${note}`, label: title || untitled(), run }));
      }
      if (count > notes.length)
        box.append(mk(doc, 'p', 'tk-nm-note', say('usesMore', { count: count - notes.length })));
    }
  };
  if (kept.used) draw();
  else {
    askLinks(ctx, 'uses', { table: model.id, rows: [row.row] }).then(
      ({ used, notes }) => {
        Object.assign(kept, { used, notes });
        draw();
      },
      () => {},
    );
  }
  return box;
}

/** A value that was changed on two devices. In a cell Enter and Delete choose, and here there are two buttons. */
function askClash({ ctx, model }, row, field, draft) {
  const { doc } = ctx;
  const key = `${row.row}-${field.id}`;
  const now = draft.now ?? null;
  const choose = (name, label, run) =>
    barButton(doc, {
      ...{ key: `data-${name}-${key}`, label: `${label}: ${field.name}`, text: label },
      run: () => {
        // Something else was typed in the box meanwhile, and leaving the box saves that.
        if (draftOf(model, row.row, field) !== draft) return;
        run();
        // The buttons go with the question.
        const box = [...ctx.screen.body['data-row'].querySelectorAll('[data-k]')];
        box.find((el) => el.dataset.k === `data-value-${key}`)?.focus();
      },
    });
  const mine = () => void saveCell(ctx, model, { row: row.row, field, was: now, value: draft.value });
  const theirs = () => {
    dropDraft(ctx, model, row.row, field);
    tell(model);
  };
  return [
    mk(doc, 'p', 'tk-f-why', say('clash', { now: readCell(field, now).text || say('empty') })),
    choose('mine', say('useMine'), mine),
    choose('theirs', say('useTheirs'), theirs),
  ];
}

function valueLine(view, row, field) {
  const { ctx, model } = view;
  const { doc } = ctx;
  const draft = draftOf(model, row.row, field);
  // A label would send each press on the list or the button to the box.
  const line = mk(doc, field.kind === 'link' || draft?.isClash ? 'div' : 'label', 'tk-f-row');
  line.append(mk(doc, 'span', '', field.name));
  const raw = draft ? draft.value : row[field.id];
  const { text, why } = readCell(field, raw, view.isFixed);
  const refs = refsIn(raw);
  const states = refs.map((ref) => field.links?.get(ref)?.state);
  const there = field.kind === 'link' ? refs.filter((_, i) => !states[i]) : [];
  if (view.isFixed) line.append(mk(doc, 'p', 'tk-nm-note', text || '–'));
  else {
    const { fits, empty } = readValue(field, raw);
    const isText = field.kind === 'date' && !fits && !empty;
    const pick = field.kind === 'link' ? linkBox(ctx, field, raw, { onPick: () => save() }) : null;
    const { box } = pick ?? makeBox(doc, isText ? { kind: 'text' } : field, inBox(field, raw), fits || empty);
    const stored = box.value;
    box.dataset.k = `data-value-${row.row}-${field.id}`;
    box.maxLength = LONGEST;
    box.setAttribute('aria-label', field.name);
    if (pick)
      pick.onChange = () => {
        box.dataset.typed = '1';
        isTyping();
      };
    const wasThere = () => (draft?.isClash ? draft.now : draft ? draft.was : row[field.id]) ?? null;
    const leave = () => void leaveCell(ctx, model, row.row, field);
    const isTyping = () => {
      ctx.saving?.typed(signKey(model, row.row, field));
      const typed = isHalfDate(box) ? null : pick ? fromPick(pick) : toStore(field, box.value);
      if (!typed) return;
      const { value, before, added } = typed;
      keepCell(ctx, model, { row: row.row, field, was: wasThere(), value, before, added }, { isOpen: true });
    };
    const save = () => {
      pick?.close();
      const wait = pick?.leave?.();
      if (wait) return void wait.then(saveNow);
      saveNow();
    };
    let added = null;
    const saveNow = () => {
      box.dataset.typed = '';
      if (box.value === stored && !pick?.picked) return leave();
      const use = (out) => {
        noteNames(model, out);
        if (out.unsure) ctx.setStatus(out.unsure);
        const was = wasThere();
        // Leaving the box after Enter would add the row again.
        const isAgain = Boolean(out.before) && added === out.value;
        added = out.before ? out.value : null;
        if (isAgain) return;
        if (out.value !== was || out.before)
          void saveCell(ctx, model, {
            row: row.row,
            field,
            was,
            value: out.value,
            before: out.before,
            added: out.added,
          });
        else leave();
      };
      if (pick && stays(ctx, field, raw, pick, use)) {
        box.value = stored;
        leave();
      } else use(pick ? (fromPick(pick) ?? { value: raw ?? null }) : toStore(field, box.value));
    };
    box.oninput = () => {
      box.dataset.typed = '1';
      isTyping();
      pick?.typed();
    };
    if (pick) {
      box.onclick = () => pick.open();
      box.onkeydown = (ev) => {
        if (ev.isComposing || pick.key(ev, null)) return;
        // With nothing to pick, Enter is the end of it, as in a cell.
        if (ev.key === 'Enter' && pick.chosen) return void (ev.preventDefault(), save());
        if (ev.key !== 'Escape' || pick.list.hidden) return;
        // The first Escape closes the list and leaves the link as it was. The next one closes the panel.
        ev.preventDefault();
        ev.stopPropagation();
        if (refs.length > 0 || pick.chosen) box.value = stored;
        box.dataset.typed = box.value === stored && !pick.picked ? '' : '1';
        pick.close();
      };
    }
    if (isPick(field)) box.onchange = save;
    // Once the focus is where it goes, so that drawing the panel again can keep it there.
    box.onblur = () => setTimeout(save);
    // The box of several is for the next one, so what is there is said above it.
    if (pick?.chosen && text) line.append(mk(doc, 'p', 'tk-dt-row-links', text));
    line.append(box, ...(pick ? [pick.list, pick.told] : []));
  }
  if (states.includes('bin')) line.append(mk(doc, 'p', 'tk-nm-note', say('inBin')));
  for (const [i, ref] of there.entries()) {
    const key = `${row.row}-${field.id}${i > 0 ? `-${i}` : ''}`;
    const open = openLink(ctx, readRef(ref), nameOfLink(field, ref), key);
    const hint = mk(doc, 'p', 'tk-nm-note');
    line.append(open);
    void apart(ctx, field, ref).then((text) => {
      hint.textContent = text;
      if (text) open.after(hint);
    });
  }
  if (draft?.isClash && !view.isFixed) line.append(...askClash(view, row, field, draft));
  else if (why ?? draft?.why) line.append(mk(doc, 'p', 'tk-f-why', draft?.why ?? why));
  return line;
}

/** The rows that are marked, or the one at `place` in a view that isn't the table: `{ row, at }`. */
export function openRow(view, button, place = null) {
  const { ctx, model } = view;
  const { doc } = ctx;
  const range = place ? [place.at, place.at] : [Math.min(...model.range), Math.max(...model.range)];
  const count = range[1] - range[0] + 1;
  // Rows can move while the panel is open, so it stays with the row that was pressed.
  const id = place?.row ?? rowAt(model, range[0])?.row;
  const isIt = (one) => one.row === id;
  const find = () => [...model.pages.values()].flat().find(isIt) ?? view.rows?.().find(isIt);
  const kept = { used: null, notes: [] };
  const fill = (body) => {
    if (count > 1) body.append(mk(doc, 'p', 'tk-nm-note', say('many', { count })));
    else {
      const row = find();
      if (!row) return void body.append(mk(doc, 'p', 'tk-nm-note', say('gone')));
      body.append(mk(doc, 'p', 'tk-nm-note', say('row', { n: region().number(range[0] + 1) })));
      const note = noteButton(view, row);
      if (note) body.append(note);
      body.append(
        ...model.fields.map((field) => valueLine(view, row, field)),
        ...(model.kept ? [] : [usesOf(view, row, kept)]),
      );
    }
    if (view.isFixed) return;
    const run = () => void remove(view, { id, range, body });
    body.append(menuRow(doc, { key: 'data-rows-off', label: say('remove', { count }), run }));
    if (count === 1 && !model.isWhole) body.append(mk(doc, 'p', 'tk-nm-note', say('hint')));
  };
  openPanel(view, 'data-row', button, fill, { isFresh: count > 1 });
}
