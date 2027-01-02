// Items that are linked to what is on a canvas and are not there themselves (#3609). A quiet line says how many, and each
// can be added or left out. None is ever added by itself.

import { optionsOf, setOptions } from './note-options.js';
import { addExisting, listExistingToAdd } from './note-screen-add.js';
import { fillLinePanel, nameOf, nodeOf, showLinePanel } from './note-screen-line-panel.js';
import { barButton, menuHeading, mk } from './note-screen-menus.js';
import { allLinks, isItem, whereItIs } from './note-screen-used.js';
import { buildMaps } from './stage2-scope.js';
import { buildScopedMaps } from './stage2-slash-actions.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-lines-away', {
  away: { one: '{count} linked item is not here', other: '{count} linked items are not here' },
  awayTitle: 'Linked, and not on this canvas',
  add: 'Add {name}',
  addShort: 'Add',
  open: 'Open {name}',
  leave: 'Leave {name} out',
  leaveShort: 'Leave out',
  because: 'linked to {name}',
  because2: { one: 'linked to {name} and {count} other', other: 'linked to {name} and {count} others' },
  none: 'There are no other linked items to add.',
});

/** What is in each note, also what an area only lists and has no place that is stored. */
function placesIn(local) {
  const { nodesById, placementsByParent } = buildMaps(local);
  const all = buildScopedMaps(local, nodesById, placementsByParent).placementsByParent;
  return (id) => (all.get(id) ?? []).filter((place) => !place.deleted_at).map((place) => place.child_id);
}

/** Everything in a note, also what is inside its groups and notes, because that shows on the canvas too. */
function insideOf(idsIn, id) {
  const inside = new Set([id]);
  // What is added while it runs is looked at as well.
  for (const one of inside) for (const item of idsIn(one)) inside.add(item);
  return inside;
}

/**
 * Items that are linked to one on this canvas, and are not on it, with the names of those they are linked to. What this
 * window does not have is not counted, so an assistant learns nothing from it.
 */
export function awayFrom(ctx, id) {
  const { local } = ctx;
  const { unwanted, isOff } = optionsOf(ctx, id).links;
  if (isOff) return [];
  const idsIn = placesIn(local);
  const here = new Set(idsIn(id));
  const leave = new Set([...unwanted, ...insideOf(idsIn, id)]);
  // The same as in the list to add from, so never one that this note is in, however deep.
  const canAdd = new Set(listExistingToAdd(local, id).map((one) => one.id));
  const found = new Map();
  for (const link of allLinks(local)) {
    for (const [mine, other] of [
      [link.from_id, link.to_id],
      [link.to_id, link.from_id],
    ]) {
      if (!here.has(mine) || leave.has(other)) continue;
      const node = nodeOf(ctx, other);
      if (!isItem(node) || !canAdd.has(other)) continue;
      found.set(other, { node, by: new Set([...(found.get(other)?.by ?? []), mine]) });
    }
  }
  return [...found.values()].map(({ node, by }) => ({ node, by: [...by].map((one) => nameOf(nodeOf(ctx, one))) }));
}

/** A quiet line under the toolbar that says how many those are. */
export function linesAway(ctx, { eff, activeNode }) {
  if (eff.layout_mode !== 'spatial' || activeNode._virtual || !ctx.userApi()) return [];
  const count = awayFrom(ctx, activeNode.id).length;
  if (count === 0) return [];
  const run = (b) => showLinePanel(ctx, { fillWith: fillAway }, b);
  const text = say('away', { count });
  const button = barButton(ctx.doc, { key: 'lines-away', label: text, text, iconName: 'joined', menu: true, run });
  button.dataset.panel = 'line';
  return [button];
}

function fillAway(ctx, body) {
  const { doc, local } = ctx;
  const id = local.activeContainerId;
  const all = awayFrom(ctx, id);
  body.append(menuHeading(doc, say('awayTitle')));
  if (all.length === 0) body.append(mk(doc, 'p', 'tk-nm-note', say('none')));
  for (const { node, by } of all) {
    const name = nameOf(node);
    const why =
      by.length === 1 ? say('because', { name: by[0] }) : say('because2', { name: by[0], count: by.length - 1 });
    const row = mk(doc, 'div', 'tk-line-away');
    const words = mk(doc, 'button', 'tk-line-away-words');
    Object.assign(words, { type: 'button', title: say('open', { name }) });
    words.dataset.k = `line-open-${node.id}`;
    words.onclick = () => {
      ctx.screen.panels.close({ refocus: false });
      ctx.openNote(node.id);
    };
    words.append(
      mk(doc, 'span', 'tk-nm-label', name),
      mk(doc, 'span', 'tk-nm-hint', [why, whereItIs(local, node.id)].filter(Boolean).join(', ')),
    );
    const add = () => void ctx.screen.run(() => addExisting(ctx, node), { stays: true }).then(() => fillLinePanel(ctx));
    const leave = () =>
      void setOptions(ctx, id, ({ links }) => ({ links: { ...links, unwanted: [...links.unwanted, node.id] } })).then(
        () => fillLinePanel(ctx),
      );
    row.append(
      words,
      barButton(doc, { key: `line-add-${node.id}`, label: say('add', { name }), text: say('addShort'), run: add }),
      barButton(doc, { key: `line-leave-${node.id}`, label: say('leave', { name }), text: say('leaveShort'), run: leave }), // prettier-ignore
    );
    body.append(row);
  }
}
