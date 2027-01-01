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
  waits: 'Not saved yet. Keep this page open, and it is saved when the app answers again.',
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

const idOf = ({ ref, name }) => ref ?? name;
const isIn = (list, one) => list.some((other) => idOf(other) === idOf(one));
const without = (list, others) => list.filter((one) => !isIn(others, one));

/** What the user changed: which rows they put in and which they took out. What others changed meanwhile stays as it is. */
export const changeOf = (was, now) => ({ put: without(now, was), out: without(was, now) });
const apply = (list, { put, out }) => [...without(list, [...put, ...out]), ...put];
/** Two changes, one after the other, as one. */
const both = (a, b) => ({ put: [...without(a.put, [...b.put, ...b.out]), ...b.put], out: [...without(a.out, [...b.put, ...b.out]), ...b.out] }); // prettier-ignore

/** The rows of a field, `{ ref, name }` each, with what is not saved yet. A row that is still to be made has no `ref`. */
export function rowsOf(known, field) {
  const key = keyOf(field);
  const saved = known.fields.find((one) => keyOf(one) === key)?.links ?? [];
  const job = known.jobs.get(key);
  const waiting = [job, job?.next].filter((one) => one?.put);
  return waiting.reduce(apply, saved.map((ref) => ({ ref, name: linkWords(known.links, ref) }))); // prettier-ignore
}

/** The fields to show, each with what its rows are called. What is not saved yet shows too. */
export function shownFields(known) {
  const keys = new Set(known.fields.map(keyOf));
  const fresh = [...known.jobs].filter(([key, job]) => job.put && !keys.has(key)).map(([, { field }]) => field);
  return [...known.fields, ...fresh]
    .map((field) => ({
      field,
      words: rowsOf(known, field)
        .map(({ name }) => name)
        .join(', '),
    })) // prettier-ignore
    .filter(({ words }) => words !== '');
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
    before.next = before.next?.put ? Object.assign(job, both(before.next, job)) : job;
    known.draw?.();
    if (before.isWaiting) return resend(ctx, known, before);
    return 'later';
  }
  known.jobs.set(key, job);
  known.draw?.();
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
      job.done?.();
      return 'waits';
    }
    known.jobs.delete(key);
    ctx.saving?.saved(sign);
    job.refused?.();
    if (job.next) return saveField(ctx, known, job.next);
    known.draw?.();
    job.done?.();
    return 'refused';
  }
  const answer = out.answers.at(-1);
  const isRead = await readKnown(ctx, known).then(
    () => true,
    () => false,
  );
  if (answer.field) job.field.field = answer.field;
  known.jobs.delete(key);
  ctx.saving?.saved(sign);
  const { next } = job;
  if (next) {
    next.field.field ??= job.field.field;
    return saveField(ctx, known, next);
  }
  // A row that was added for it can be on the screen as well.
  for (const model of ctx.local.dataTables?.values() ?? [])
    if (job.sent.length > 1 && model.id === job.field.table) reload(ctx, model);
  await ctx.loadStage();
  known.draw?.();
  job.done?.();
  sayDone(ctx, job.said(isRead), undoable(out));
  return 'saved';
}
