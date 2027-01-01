// What private notes say of a research note (#3573), in its Evidence panel. It is asked for in Private and saved there, and
// it shows only in the user's own browser while Private is open. From a private note the user says what it speaks about.

import { draftsAt, forgetDrafts } from './research-drafts.js';
import { chooseItem } from './note-links.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { isItem } from './note-screen-used.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('researchPrivate', {
  isPrivate: 'Private',
  inResearch: 'In Research',
  locked: 'Private notes are locked and not counted.',
  notCounted: 'Private notes are not counted here.',
  counted: 'What is marked Private shows only to you, while Private is open.',
  gone: 'The note this was about is gone.',
  addFor: 'Use this as evidence for a research note',
  addAgainst: 'Use this as evidence against a research note',
  keep: 'The reason is private',
  keepHint: 'It is kept in Private, and the research note does not change',
  result: 'For a private reason you said: {state}, {day}',
  likelihood: 'For a private reason you find it: {state}',
  earlier: 'That was about an earlier statement: {statement}',
  takeBack: 'Take it back',
  takeBackFor: 'Take back what you said for a private reason: {state}',
  takenBack: 'Taken back.',
  saved: 'Saved in Private.',
});

const PRIVATE = '/api/core/private';
export const ABOUT = `${PRIVATE}/research/about`;
const hostOf = (ctx) => ctx.screen.host?.privateNotes;
const isIn = (ctx, zone) => ctx.coreBase() === `/api/core/${zone}`;

/** Whether the screen of a research note can show what private notes say. */
export const showsPrivate = (ctx) => isIn(ctx, 'research') && hostOf(ctx)?.isOpen() === true;

/** Saves in Private from the screen of a research note. Undo steps back through Research only, so none is offered. */
export function privateDoor(ctx, { again }) {
  const { screen } = ctx;
  const send = (at, body) => ctx.userApi()(at, { method: 'POST', body });
  return {
    drafts: draftsAt(ctx, `${PRIVATE}/about/`),
    post: (at, body) => send(`${ABOUT}/${at}`, body),
    keep: (body) => send(`${PRIVATE}/research/links/keep`, body),
    remove: (id) => ctx.userApi()(`${PRIVATE}/edges/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    save: (run) =>
      screen.run(
        async () => {
          try {
            await run();
            ctx.setStatus(say('saved'));
          } finally {
            // Also after a refusal, so that the next try is made with what is there now.
            await again();
          }
        },
        { stays: true },
      ),
  };
}

/** Takes all of it off the screen of a research note, at once when Private locks. */
export function privateClosed(ctx) {
  const { local, screen } = ctx;
  forgetDrafts(ctx, 'private');
  if (!local.research?.isPrivate) return;
  local.research = null;
  if (screen.body.research) screen.body.research.textContent = '';
  screen.panels.close({ refocus: false });
  screen.drawSubline?.();
}

/** Where the other note of a link or a challenge is, when that is the other vault: its words, and the way there. */
export function homeOf(ctx, { isPrivate, about, note, from }) {
  const go = (id, zone) => () => void hostOf(ctx)?.openIn(id, zone, { isEvidence: true });
  if (isPrivate) return { words: say('isPrivate'), go: go(note?.id ?? from, 'private') };
  if (!about) return null;
  return about.isGone ? { words: say('gone'), go: null } : { words: say('inResearch'), go: go(about.id, 'research') };
}

/** All that a private note has a part in. */
const privateIn = ({ links, challenges, recheck }) =>
  [...links, ...challenges, ...recheck].filter((one) => one.isPrivate);

/** Whether private notes are counted in what the panel says. */
export function drawCounted({ ctx, body, found }) {
  if (!isIn(ctx, 'research') || !found.isOn) return;
  const host = hostOf(ctx);
  if (host && !host.isThere()) return;
  const isShown = ctx.local.research?.isPrivate && found.privateStep !== undefined;
  const key = isShown ? 'counted' : host ? 'locked' : 'notCounted';
  if (!isShown || privateIn(found).length > 0 || found.privateStep)
    body.append(mk(ctx.doc, 'p', 'tk-nm-note', say(key)));
}

/** What the user made of the note for a private reason. `nameOf` gives the words for a state. */
export function drawPrivateStep(it, nameOf) {
  const { ctx, body, found } = it;
  const { doc } = ctx;
  for (const part of ['result', 'likelihood']) {
    const one = found.privateStep?.[part];
    if (!one) continue;
    const state = nameOf(one.is);
    const box = mk(doc, 'div', 'tk-research-part');
    const lines = [
      say(part, { state, day: region().dayOfInstant(one.at) }),
      one.why,
      one.isOfNow ? null : say('earlier', one),
    ];
    for (const words of lines.filter(Boolean)) {
      const line = mk(doc, 'p', words === one.why ? '' : 'tk-nm-note', words);
      line.dir = 'auto';
      box.append(line);
    }
    const run = () => it.private.save(() => it.private.change({ [part]: null }));
    const label = say('takeBackFor', { state });
    box.append(barButton(doc, { key: `research-private-${part}`, label, text: say('takeBack'), run }));
    body.append(box);
  }
}

/** Asks whether the reason is private, when a private note speaks of this one. It starts as yes, which gives nothing away. */
export const canBePrivate = ({ found }) =>
  Boolean(found.privateStep?.result || found.privateStep?.likelihood) || privateIn(found).length > 0;
export function privateRow(doc, given, changed) {
  const row = menuRow(doc, {
    key: 'research-private',
    label: say('keep'),
    hint: say('keepHint'),
    checked: given.isPrivate,
    run: () => {
      given.isPrivate = !given.isPrivate;
      const next = privateRow(doc, given, changed);
      row.replaceWith(next);
      next.focus?.();
      changed();
    },
  });
  row.setAttribute('role', 'checkbox');
  return row;
}

/** The notes of Research, a thousand at a time. */
async function readNotes(api) {
  const all = [];
  for (let after = ''; ; after = `&after=${encodeURIComponent(all.at(-1).id)}`) {
    const { nodes } = await api(`/api/core/research/nodes?limit=1000${after}`);
    all.push(...nodes);
    if (nodes.length < 1000) return all;
  }
}

/** On a private note: what in Research it speaks for or against. `ask` asks for the reason. */
export function aboutRows(it, ask) {
  const { ctx, body, found } = it;
  if (!isIn(ctx, 'private') || !hostOf(ctx) || !found.isOn || !found.canChange) return;
  const choose = (kind, key) => async () => {
    const all = await readNotes(ctx.userApi());
    const taken = new Set(found.links.filter((one) => one.about && one.kind === kind).map((one) => one.about.id));
    const can = all.filter((one) => isItem(one) && !taken.has(one.id));
    const run = (other) => ask(kind, other);
    chooseItem(ctx, body, { title: say(key), key: 'research-about', can, run });
  };
  for (const [kind, key] of [
    ['supports', 'addFor'],
    ['contradicts', 'addAgainst'],
  ]) {
    const run = () => void ctx.screen.run(choose(kind, key), { stays: true });
    body.append(menuRow(ctx.doc, { key: `research-about-${kind}`, label: say(key), run }));
  }
}
