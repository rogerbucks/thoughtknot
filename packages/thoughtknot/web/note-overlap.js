// Overlap (#3646): two or three tags as shapes that overlap, so an item with both stands where they do. They are groups
// of the note, one for each way to have some of the tags. A move sets those tags on the item, and its others stay.

import { counted, saveMany } from './note-many.js';
import { itemsIn, optionsOf, saveOptions, setOptions } from './note-options.js';
import { focusKey, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { MOST_TAGS, tagsOf, tagsUsed } from './note-overlap-tags.js';
import { extractNodeTags, normalizeClientTag } from './tags-ui.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-overlap', {
  which: 'Which tags overlap',
  up: 'Two or three. Take one off to choose another.',
  other: 'Another tag',
  add: 'Add {tags}',
  off: 'Take off {tags}',
  addOff: 'Add {tags}, take off {others}',
  keeps: 'It keeps its tags',
  done: '{what}: done on {how}.',
});
const MOST_LISTED = 40;

const named = (tags) => tags.map((tag) => `#${tag}`).join(', ');

/** What letting go in one of the shapes does, in words. `run` is null when nothing would change. */
export function dropInOverlap(ctx, { nodes, from }, { tags }, group) {
  const wanted = group.tags ?? [];
  const missing = (node) => wanted.filter((tag) => !extractNodeTags(node).includes(tag));
  const extra = (node) => extractNodeTags(node).filter((tag) => tags.includes(tag) && !wanted.includes(tag));
  const [add, off] = [missing, extra].map((find) => [...new Set(nodes.flatMap(find))]);
  if (add.length + off.length === 0) return { say: say('keeps'), run: null };
  const what =
    off.length === 0
      ? say('add', { tags: named(add) })
      : add.length === 0
        ? say('off', { tags: named(off) })
        : say('addOff', { tags: named(add), others: named(off) });
  const save = async () => {
    // From the first move on, the shapes stay the same, also when other tags are on more items after it.
    if (!optionsOf(ctx, from).overlap) await saveOptions(ctx, from, () => ({ overlap: tags }));
    for (const node of nodes) {
      const url = `${ctx.coreBase()}/nodes/${encodeURIComponent(node.id)}/tags`;
      if (missing(node).length > 0) await ctx.api(url, { method: 'POST', body: { tags: missing(node) } });
      for (const tag of extra(node)) await ctx.api(`${url}/${encodeURIComponent(tag)}`, { method: 'DELETE' });
    }
  };
  return { say: what, run: () => saveMany(ctx, save, say('done', { what, how: counted(nodes.length) })) };
}

/** Which tags the shapes are, in the panel of the layout. */
export function overlapRows(ctx, body, note) {
  const { doc } = ctx;
  const nodes = itemsIn(ctx, note.id);
  const now = tagsOf(optionsOf(ctx, note.id), nodes);
  const save = (tags, key) =>
    void setOptions(ctx, note.id, () => ({ overlap: tags })).then(() => key && focusKey(ctx, key));
  const isFull = now.length >= MOST_TAGS;
  body.append(menuHeading(doc, say('which')));
  for (const tag of [...new Set([...now, ...tagsUsed(nodes)])].slice(0, MOST_LISTED)) {
    const checked = now.includes(tag);
    const run = () => save(checked ? now.filter((one) => one !== tag) : [...now, tag]);
    body.append(menuRow(doc, { key: `overlap-${tag}`, label: `#${tag}`, checked, disabled: isFull && !checked, run }));
  }
  if (isFull) return void body.append(mk(doc, 'p', 'tk-nm-note', say('up')));
  const box = mk(doc, 'input', 'tk-nm-input');
  Object.assign(box, { type: 'text', placeholder: say('other'), autocomplete: 'off' });
  box.setAttribute('aria-label', say('other'));
  box.dataset.k = 'overlap-other';
  box.onkeydown = (ev) => {
    const tag = normalizeClientTag(box.value);
    if (ev.key !== 'Enter' || ev.isComposing || !tag) return;
    ev.preventDefault();
    if (!now.includes(tag)) save([...now, tag], 'overlap-other');
  };
  body.append(box);
}
