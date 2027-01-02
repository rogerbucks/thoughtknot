// A what-if (#3930): a table that works out what other numbers would change. It is made of the parts that any table has, so the
// user sets its rows, changes how it is worked out, and finds it again later. Nothing else changes with it.

import { isScreen } from './app-screens.js';
import { formulaOf } from './field-values.js';
import { storedFormula } from './formula-parse.js';
import { saveOptions } from './note-options.js';
import { undoThis } from './note-screen-undo.js';
import { ownFields } from './record-facts.js';
import { whereToAdd } from './stage2-slash-actions.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const SHOWN_MS = 10_000;
const say = wordsFor('whatIf', {
  title: 'What if',
  now: 'Now',
  then: 'What if it is',
  times: 'Times',
  difference: 'Difference',
  monthly: 'Something each month',
  once: 'Something once',
  made: 'Made "{title}". Fill in what it is now, and what it could be.',
});

/** A field of the user by this name that can be used as it is, or else a name that is free. */
function fieldFor(fields, name, fits) {
  for (let n = 1; ; n += 1) {
    const wanted = n === 1 ? name : `${name} ${n}`;
    const had = fields.find((one) => one.name.toLowerCase() === wanted.toLowerCase());
    if (!had || fits(had)) return { name: had?.name ?? wanted, had: had ?? null };
  }
}

/** Runs one of these at a time. A second press while it is being made would make a second one. */
export async function onceAtATime({ local }, key, job) {
  const running = (local.toolsRunning ??= new Set());
  if (running.has(key)) return undefined;
  running.add(key);
  try {
    return await job();
  } finally {
    running.delete(key);
  }
}

/** Gives a test for whether the user is still where they pressed. Who has gone on is not taken away from there. */
export function stillAt(ctx) {
  const [base, open] = [ctx.coreBase(), ctx.local.activeContainerId];
  return () => ctx.coreBase() === base && ctx.local.activeContainerId === open;
}

export const addWhatIf = (ctx) => onceAtATime(ctx, 'whatIf', () => makeWhatIf(ctx));

/** Makes the table in the open note, or beside the notes where that one can't hold it, and opens it. One step of Undo. */
async function makeWhatIf(ctx) {
  const isHere = stillAt(ctx);
  const base = ctx.coreBase();
  const { doc, hostEl, local } = ctx;
  const own = ownFields(local.fields);
  const isNumber = (field) => field.kind === 'number' && !formulaOf(field);
  const columns = ['now', 'then', 'times'].map((key) => ({
    name: fieldFor(own, say(key), isNumber).name,
    kind: 'number',
  }));
  const root = local.nodes.find((n) => n.id === local.rootNodeId);
  // One of the app's own screens holds nothing, so there it goes in the topic that is open.
  const home = whereToAdd(isScreen(local.activeContainerId) ? { ...local, activeContainerId: null } : local);
  const body = {
    ...{
      title: say('title'),
      columns,
      parent_id: home?.id ?? null,
      topic: root?.topic || 'workspace-main',
    },
    rows: [
      [say('monthly'), 0, 0, 12],
      [say('once'), 0, 0, 1],
    ],
    tags: local.focusFilter?.tags ?? [],
  };
  const { table, fields } = await ctx.api(`${base}/tables`, { method: 'POST', body });
  const [now, then, times] = fields.map((field) => `[${field.name}]`);
  const formula = storedFormula(`=(${then} - ${now}) * ${times}`, fields);
  const { name, had } = fieldFor(own, say('difference'), (field) => formulaOf(field) === formula);
  const sum =
    had ??
    (
      await ctx.api(`${base}/fields`, {
        method: 'POST',
        body: { name, kind: 'number', settings: { formula } },
      })
    ).field;
  await ctx.loadStage();
  const look = { columns: [...fields, sum].map(({ id }) => id), totals: { [sum.id]: 'sum' } };
  await saveOptions(ctx, table.id, () => look, { at: null });
  await ctx.loadStage();
  if (isHere()) ctx.openNote(table.id);
  const onUndo = undoThis(ctx);
  showUndoToast({ doc, hostEl, message: say('made', { title: table.title }), onUndo, durationMs: SHOWN_MS });
}
