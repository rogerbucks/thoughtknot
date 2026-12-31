// Which tags the shapes of Overlap are, and the groups they make (#3646).

import { extractNodeTags } from './tags-ui.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-overlap-tags', {
  name: 'Overlap',
  two: '{a} and {b}',
  three: '{a}, {b} and {c}',
  none: 'None of these tags',
  tags: 'Tags: {tags}',
});

export const MOST_TAGS = 3;

/** The tags of these items, the ones that most of them have first. */
export function tagsUsed(nodes) {
  const count = new Map();
  for (const tag of nodes.flatMap(extractNodeTags)) count.set(tag, (count.get(tag) ?? 0) + 1);
  return [...count].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)).map(([tag]) => tag);
}

/** What a note keeps, or null while it goes by the tags that its items have. */
export const readOverlap = (raw) =>
  Array.isArray(raw) ? [...new Set(raw.filter((tag) => typeof tag === 'string' && tag))].slice(0, MOST_TAGS) : null;

export const tagsOf = ({ overlap }, nodes) => overlap ?? tagsUsed(nodes).slice(0, 2);

const WAYS = [[], [[0]], [[0], [1], [0, 1]], [[0], [1], [2], [0, 1], [0, 2], [1, 2], [0, 1, 2]]];

function nameOf(tags) {
  const [a, b, c] = tags.map((tag) => `#${tag}`);
  return tags.length === 1 ? a : say(c ? 'three' : 'two', { a, b, c });
}

/** The groups: each tag alone, and then each way to have more of them. */
export function overlapBy(options, nodes) {
  const tags = tagsOf(options, nodes);
  const every = WAYS[tags.length].map((way, at) => {
    const its = way.map((i) => tags[i]);
    return { key: way.join('+'), name: nameOf(its), at, tags: its };
  });
  const byKey = new Map(every.map((group) => [group.key, group]));
  const keyOf = (node) => {
    const own = new Set(extractNodeTags(node));
    return tags.flatMap((tag, i) => (own.has(tag) ? [i] : [])).join('+');
  };
  return {
    layout: 'overlap',
    field: { id: 'overlap', name: say('name') },
    part: null,
    ...{ tags, every, none: say('none') },
    placesOf: (node) => [byKey.get(keyOf(node))].filter(Boolean),
  };
}

/** What the chip above the items says. */
export const overlapText = ({ tags }) => ({
  label: say('name'),
  text: tags.length > 0 ? say('tags', { tags: tags.map((tag) => `#${tag}`).join(', ') }) : say('name'),
});
