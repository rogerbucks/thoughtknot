// Navigate on a phone (#3851): what is around the open note. Back is first, and then the note it is in, what is beside it,
// what is in it and what is linked to it, so that each is one press away. The whole side bar is one press further.
//
// It is made from what the side bar is made from, so nothing here can tell of a note that was left out.

import { untitled } from './common-words.js';
import { mk, menuHeading, menuRow } from './note-screen-menus.js';
import { usesOf } from './note-screen-used.js';
import { linkedTo } from './note-used-list.js';
import { openSaved } from './kept-copy.js';
import { savedIn } from './saved-here.js';
import { region } from './region.js';
import { showWhole } from './side-bar-size.js';
import { isHeading, titleIn, treeOf, wayDown } from './side-bar-tree.js';
import { goTo, placesUp } from './side-bar-way.js';
import { wayButtons } from './side-bar-way-rows.js';
import { wordsFor } from './words.js';

const say = wordsFor('navigate', {
  here: 'You are here',
  above: 'Above',
  beside: 'Beside',
  besideIn: 'Beside, in {group}',
  inside: 'Inside',
  saved: 'Saved here',
  linked: 'Linked',
  more: 'Show more',
  none: 'Nothing here yet',
  whole: 'Full tree and pins',
  screens: 'Other screens',
});
/** So many are listed of each at first. A phone shows about ten at once. */
const MOST = 30;

/** What is beside the open note, in the group or the note that the way down goes through: `{ group, ids }`. */
export function besideOf(tree, id, first) {
  const way = wayDown(tree, id, first);
  // From no topic the way starts at the note itself.
  const holder = way.at(-2) ?? null;
  if (!holder) return { group: null, ids: [] };
  const ids = tree.kidsOf(holder).filter((one) => one !== id && !isHeading(tree.nodesById.get(one)));
  return { group: isHeading(tree.nodesById.get(holder)) ? holder : null, ids };
}

function fillNavigate(ctx, screen) {
  const { doc, local } = ctx;
  const body = screen.body.navigate;
  const state = screen.navigate;
  const { activeContainerId: open, rootNodeId } = local;
  // What was opened in it belongs to the note that was open.
  if (state.of !== open) Object.assign(state, { of: open, isOpen: false, more: new Set() });
  const tree = treeOf(ctx);
  const leaves = (run) => () => (screen.panels.close({ refocus: false }), void run());
  const again = (key) => {
    fillNavigate(ctx, screen);
    [...body.querySelectorAll('button')].find((el) => el.dataset.k === key)?.focus();
  };
  const row = (part, id, hint = null) =>
    menuRow(doc, { key: `nav-${part}-${id}`, label: titleIn(tree, id), hint, run: leaves(() => goTo(ctx, id)) });
  const rows = (part, ids) => {
    const isAll = state.more.has(part) || ids.length <= MOST;
    const shown = (isAll ? ids : ids.slice(0, MOST)).map((id) => row(part, id));
    if (isAll) return shown;
    const run = () => (state.more.add(part), again(`nav-${part}-${ids[MOST]}`));
    return [...shown, menuRow(doc, { key: `nav-more-${part}`, label: say('more'), run })];
  };
  const section = (title, lines) => lines.length > 0 && body.append(menuHeading(doc, title), ...lines);

  const { back } = wayButtons(ctx, {});
  body.textContent = '';
  body.append(menuRow(doc, { key: 'nav-back', label: back.label, disabled: !back.run, run: leaves(() => back.run()) }));
  const here = mk(doc, 'p', 'tk-nav-here', tree.nodesById.has(open) ? titleIn(tree, open) : untitled());
  here.append(mk(doc, 'small', '', say('here')));
  body.append(here);
  const ups = placesUp(ctx);
  section(
    say('above'),
    ups.map(({ id, path }) => row('up', id, ups.length > 1 ? path : null)),
  );
  const { group, ids } = besideOf(tree, open, rootNodeId);
  section(group ? say('besideIn', { group: titleIn(tree, group) }) : say('beside'), rows('beside', ids));
  const savedRows = savedIn(ctx, open).map((saved) => {
    const { id, title, where } = saved;
    const hint = title === where ? null : where;
    return menuRow(doc, { key: `nav-${id}`, label: title, hint, run: leaves(() => openSaved(ctx, saved)) });
  });
  section(say('inside'), insideRows({ doc, tree, rows }, open));
  section(say('saved'), savedRows);
  const linked = linkedTo(usesOf(local, open))
    .map((node) => node.id)
    .filter((id) => id !== open && tree.nodesById.has(id));
  if (linked.length > 0) {
    const key = 'nav-linked';
    const run = () => ((state.isOpen = !state.isOpen), again(key));
    const fold = menuRow(doc, { key, label: say('linked'), hint: region().number(linked.length), run });
    fold.setAttribute('aria-expanded', String(state.isOpen));
    body.append(mk(doc, 'hr', 'tk-nav-line'), fold, ...(state.isOpen ? rows('linked', linked) : []));
  }
  body.append(
    mk(doc, 'hr', 'tk-nav-line'),
    menuRow(doc, { key: 'nav-whole', label: say('whole'), run: leaves(() => showWhole(ctx)) }),
  );
  if (screen.body.screens.children.length === 0) return;
  const toScreens = () => screen.panels.open('screens', ctx.ui.phoneBar.querySelector?.('[data-k="p-navigate"]'));
  body.append(menuRow(doc, { key: 'p-screens', label: say('screens'), run: toScreens }));
}

/** What is in the note: what stands in no group first, as in the tree, and each group with its name over it. */
function insideRows({ doc, tree, rows }, open) {
  const isGroup = (id) => isHeading(tree.nodesById.get(id));
  const kids = tree.kidsOf(open).filter((id) => id !== open);
  return [
    ...rows(
      'in',
      kids.filter((id) => !isGroup(id)),
    ),
    ...kids.filter(isGroup).flatMap((id) => {
      const inGroup = tree.kidsOf(id).filter((one) => one !== open && !isGroup(one));
      const none = mk(doc, 'p', 'tk-nm-note', say('none'));
      return [
        mk(doc, 'h4', 'tk-nm-head', titleIn(tree, id)),
        ...(inGroup.length > 0 ? rows(`in-${id}`, inGroup) : [none]),
      ];
    }),
  ];
}

export function bindNavigate(ctx, screen) {
  screen.navigate = { of: null, isOpen: false, more: new Set() };
  screen.fill.navigate = () => fillNavigate(ctx, screen);
}
