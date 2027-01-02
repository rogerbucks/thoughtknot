// "Save this" (#3851): a name, and the level to keep it at. It opens in the menu that it was pressed in. The name is filled in,
// and the nearest level is chosen, so Save is enough. Nothing is copied or moved.

import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { isGroup } from './note-screen-used.js';
import { job, keepAsNew, nameOf, nameToKeep, opens } from './note-view-jobs.js';
import { openView } from './note-views.js';
import { asNew } from './note-views-save.js';
import { keepAt, keepCopyAt, levelsFor, saveAt } from './saved-here.js';
import { titleIn, treeOf } from './side-bar-tree.js';
import { wordsFor } from './words.js';

const say = wordsFor('saveThis', {
  saveThis: 'Save this...',
  title: 'Save this',
  name: 'Name',
  where: 'Where to keep it',
  here: 'Here, as a tab of {name}',
  save: 'Save',
  made: '“{name}” is a new view.',
  onlyMade: '“{name}” is a new view of this note. It could not be saved higher up.',
  hint: 'It shows what is there now. Nothing is copied or moved.',
  asIs: 'Keep it as it is now',
  asIsHint: 'a copy with its date',
  hereIn: 'Here, in {name}',
  hintCopy: 'The copy has this note and the items in it and in its groups. It does not change any more.',
  hintHere: 'It becomes a new tab beside this one.',
});
const MOST_NAME = 80;

/**
 * Saves the open view. Here it is a new tab. Higher up, a view that was changed becomes a tab in its own note first, and the
 * level gets a pointer to it.
 */
const saveView = (ctx, level, name, isCopy) =>
  job(ctx, async (id, given) => {
    if (isCopy) return keepCopyAt(ctx, level, { to: id, name, view: given });
    if (level === id || given.draft) {
      const row = await keepAsNew(ctx, id, given, name);
      opens(ctx, id, row.id);
      if (level === id) return say('made', { name: row.name });
      // The tab is there by now, so a failure says that, with Undo.
      const isTab = () => say('onlyMade', { name: row.name });
      return keepAt(ctx, level, { to: id, of: row.id, name }).catch(isTab);
    }
    const view = await asNew(ctx, id, given);
    return keepAt(ctx, level, { to: id, of: view.id, name });
  });

/** Whether the user is saving this item in the menu that is open. */
export const isSaving = ({ screen }, body, id) =>
  screen.panels.current() === 'item' && body.querySelector?.('[data-k="save-name"]')?.dataset.of === id;

/** Fills the menu with the name and the levels. `choices` are `{ id, label }`, and `save` gets the one that is chosen. */
function fillForm(ctx, body, { name, choices, save, close, of = null, isView = false }) {
  const { doc } = ctx;
  let chosen = choices[0].id;
  let isCopy = false;
  let filled = name(chosen);
  const box = mk(doc, 'input', 'tk-nm-input');
  Object.assign(box, { type: 'text', value: filled, maxLength: MOST_NAME, autocomplete: 'off' });
  Object.assign(box.dataset, { k: 'save-name', ...(of ? { of } : {}) });
  box.setAttribute('aria-label', say('name'));
  const list = mk(doc, 'div', 'tk-nm-list');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', say('where'));
  const note = mk(doc, 'p', 'tk-nm-note');
  const again = (key) => {
    draw();
    [...body.querySelectorAll('button')].find((el) => el.dataset.k === key)?.focus();
  };
  const asIs = mk(doc, 'div', 'tk-nm-list');
  const draw = () => {
    const turn = () => ((isCopy = !isCopy), again('save-copy'));
    asIs.textContent = '';
    asIs.append(
      menuRow(doc, { key: 'save-copy', label: say('asIs'), hint: say('asIsHint'), checked: isCopy, run: turn }),
    );
    list.textContent = '';
    const isTab = isView && chosen === ctx.local.activeContainerId;
    note.textContent = say(isCopy ? 'hintCopy' : isTab ? 'hintHere' : 'hint');
    for (const { id, label, asCopy = label } of choices) {
      const run = () => {
        chosen = id;
        // What was filled in goes by the level, and what the user typed stays.
        if (box.value === filled) box.value = name(id);
        filled = name(id);
        again(`save-at-${id}`);
      };
      list.append(menuRow(doc, { key: `save-at-${id}`, label: isCopy ? asCopy : label, checked: id === chosen, run }));
    }
  };
  const go = () => {
    const text = box.value.trim() || filled;
    close();
    void save(chosen, text, isCopy);
  };
  box.onkeydown = (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing) return;
    ev.preventDefault();
    go();
  };
  draw();
  body.textContent = '';
  body.append(
    menuHeading(doc, say('title')),
    box,
    menuHeading(doc, say('where')),
    list,
    asIs,
    note,
    barButton(doc, { key: 'save-this-go', label: say('save'), text: say('save'), cls: 'is-main', run: go }),
  );
  box.focus?.();
  box.select?.();
}

const named = (ctx, ids) => ids.map((id) => ({ id, label: titleIn(treeOf(ctx), id) }));

/** The line for the open view, in the menu of its tab. */
export function saveViewRow(ctx, body, close) {
  const id = ctx.local.activeContainerId;
  const view = openView(ctx, id);
  const title = titleIn(treeOf(ctx), id);
  // A new tab needs a name of its own. Higher up, a view that did not change keeps the one that it has.
  const asTab = view.draft ? nameToKeep(ctx, id, view) : null;
  const run = () =>
    fillForm(ctx, body, {
      name: (level) =>
        asTab ?? (level === id ? nameToKeep(ctx, id, view) : view.isFirst && !view.name ? title : nameOf(view)),
      choices: [
        { id, label: say('here', { name: title }), asCopy: say('hereIn', { name: title }) },
        ...named(ctx, levelsFor(ctx, id)),
      ],
      isView: true,
      save: (level, name, isCopy) => saveView(ctx, level, name, isCopy),
      close,
    });
  return menuRow(ctx.doc, { key: 'save-this', label: say('saveThis'), run });
}

/** The line for a note, a picture or a file, or nothing where no level can hold it. `from` is the note that it is in. */
export function saveThingRows(ctx, body, { node, from = null, close }) {
  if (!ctx.userApi() || !node || node._virtual || isGroup(node)) return [];
  const levels = levelsFor(ctx, node.id, from);
  if (levels.length === 0) return [];
  const run = () =>
    fillForm(ctx, body, {
      // Half an emoji at the cut is left out.
      name: () =>
        titleIn(treeOf(ctx), node.id)
          .slice(0, MOST_NAME)
          .replace(/[\ud800-\udbff]$/, ''),
      choices: named(ctx, levels),
      of: node.id,
      save: (level, name, isCopy) => saveAt(ctx, level, { to: node.id, name, isCopy }),
      close,
    });
  return [menuRow(ctx.doc, { key: 'save-this', label: say('saveThis'), run })];
}

/** The same line in the menu of an item. */
export const saveRow = (ctx, body, { node, from }) =>
  body.append(...saveThingRows(ctx, body, { node, from, close: () => ctx.screen.panels.close() }));
