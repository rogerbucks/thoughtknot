// The reasons of a note (#3457): why it says what it says. They are kept in the note itself, so they have its history, its
// baseline and its privacy. This reads and changes them. Where they show is in note-reasons-view.js.

import { addressOf } from './note-link.js';
import { backAgain, draftKey, keepReason, openWaiting } from './note-reason-drafts.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { ITEM } from './note-screen-pick.js';
import { undoThis } from './note-screen-undo.js';
import { safeObj } from './note-screen-used.js';
import { allWords, hasParts, plainWords } from './note-words.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('reasons', {
  add: 'Add a reason',
  addTo: 'Add a reason to “{title}”',
  failed: 'That was not saved: {why}',
  forWords: 'About these words',
  forWordsHint: 'Leave this empty for all of it',
  fromHint: 'Paste a web address, or a link to a note',
  more: 'More',
  removed: 'The reason was taken out.',
  save: 'Save',
  saved: 'The reason was saved.',
  untitled: 'Untitled',
  why: 'Why it says this',
  from: 'Where it came from',
  quote: 'The exact words there',
  quoteHint: 'Copy them from the source, and the app looks them up',
  matters: 'Does it matter',
  affects: 'What else it affects',
  ruled_out: 'What was ruled out',
});

/** The parts of a reason in the order that they are read. The first ones show at once. */
export const PARTS = Object.freeze(['why', 'from', 'quote', 'matters', 'affects', 'ruled_out']);
export const FIRST = 3;
export const nameOfPart = (part) => say(part === 'words' ? 'forWords' : part);

const NOT_ON = new Set(['ink', 'comments', 'journal', 'altitude_band', 'grouping']);
const LONGEST = 4000;
const isText = (value) => typeof value === 'string' && value.trim() !== '';

/** The reasons of one note. What is not one is left out, because an assistant can write anything in a note. */
export function reasonsOf(node) {
  const { reasons } = safeObj(node?.content_json);
  return Object.entries(safeObj(reasons))
    .map(([id, one]) => {
      const given = safeObj(one);
      const said = Object.fromEntries(['words', 'tag', ...PARTS].filter((key) => isText(given[key])).map((key) => [key, given[key]])); // prettier-ignore
      return { id, noteId: node.id, ...said };
    })
    .filter((one) => PARTS.some((part) => one[part]));
}

/** Whether the user can add a reason here. An assistant sends its own with the note. */
export function canExplain(ctx, node) {
  if (!ctx.userApi() || !node || node._virtual || node.deleted_at || NOT_ON.has(node.kind) || !hasParts(node)) return false; // prettier-ignore
  return (node.privacy_tier === 'tier1_private') === (ctx.getZone() === 'private');
}

/** Changes one reason in the note as it is saved now, so nothing that was changed since is lost. */
async function change(ctx, noteId, id, reason) {
  if (ctx.local.editing) await ctx.stopEditing();
  const at = `${ctx.coreBase()}/nodes/${encodeURIComponent(noteId)}`;
  const { node } = await ctx.userApi()(at);
  const content = safeObj(node.content_json);
  const { [id]: _was, ...others } = safeObj(content.reasons);
  const reasons = reason ? { ...others, [id]: reason } : others;
  const body = { expected_rev: node.rev, patch: { content_json: { ...content, reasons } } };
  await ctx.asStep(() => ctx.userApi()(at, { method: 'PATCH', body }));
  await ctx.loadStage();
}

async function save(ctx, { noteId, id, reason }) {
  try {
    await change(ctx, noteId, id, reason);
  } catch (err) {
    ctx.setStatus(say('failed', { why: err.message }));
    return false;
  }
  const message = reason ? say('saved') : say('removed');
  showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message, onUndo: undoThis(ctx), durationMs: 10_000 });
  return true;
}

export async function removeReason(ctx, { noteId, id }) {
  const key = draftKey(ctx, noteId, id);
  const isGone = await save(ctx, { noteId, id, reason: null });
  if (isGone) ctx.local.reasonDrafts.delete(key);
  return isGone;
}

/** An address of a note of the user's own becomes a link by its name, which keeps its privacy. */
function withLinks(ctx, text) {
  const start = addressOf(ctx, 'x')?.split('?')[0];
  if (!start) return text;
  return text.replace(/(?<!\]\()https?:\/\/[^\s<>)]+/g, (url) => {
    const id = url.startsWith(`${start}?`) ? new URL(url).searchParams.get('note') : null;
    if (!id || !/^[A-Za-z0-9_.:-]+$/.test(id)) return url;
    const title = ctx.local.nodes.find((n) => n.id === id)?.title || say('untitled');
    return `[${title.replace(/[[\]\\\n]/g, ' ')}](tk:note/${id})`;
  });
}

function fieldOf(ctx, { key, name, hint = '', value = '', rows = 2 }) {
  const { doc } = ctx;
  const label = mk(doc, 'label', 'tk-why-field');
  const box = mk(doc, 'textarea', 'tk-nm-input');
  Object.assign(box, { value, rows, placeholder: hint, maxLength: LONGEST });
  box.setAttribute('dir', 'auto');
  box.dataset.k = `reason-${key}`;
  label.append(mk(doc, 'span', '', name), box);
  return { label, box };
}

