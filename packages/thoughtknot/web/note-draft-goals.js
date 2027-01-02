// "Draft goals" in a panel (#3930): a goal for each note that was checked, and a risk for each question that has no answer. The
// user sees them first and leaves out what is not wanted. What is added is not checked, and links to what it came from.

import { untitled } from './common-words.js';
import { keptBackIn } from './kept-back.js';
import { saveMany } from './note-many.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { isNote } from './note-screen-used.js';
import { objectOf } from './record-facts.js';
import { isAllAreas } from './research-scope.js';
import { wordsFor } from './words.js';

const MOST = 50;
const LONG = 140;
const say = wordsFor('draftGoals', {
  about: 'Goals from notes that you checked, and risks from questions without an answer. Press one to leave it out.',
  nothing: 'There is nothing to draft from here. Check a note, or write down a question, and it shows up.',
  goals: 'Goals',
  risks: 'Risks',
  risk: 'No answer yet: {question}',
  mitigation: 'Find the answer, and check it.',
  add: { one: 'Add {count}', other: 'Add {count}' },
  first: 'These are the first {count}. Add them, and the others come next.',
  added: {
    one: 'Added {count} draft. It is not checked yet.',
    other: 'Added {count} drafts. They are not checked yet.',
  },
});

const kindOf = (node) => objectOf(node.properties_json)._legacy_collection ?? node.kind;

/**
 * What could be drafted in the topic that is open, or everywhere with all of them open. What was drafted before is left out,
 * and so is what no assistant gets, because a draft repeats its words.
 */
export function draftsIn(local, { isPrivate = false } = {}) {
  const root = isAllAreas(local.rootNodeId) ? null : local.nodes.find((node) => node.id === local.rootNodeId);
  const isKept = isPrivate ? () => false : keptBackIn(local);
  const isHere = (node) => !node.deleted_at && !node._virtual && (!root || node.topic === root.topic) && !isKept(node);
  const here = local.nodes.filter(isHere);
  const isLive = new Set(local.nodes.filter((node) => !node.deleted_at).map(({ id }) => id));
  const done = new Set(
    local.edges
      .filter((edge) => !edge.deleted_at && edge.kind === 'derived_from' && isLive.has(edge.from_id))
      .map((edge) => `${kindOf(local.nodes.find(({ id }) => id === edge.from_id))}|${edge.to_id}`),
  );
  const isOfNote = (node) => isNote(node) && !['topics', 'container'].includes(kindOf(node));
  const goals = here
    .filter((node) => node.trust_status === 'official' && isOfNote(node) && !done.has(`goals|${node.id}`))
    .map((node) => ({ kind: 'goals', from: node, title: node.title || untitled(), more: {} }));
  const risks = here
    .filter((node) => kindOf(node) === 'questions' && !done.has(`risks|${node.id}`))
    .flatMap((node) => {
      const { answer, question, priority, status } = objectOf(node.content_json);
      if (String(answer ?? '').trim() || !['', 'open'].includes(String(status ?? '').toLowerCase())) return [];
      const title = say('risk', { question: String(question || node.title || untitled()).slice(0, LONG) });
      return {
        kind: 'risks',
        from: node,
        title,
        more: { severity: priority || 'medium', mitigation: say('mitigation') },
      };
    });
  return [...goals, ...risks];
}

/** Makes the drafts as one step. Each goes in the topic of what it came from, which says who can see it. */
function addAll(ctx, drafts) {
  const save = async () => {
    for (const { kind, from, title, more } of drafts) {
      const body = {
        ...{ role: 'element', kind, title, topic: from.topic, persistence: 'saved', trust_status: 'not checked' },
        content_json: { title, topic: from.topic, status: 'open', ...more },
        properties_json: { _mission_store: kind, _legacy_collection: kind },
      };
      await addFrom(ctx, body, from.id);
    }
  };
  return saveMany(ctx, save, say('added', { count: drafts.length }));
}

/** Makes a record with a link to what it came from. What is left out for an assistant goes by that link, so it never stays without. */
export async function addFrom(ctx, body, from) {
  const base = ctx.coreBase();
  const { node } = await ctx.api(`${base}/nodes`, { method: 'POST', body });
  try {
    const link = { from_id: node.id, to_id: from, kind: 'derived_from' };
    await ctx.api(`${base}/edges`, { method: 'POST', body: link });
  } catch (err) {
    await ctx.api(`${base}/nodes/${encodeURIComponent(node.id)}`, { method: 'DELETE' });
    throw err;
  }
}

function draw(ctx, drafts, left) {
  const { doc, screen } = ctx;
  const body = screen.body['draft-goals'];
  body.textContent = '';
  if (drafts.length === 0) return void body.append(mk(doc, 'p', 'tk-nm-note', say('nothing')));
  body.append(mk(doc, 'p', 'tk-nm-note', say('about')));
  const shown = drafts.slice(0, MOST);
  const chosen = shown.filter(({ from }) => !left.has(from.id));
  for (const kind of ['goals', 'risks']) {
    const rows = shown.filter((one) => one.kind === kind);
    if (rows.length === 0) continue;
    body.append(menuHeading(doc, say(kind)));
    for (const { from, title } of rows) {
      const key = `draft-${from.id}`;
      const run = () => {
        if (!left.delete(from.id)) left.add(from.id);
        draw(ctx, drafts, left);
        [...body.querySelectorAll('button')].find((one) => one.dataset.k === key)?.focus();
      };
      body.append(menuRow(doc, { key, label: title, checked: !left.has(from.id), run }));
    }
  }
  if (drafts.length > MOST) body.append(mk(doc, 'p', 'tk-nm-note', say('first', { count: MOST })));
  const label = say('add', { count: chosen.length });
  const run = () => screen.run(() => addAll(ctx, chosen));
  const add = barButton(doc, { key: 'draft-add', label, text: label, cls: 'is-main', run });
  add.disabled = chosen.length === 0;
  body.append(add);
}

export function openDraftGoals(ctx, button) {
  draw(ctx, draftsIn(ctx.local, { isPrivate: ctx.coreBase().endsWith('/private') }), new Set());
  ctx.screen.panels.open('draft-goals', button);
}
