// Saving the links from a note to rows of a data table (#3542). A field is saved one change at a time: what is picked while
// one is on its way goes after it. What can't be sent while nothing answers waits here, and goes when it answers again.

import { linksOf, reload } from './data-table-model.js';
import { askLinks } from './data-table-pick.js';
import { sayDone, send, undoable } from './data-table-save.js';
import { isOffline } from './save-state.js';
import { linkWords } from './row-links.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteRowLinksSave', {
  notSaved: 'Not saved. {why}',
  waits: 'Not saved yet. It is saved when the app answers again.',
});

/** One field: by its id, or by its table and name while it is new. */
export const keyOf = ({ field, table, name }) => field ?? `${table}/${name.toLowerCase()}`;

/** What is known of the links of a note. It stays until it is read again. */
export function knownOf(ctx, id) {
  const all = (ctx.local.noteRowLinks ??= new Map());
  const base = ctx.coreBase();
  const key = `${base}/${id}`;
  const empty = { shown: null, fields: [], known: [], links: new Map(), box: null, isUnread: false };
  if (!all.has(key)) all.set(key, { id, base, key, ...empty, jobs: new Map() });
  return all.get(key);
}

export async function readKnown(ctx, known) {
  const turn = (known.turn = {});
  const { fields, known: others, links } = await askLinks(ctx, 'note', { note: known.id });
  if (known.turn === turn) Object.assign(known, { fields, known: others, links: linksOf(links), isUnread: false });
}

/** The fields to show, each with what its rows are called. What is not saved yet shows too. */
export function shownFields(known) {
  const left = new Map([...known.jobs].filter(([, job]) => job.rows));
  const fields = known.fields.map((field) => {
    const job = left.get(keyOf(field));
    left.delete(keyOf(field));
    return { field, words: job ? job.rows.join(', ') : linkWords(known.links, field.links.join('\n')) };
  });
  const fresh = [...left.values()].map(({ field, rows }) => ({ field, words: rows.join(', ') }));
  return [...fields, ...fresh].filter(({ words }) => words !== '');
}

const signOf = (known, field) => `rows/${known.key}/${keyOf(field)}`;
export const picking = (ctx, known, field) => ctx.saving?.typed(signOf(known, field));
export const pickedNothing = (ctx, known, field) =>
  known.jobs.has(keyOf(field)) || ctx.saving?.saved(signOf(known, field));

/**
 * Sends a change of one field: `requests`, or what gives them once it is their turn. `said` gives the words for the message.
 * Answers `saved`, `waits` or `refused`, or `later` when it goes after the one that is on its way.
 */
export async function saveField(ctx, known, job) {
  const key = keyOf(job.field);
  const before = known.jobs.get(key);
  if (before) {
    // Only the last choice counts, and it is told apart from what the first one of them saw.
    before.next = job;
    if (before.isWaiting) return resend(ctx, known, before);
    return 'later';
  }
  known.jobs.set(key, job);
  return deliver(ctx, known, job);
}

async function resend(ctx, known, job) {
  if (!job.isWaiting) return 'later';
  job.isWaiting = false;
  return deliver(ctx, known, job);
}

async function deliver(ctx, known, job) {
  const key = keyOf(job.field);
  const sign = signOf(known, job.field);
  job.id ??= ctx.newStep();
  job.sent ??= job.requests();
  ctx.saving?.typed(sign);
  let out;
  try {
    out = await ctx.asStep(() => send(ctx, known.base, job.sent, job.id));
  } catch (err) {
    const isWaiting = isOffline(err) && Boolean(ctx.saving);
    ctx.setStatus(isWaiting ? say('waits') : say('notSaved', { why: err.message }));
    if (isWaiting) {
      job.isWaiting = true;
      known.wait ??= ctx.saving.onBack(async () => {
        for (const one of [...known.jobs.values()]) await resend(ctx, known, one);
      });
      known.draw?.();
      return 'waits';
    }
    known.jobs.delete(key);
    ctx.saving?.saved(sign);
    job.refused?.();
    if (job.next) return saveField(ctx, known, Object.assign(job.next, { was: job.was }));
    known.draw?.();
    job.done?.();
    return 'refused';
  }
  const answer = out.answers.at(-1);
  await readKnown(ctx, known).catch(() => {});
  if (answer.field) job.field.field = answer.field;
  known.jobs.delete(key);
  ctx.saving?.saved(sign);
  const { next } = job;
  if (next) {
    next.field.field ??= job.field.field;
    next.after?.(job);
    return saveField(ctx, known, next);
  }
  // A row that was added for it can be on the screen as well.
  for (const model of ctx.local.dataTables?.values() ?? [])
    if (job.sent.length > 1 && model.id === job.field.table) reload(ctx, model);
  await ctx.loadStage();
  known.draw?.();
  job.done?.();
  sayDone(ctx, job.said(), undoable(out));
  return 'saved';
}