/** The boxes of the panel, with what the user typed in them before, if that was not saved. */
function drawBoxes(ctx, body, { one, words, typed }) {
  const { doc } = ctx;
  const start = { ...one, words: one?.words ?? words };
  const boxes = new Map();
  const add = (key, { to = body, ...given }) => {
    const { label, box } = fieldOf(ctx, { key, value: typed[key] ?? start[key] ?? '', ...given });
    boxes.set(key, box);
    to.append(label);
  };
  add('why', { name: say('why'), rows: 3 });
  add('from', { name: say('from'), hint: say('fromHint') });
  add('quote', { name: say('quote'), hint: say('quoteHint') });
  add('words', { name: say('forWords'), hint: say('forWordsHint') });
  const more = mk(doc, 'details', 'tk-why-more');
  const top = mk(doc, 'summary', '', say('more'));
  top.dataset.k = 'reason-more';
  more.append(top);
  more.open = PARTS.slice(FIRST).some((part) => one?.[part] || typed[part]);
  for (const part of PARTS.slice(FIRST)) add(part, { name: say(part), rows: 1, to: more });
  body.append(more);
  const changed = () => [...boxes].filter(([key, box]) => box.value !== (start[key] ?? ''));
  return { boxes, changed: () => Object.fromEntries(changed().map(([key, box]) => [key, box.value])) };
}

/** Opens the panel to write a reason, or to change the one that is given. */
export function writeReason(ctx, node, { one = null, words = '' } = {}) {
  const { doc, screen } = ctx;
  const { reasonDrafts } = ctx.local;
  const body = screen.body.why;
  body.textContent = '';
  const key = draftKey(ctx, node.id, one?.id);
  const draft = reasonDrafts.get(key);
  // The same id until it is saved, so a second press after a lost answer adds no second reason.
  const newId = draft?.newId ?? `own-${ctx.newStep()}`;
  body.append(mk(doc, 'p', 'tk-nm-note', say('addTo', { title: node.title || say('untitled') })));
  if (draft) {
    const letGo = () => (reasonDrafts.delete(key), writeReason(ctx, node, { one, words }));
    body.append(backAgain(ctx, letGo));
  }
  const { boxes, changed } = drawBoxes(ctx, body, { one, words, typed: draft?.boxes ?? {} });
  const press = async () => {
    if (go.disabled) return;
    go.disabled = true;
    const said = [...boxes].map(([part, box]) => [part, box.value.trim()]).filter(([, text]) => text);
    const reason = Object.fromEntries(said.map(([part, text]) => [part, part === 'words' ? text : withLinks(ctx, text)])); // prettier-ignore
    if (one?.tag && !reason.quote) reason.tag = one.tag;
    const typed = () => JSON.stringify(reasonDrafts.get(key)?.boxes);
    const sent = typed();
    const isSaved = await save(ctx, { noteId: node.id, id: one?.id ?? newId, reason });
    // What was typed since then is not saved, so it stays where it is.
    if (!isSaved || typed() !== sent) return sync();
    reasonDrafts.delete(key);
    // By now another panel can be open, or this one for another reason.
    if (screen.panels.current() === 'why' && screen.whyKey === key) screen.panels.close();
  };
  const go = barButton(doc, { key: 'reason-save', label: say('save'), text: say('save'), run: () => void press(), cls: 'is-main' }); // prettier-ignore
  const sync = () => (go.disabled = !boxes.get('why').value.trim());
  const typing = () => {
    keepReason(ctx, key, { noteId: node.id, id: one?.id ?? null, newId, boxes: changed() });
    sync();
  };
  for (const box of boxes.values()) box.addEventListener('input', typing);
  sync();
  body.append(go);
  screen.whyKey = key;
  screen.panels.open('why', screen.moreButton());
  boxes.get('why').focus?.();
}

/** Opens a reason that is typed and not saved, for the sign. False when there is none. */
export const openWaitingReason = (ctx) =>
  openWaiting(ctx, (node, id) =>
    writeReason(ctx, node, { one: id && (reasonsOf(node).find((one) => one.id === id) ?? { id, noteId: node.id }) }),
  );

export function reasonRow(ctx, body, { node, key }) {
  if (!canExplain(ctx, node)) return;
  body.appendChild(menuRow(ctx.doc, { key, label: say('add'), run: () => writeReason(ctx, node) }));
}

const isBlock = ({ tagName }) => /^(?:P|LI|H\d|T[DH]|BLOCKQUOTE|PRE)$/i.test(tagName);

const isIn = (text, words) => String(text).replace(/\s+/g, ' ').includes(plainWords(words, LONGEST));

/** Whether a note still says these words, also where this view does not show them. */
export const stillSays = (node, words) => isIn(plainWords([allWords(node)].flat().join('\n'), Infinity), words);

/** The smallest part of an item that has these words, or null when it does not show them. */
export function partWith(el, words) {
  const isOwn = (one) => one.closest(ITEM) === el && !one.closest('.tk-embed, .tk-why');
  // While words are being typed, their lines are in a box and not in the note.
  const parts = [...el.querySelectorAll('.tk-w-line'), ...el.querySelectorAll('[data-words]')]
    .filter(isOwn)
    .flatMap((one) => [one, ...one.querySelectorAll('*')]);
  const isPart = (one) => isBlock(one) || one.dataset.words || one.classList.contains('tk-w-line');
  return parts.findLast((one) => isPart(one) && isOwn(one) && isIn(one.textContent, words)) ?? null;
}

/** The reasons of a note that are about words which a change touched. The ones about all of the note are left out. */
export function reasonsFor(node, parts) {
  const texts = parts.flatMap(({ was, now }) => [was, now]).filter(isText);
  return reasonsOf(node).filter(
    (one) => one.words && texts.some((text) => isIn(plainWords(text, Infinity), one.words)),
  );
}
