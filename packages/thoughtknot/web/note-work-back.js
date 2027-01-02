// "Work back" in a panel (#3930): what to do first for the goals that are open, and the day that each has to start by. A press
// opens the record. Nothing is saved, apart from a step that the user adds.

import { untitled } from './common-words.js';
import { keptBackIn } from './kept-back.js';
import { addFrom } from './note-draft-goals.js';
import { inWords, noteOf } from './note-fields-data.js';
import { saveMany } from './note-many.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { objectOf } from './record-facts.js';
import { region } from './region.js';
import { openGoals, workBack } from './work-back.js';
import { wordsFor } from './words.js';

const MOST = 6;
const say = wordsFor('workBack', {
  none: 'There is no open goal or outcome to work back from. Add one first.',
  all: 'From all open goals. This is what comes first.',
  one: 'From {name}. This is what comes first.',
  clear: 'Nothing stands in the way.',
  date: 'Try another date',
  dateFor: 'Another date for {name}. It is not saved.',
  blocked: 'Held up',
  shared: 'Helps more than one goal',
  next: 'Do next',
  unclear: 'Not clear yet',
  clash: 'Too close together',
  start: 'Start by',
  startBy: 'Start by {day}',
  late: 'Should have started by {day}',
  blockedBy: 'Held up by {names}',
  markedBlocked: 'It is marked as held up',
  helps: { one: 'Helps {count} goal', other: 'Helps {count} goals' },
  noDate: 'It has no date',
  nothingFilled: 'Its status, owner or date is not filled in',
  ready: 'Ready to start',
  twoAtOnce: '{owner} has both at the same time',
  disagree: 'These two disagree',
  loop: 'Some of these wait for each other, so the days are a guess.',
  more: { one: '{count} more', other: '{count} more' },
  steps: 'Add as a step to do',
  unblock: 'Clear the way for {name}',
  clarify: 'Find out about {name}',
  set_deadline: 'Set a date for {name}',
  added: 'Added the step "{name}". It is not checked.',
  from: 'From one goal',
  back: 'Back to all goals',
});

const nameOf = (ctx, id) => noteOf(ctx, id)?.title || untitled();
const dayIn = (day) => inWords({ kind: 'date', settings: {} }, day);

/** Why something is in the list, in a few words. */
function whyOf(ctx, { node, helps }, part) {
  if (part === 'shared') return say('helps', { count: helps });
  if (part === 'unclear') return say(node.readiness.state === 'unknown' ? 'nothingFilled' : 'noDate');
  if (node.blockerIds.length > 0) {
    return say('blockedBy', { names: node.blockerIds.map((id) => nameOf(ctx, id)).join(', ') });
  }
  if (part === 'blocked') return say('markedBlocked');
  if (!node.latestStart) return say('ready');
  return say(node.overdue ? 'late' : 'startBy', { day: dayIn(node.latestStart) });
}

/** Steps that could be added and are not there yet. A step has the name of what it is for, so none for what no assistant gets. */
function stepsOf(ctx, plan) {
  const isPrivate = ctx.coreBase().endsWith('/private');
  const isKept = isPrivate ? () => false : keptBackIn(ctx.local);
  const had = new Set(
    ctx.local.nodes
      .filter((node) => !node.deleted_at)
      .map((node) => objectOf(node.content_json).proposal_id)
      .filter(Boolean),
  );
  return plan.proposals
    .filter((one) => !had.has(one.id) && !isKept(noteOf(ctx, one.target_id)))
    .map((one) => (isPrivate ? one : withoutKept(ctx, one, isKept)));
}

/** A step names its goals, and its day comes from them. So it says neither where a goal could be left out for an assistant. */
function withoutKept(ctx, step, isKept) {
  const { topic } = noteOf(ctx, step.target_id);
  const open = step.goal_ids.filter((id) => noteOf(ctx, id)?.topic === topic && !isKept(noteOf(ctx, id)));
  return open.length === step.goal_ids.length ? step : { ...step, goal_ids: open, due: '' };
}

function addStep(ctx, step, title) {
  const { topic } = noteOf(ctx, step.target_id);
  const record = { title, topic, owner: step.owner, due: step.due, goal_ids: step.goal_ids, status: 'open' };
  const from = { source: 'workback_proposal', proposal_id: step.id, target_id: step.target_id };
  const body = {
    ...{ role: 'element', kind: 'now', title, topic, persistence: 'saved', trust_status: 'not checked' },
    content_json: { ...record, ...from },
    properties_json: { _mission_store: 'now', _legacy_collection: 'now' },
  };
  const save = () => addFrom(ctx, body, step.target_id);
  return saveMany(ctx, save, say('added', { name: title }));
}

