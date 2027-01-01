// A view can name a field that was removed since (#3851). It still opens, and a line says what is missing and what can be done.

import { optionsOf, saveOptions } from './note-options.js';
import { barButton, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteViewsGone', {
  filter: '“{name}” was removed, so this view shows more than before.',
  other: '“{name}” was removed, so this view does without it.',
  putBack: 'Put it back',
  goOn: 'Go on without it',
});

/** The fields that a view names, and whether its filter does. */
function namedIn({ filter, sort, group, lanes, dates, pivot, matrix }) {
  const filtered = filter.rules.map((rule) => rule.field);
  const others = [...sort.map((rule) => rule.field), group?.field, lanes, dates.start, dates.end];
  const sides = [pivot.down, pivot.across, pivot.of, matrix?.x, matrix?.y];
  return { filtered, all: [...new Set([...filtered, ...others, ...sides])].filter((id) => typeof id === 'string') };
}

const without = (id, { filter, sort, group, lanes, dates, pivot, matrix }) => {
  const clear = (from, keys) =>
    keys.some((key) => from?.[key] === id) && { ...from, ...Object.fromEntries(keys.filter((key) => from[key] === id).map((key) => [key, null])) }; // prettier-ignore
  const isOther = (rule) => rule.field !== id;
  const next = { dates: clear(dates, ['start', 'end']), pivot: clear(pivot, ['down', 'across', 'of']), matrix: clear(matrix, ['x', 'y']) }; // prettier-ignore
  return {
    ...Object.fromEntries(Object.entries(next).filter(([, value]) => value)),
    ...(filter.rules.every(isOther) ? {} : { filter: { ...filter, rules: filter.rules.filter(isOther) } }),
    ...(sort.every(isOther) ? {} : { sort: sort.filter(isOther) }),
    ...(group?.field === id ? { group: null } : {}),
    ...(lanes === id ? { lanes: null } : {}),
  };
};

/** Asks for the names of removed fields, once for each that is missing. */
async function readGone(ctx, missing) {
  const { local } = ctx;
  for (const id of missing) local.goneFields.set(id, null);
  const url = `${ctx.coreBase()}/fields`;
  const { fields = [] } =
    (await ctx
      .userApi()(`${url}?deleted=true`)
      .catch(() => null)) ?? {};
  const found = fields.filter((field) => missing.includes(field.id));
  for (const field of found) local.goneFields.set(field.id, field);
  if (found.length > 0) ctx.screen.drawSubline?.();
}

/** The line for the first field that is missing, or nothing. */
export function goneLine(ctx, note) {
  const { doc, local } = ctx;
  if (!ctx.userApi() || note._virtual) return [];
  const { filtered, all } = namedIn(optionsOf(ctx, note.id));
  const isThere = new Set(local.fields.map((field) => field.id));
  const missing = all.filter((id) => id.startsWith('field') && !isThere.has(id));
  const unknown = missing.filter((id) => !local.goneFields.has(id));
  if (unknown.length > 0) void readGone(ctx, unknown);
  const field = missing.map((id) => local.goneFields.get(id)).find(Boolean);
  if (!field) return [];
  const { id, name } = field;
  const putBack = () =>
    ctx.screen.run(async () => {
      await ctx.userApi()(`${ctx.coreBase()}/fields/${encodeURIComponent(id)}/put-back`, { method: 'POST', body: {} });
      local.goneFields.delete(id);
      await ctx.loadStage();
    });
  const goOn = () => ctx.screen.run(() => saveOptions(ctx, note.id, (now) => without(id, now), { isFound: true }));
  const button = (key, run) => barButton(doc, { key: `gone-${key}`, label: say(key), text: say(key), run });
  const text = say(filtered.includes(id) ? 'filter' : 'other', { name });
  return [mk(doc, 'span', '', text), button('putBack', putBack), button('goOn', goOn)];
}
