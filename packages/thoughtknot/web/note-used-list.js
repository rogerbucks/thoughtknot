// Where an item is used and what is linked to it, as a list that opens from a button (#3359, #3851). The button beside the name
// of the open note has the number of linked notes, and so has the sign on each item in it.

import { findBy } from './list-index.js';
import { isShownInWords } from './note-embed-line.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { quoted } from './common-words.js';
import { region } from './region.js';
import { goToItem, inWords, isItem, partNote, pathOf, say, titleOf, usesOf, whereItIs } from './note-screen-used.js';

const MOST_NAMES = 5;
/** So many links each way are listed at first. */
const MOST_LINKS = 30;

/** A row of the list. Its name stands over where it is, because both can be long. */
function lineFor({ doc, screen }, { key, title, hint, here = false, run }) {
  const row = menuRow(doc, { key, label: title, run: () => (screen.panels.close({ refocus: false }), run()) });
  row.classList.add('tk-used-row');
  row.textContent = '';
  row.append(mk(doc, 'span', 'tk-bin-title', title), mk(doc, 'span', 'tk-bin-hint', hint));
  if (here) row.setAttribute('aria-current', 'true');
  return row;
}

/** Lists every place and link of an item. Each line goes there. */
export function openUsed(ctx, node, anchor) {
  const { doc, local, screen } = ctx;
  const body = screen.body.used;
  const { shownIn, inText, linksTo, linkedFrom, linked } = usesOf(local, node.id);
  body.textContent = '';
  body.append(mk(doc, 'p', 'tk-nm-note', quoted(node)));
  const section = (heading, lines) => {
    if (lines.length > 0) body.append(menuHeading(doc, heading), ...lines);
  };
  section(
    say('shownIn', { count: shownIn.length }),
    shownIn.map((holder) => {
      const here = holder.id === local.activeContainerId;
      const path = pathOf(local, holder);
      const hint = here ? say('youHere') : path === titleOf(holder) ? say('top') : path;
      return lineFor(ctx, {
        key: `used-in-${holder.id}`,
        title: titleOf(holder),
        hint,
        here,
        run: () => goToItem(ctx, node.id, holder),
      });
    }),
  );
  section(
    say('wordsOf', { count: inText.length }),
    inText.map((holder) => {
      const here = holder.id === local.activeContainerId;
      const hint = here ? say('youHere') : (whereItIs(local, holder.id) ?? '');
      const run = () => ctx.openNote(holder.id);
      return lineFor(ctx, { key: `used-text-${holder.id}`, title: titleOf(holder), hint, here, run });
    }),
  );
  const linkLines = (links, way) => {
    const isAll = links.length <= MOST_LINKS;
    const lines = (isAll ? links : links.slice(0, MOST_LINKS)).map((link, i) => lineOf(link, way, i));
    if (isAll) return lines;
    const run = () => {
      more.replaceWith(...links.slice(MOST_LINKS).map((link, i) => lineOf(link, way, MOST_LINKS + i)));
      body.querySelector(`[data-k="used-${way}-${MOST_LINKS}"]`)?.focus();
    };
    const more = menuRow(doc, { key: `used-more-${way}`, label: say('showMore'), run });
    return [...lines, more];
  };
  const lineOf = (link, way, i) =>
    lineFor(ctx, {
      key: `used-${way}-${i}`,
      title: titleOf(link.node),
      hint: [String(link.kind || 'related').replaceAll('_', ' '), whereItIs(local, link.node.id)]
        .filter(Boolean)
        .join(', '),
      run: () => goToItem(ctx, link.node.id),
    });
  section(say('linksTo'), linkLines(linksTo, 'to'));
  section(say('linkedFrom'), linkLines(linkedFrom, 'from'));
  if (linked === 0)
    body.append(mk(doc, 'p', 'tk-nm-note', partNote(local) ? say('noLinksFound') : say('nothingLinksYet')));
  const part = partNote(local);
  if (part) body.append(mk(doc, 'p', 'tk-nm-note', part));
  screen.panels.open('used', anchor);
}

/** The row in a menu that opens the list. */
export function usedRow(ctx, node, key) {
  const uses = usesOf(ctx.local, node.id);
  const run = () => openUsed(ctx, node, ctx.screen.moreButton());
  return menuRow(ctx.doc, { key, label: say('whereUsed'), hint: inWords(uses) || say('onlyHere'), run });
}

/** The other notes that an item has links with, in both directions, or is shown in the words of. Each is counted once. */
export const linkedTo = ({ linksTo, linkedFrom, inText }) => [
  ...new Map([...linksTo, ...linkedFrom].map((l) => [l.node.id, l.node]).concat(inText.map((n) => [n.id, n]))).values(),
];

/** What the sign says: the notes it is linked with, or else in how many notes it shows. With their names, for the tooltip. */
function signOf(uses) {
  const linked = linkedTo(uses);
  const notes = linked.length > 0 ? linked : uses.shownIn;
  const words = say(linked.length > 0 ? 'linkedNotes' : 'inNotes', { count: notes.length });
  const names = region().list(notes.slice(0, MOST_NAMES).map(titleOf));
  return { count: notes.length, words, title: say('named', { uses: words, names }) };
}

/** How many notes are linked with the open one, as a button beside its name. It opens the list of them. Null for none. */
export function linkedButton(ctx, node) {
  if (!isItem(node)) return null;
  const uses = usesOf(ctx.local, node.id);
  if (linkedTo(uses).length === 0) return null;
  const { count, title } = signOf(uses);
  const button = barButton(ctx.doc, {
    ...{
      key: 'linked',
      label: title,
      text: region().number(count),
      iconName: 'joined',
      cls: 'tk-linked-count',
      menu: true,
    },
    run: (b) => openUsed(ctx, node, b),
  });
  Object.assign(button.dataset, { panel: 'used', each: '1' });
  return button;
}

/** A small count on each item that is in another note too or has links. */
export function markUsed(ctx) {
  const { doc, local, ui } = ctx;
  for (const old of ui.treeHost.querySelectorAll?.('.tk-used') || []) old.remove?.();
  for (const el of ui.treeHost.querySelectorAll?.('[data-node-id]') || []) {
    const id = el.dataset.nodeId;
    const head = [...(el.children || [])].find((c) => /tk-(?:element|container)-head/.test(c.className || ''));
    const node = head && id !== local.activeContainerId ? findBy(local.nodes, 'id', id)[0] : null;
    if (!isItem(node) || isShownInWords(el)) continue;
    const uses = usesOf(local, id);
    if (uses.count === 0) continue;
    const sign = signOf(uses);
    const where = say('whereIsUsed', { title: titleOf(node), uses: inWords(uses) });
    const button = barButton(doc, {
      key: `used-${id}`,
      label: `${sign.title}. ${where}`,
      text: '',
      iconName: 'joined',
      cls: 'tk-used',
      menu: true,
      run: (b) => openUsed(ctx, node, b),
    });
    button.title = sign.title;
    button.append(mk(doc, 'span', 'tk-used-words', sign.words), mk(doc, 'span', 'tk-used-count', String(sign.count)));
    Object.assign(button.dataset, { panel: 'used', each: '1' });
    head.appendChild(button);
  }
}