/** Another date for the goal, to see what it changes. */
function dateBox(ctx, goal, plan, set) {
  const { doc } = ctx;
  const label = mk(doc, 'label', 'tk-nm-note', `${say('date')} `);
  const input = mk(doc, 'input', 'tk-nm-input');
  input.type = 'date';
  input.dataset.k = 'work-date';
  input.value = plan.targets[0]?.due ?? '';
  input.setAttribute('aria-label', say('dateFor', { name: goal.title }));
  input.onchange = () => set(input.value);
  label.append(input);
  return label;
}

/** Draws it all. With `under` only what comes below that, so a date stays as it is being typed. */
function draw(ctx, state, under = null) {
  const { doc, local, screen } = ctx;
  const body = screen.body['work-back'];
  const goals = openGoals(local);
  const one = goals.find(({ id }) => id === state.goal) ?? null;
  const again = (next) => () => {
    draw(ctx, next);
    body.querySelector('button')?.focus();
  };
  if (under) while (body.lastChild && body.lastChild !== under) body.lastChild.remove();
  else body.textContent = '';
  const text = (words, cls = 'tk-nm-note') => body.append(mk(doc, 'p', cls, words));
  if (goals.length === 0) return text(say('none'));
  const ids = one ? [one.id] : goals.map(({ id }) => id);
  const plan = workBack(local, ids, { dates: state.dates, today: region().today() });
  if (!under) {
    text(one ? say('one', { name: one.title }) : say('all'));
    if (one) {
      const box = dateBox(ctx, one, plan, (day) => draw(ctx, { ...state, dates: { [one.id]: day } }, box));
      body.append(box);
    }
  }
  if (plan.cycles.length > 0) text(say('loop'));
  const list = (title, rows) => {
    if (rows.length === 0) return;
    body.append(menuHeading(doc, title), ...rows.slice(0, MOST).map((row) => menuRow(doc, row)));
    if (rows.length > MOST) text(say('more', { count: rows.length - MOST }));
  };
  const open = (id) => () => ctx.openNote(id);
  const isClear = Object.values(plan.first).every((found) => found.length === 0);
  if (isClear) text(say('clear'));
  for (const [part, found] of Object.entries(plan.first)) {
    list(
      say(part),
      found.map((item) => ({
        ...{ key: `work-${part}-${item.node.id}`, label: nameOf(ctx, item.node.id), hint: whyOf(ctx, item, part) },
        run: open(item.node.id),
      })),
    );
  }
  list(
    say('clash'),
    plan.conflicts.map(({ kind, nodeIds, owner }) => ({
      key: `work-clash-${nodeIds.join('-')}`,
      label: nodeIds.map((id) => nameOf(ctx, id)).join(' + '),
      hint: kind === 'owner_clash' ? say('twoAtOnce', { owner }) : say('disagree'),
      run: open(nodeIds[0]),
    })),
  );
  const dated = plan.nodes.filter((node) => node.latestStart && node.readiness.state !== 'met');
  list(
    say('start'),
    dated
      .sort((a, b) => a.latestStart.localeCompare(b.latestStart))
      .map(({ id, latestStart }) => ({
        ...{ key: `work-start-${id}`, label: nameOf(ctx, id), hint: dayIn(latestStart) },
        run: open(id),
      })),
  );
  list(
    say('steps'),
    stepsOf(ctx, plan).map((step) => {
      const label = say(step.proposal_kind, { name: nameOf(ctx, step.target_id) });
      const run = () => screen.run(() => addStep(ctx, step, label));
      return { key: `work-step-${step.id}`, label, run };
    }),
  );
  if (one) body.append(menuRow(doc, { key: 'work-all', label: say('back'), run: again({ goal: null, dates: {} }) }));
  else if (goals.length > 1) {
    const from = ({ id, title }) => ({ key: `work-from-${id}`, label: title, run: again({ goal: id, dates: {} }) });
    body.append(menuHeading(doc, say('from')), ...goals.map((goal) => menuRow(doc, from(goal))));
  }
}

/** Opens it for one goal, or for all that are open. */
export function openWorkBack(ctx, button, goal = null) {
  draw(ctx, { goal, dates: {} });
  ctx.screen.panels.open('work-back', button);
}
