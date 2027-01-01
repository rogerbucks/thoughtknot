// Evidence for and against a note, and what it rests on (#3573), on the note screen: a short count under the title, and a
// panel with each one and its reason. Only the user, where they signed in, makes these links or stands behind one.

import { untitled } from './common-words.js';
import { chooseItem } from './note-links.js';
import { saveMany } from './note-many.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { goToItem, isItem } from './note-screen-used.js';
import { ABOUT, aboutRows, drawCounted, homeOf, privateDoor, showsPrivate } from './note-research-private.js';
import { drawAnswered, drawMarks, markWords } from './note-research-marks.js';
import { drawStep, stepWords, changedSince } from './note-research-step.js';
import { region } from './region.js';
import { bringDraftsBack, draftsAt } from './research-drafts.js';
import { wordsFor } from './words.js';

const say = wordsFor('research', {
  evidence: 'Evidence',
  for: '{count} for',
  against: '{count} against',
  rests: 'rests on {count}',
  toCheck: '{count} to check',
  suggested: 'Suggestion to look at',
  off: 'Research steps are off in this workspace.',
  againstThis: 'Against this',
  forThis: 'For this',
  restsOn: 'This rests on',
  isFor: 'This is evidence for',
  isAgainst: 'This is evidence against',
  holdsUp: 'Rests on this',
  none: 'Nothing is joined to this note yet.',
  addFor: 'Add evidence for this',
  addAgainst: 'Add evidence against this',
  addRests: 'Add what this rests on',
  why: 'Why?',
  whyFor: 'How does {name} support this?',
  whyAgainst: 'How does {name} contradict this?',
  whyRests: 'Why does this rest on {name}?',
  save: 'Save',
  back: 'Back',
  keep: 'I agree',
  keepFor: 'I agree with the link to {name}',
  edit: 'Edit the reason',
  editFor: 'Edit the reason of the link to {name}',
  remove: 'Take away',
  removeFor: 'Take away the link to {name}',
  waiting: 'Suggested. It does not count until you agree.',
  noWhy: 'No reason was given.',
  inBrowser: 'To add or change evidence, open this note in your own browser.',
  saved: 'The link to {name} was saved.',
  removed: 'The link to {name} was taken away.',
});

/** How each kind shows from each end, in the order of the panel. What disagrees comes first. */
const GROUPS = [
  { kind: 'contradicts', isFrom: false, title: 'againstThis', ask: 'whyAgainst', add: 'addAgainst' },
  { kind: 'supports', isFrom: false, title: 'forThis', ask: 'whyFor', add: 'addFor' },
  { kind: 'rests_on', isFrom: true, title: 'restsOn', ask: 'whyRests', add: 'addRests' },
  { kind: 'contradicts', isFrom: true, title: 'isAgainst' },
  { kind: 'supports', isFrom: true, title: 'isFor' },
  { kind: 'rests_on', isFrom: false, title: 'holdsUp' },
];
const LONGEST = 4000;
const nameOf = (note) => note.title || untitled();
const isOf = (group) => (one) => one.kind === group.kind && one.isFrom === group.isFrom;

const hasMarks = (found) => Boolean(found?.challenges?.length || found?.recheck?.length);
/** With the steps off, a warning still shows. */
const isShown = (found) => Boolean(found?.isOn) || hasMarks(found);

/** What is known of the note on the screen, or null while that is not read, or while there is nothing to show. */
function known({ local }, note) {
  const { of, found } = local.research ?? {};
  return of === note.id && isShown(found) ? found : null;
}

/** Reads it once for each time that the notes are read, and then draws the line under the title again. */
function ask(ctx, note) {
  const { local } = ctx;
  if (!ctx.userApi() || note._virtual) return undefined;
  const isPrivate = showsPrivate(ctx);
  const isSame = local.research?.isPrivate === isPrivate && local.research.nodes === local.nodes;
  if (local.research?.of === note.id && isSame) return local.research.read;
  const had = local.research?.of === note.id ? local.research.found : null;
  const mine = { of: note.id, nodes: local.nodes, found: had, isPrivate };
  local.research = mine;
  const read = async () => {
    // Taken now: the user can sign out while the kept words are read.
    const door = ctx.userApi();
    const get = (at) => door(`${at}?note=${encodeURIComponent(note.id)}`);
    const plain = () => get(`${ctx.coreBase()}/research`).catch(() => null);
    // What was typed in a form before the app closed. A private reason is kept with the key of Private.
    await bringDraftsBack(ctx, ctx.getZone());
    if (isPrivate) await bringDraftsBack(ctx, 'private');
    // The private vault can have locked since the page last heard of it.
    const found = await (isPrivate ? get(ABOUT).catch(plain) : plain());
    if (local.research !== mine) return;
    mine.found = found;
    if (!isShown(found) && !had) return;
    ctx.screen.drawSubline?.();
    if (local.wantResearch !== note.id) return;
    local.wantResearch = null;
    openResearch(ctx, note, ctx.screen.moreButton());
  };
  mine.read = read();
  return mine.read;
}

const count = (key, n) => say(key, { count: region().number(n) });

/** The count under the title. It opens the panel. */
export function researchLine(ctx, note) {
  void ask(ctx, note);
  const found = known(ctx, note);
  if (!found || (found.links.length === 0 && !found.step && !found.suggested && !hasMarks(found))) return [];
  const mine = found.links.filter((one) => one.isMine);
  const of = (at) => mine.filter(isOf(GROUPS[at])).length;
  const [against, agree, rests] = [of(0), of(1), of(2)];
  const waiting = found.links.length - mine.length;
  const parts = [
    ...markWords(found),
    ...stepWords(found),
    ...(found.suggested ? [say('suggested')] : []),
    ...(agree + against > 0 ? [count('for', agree), count('against', against)] : []),
    ...(rests > 0 ? [count('rests', rests)] : []),
    ...(waiting > 0 ? [count('toCheck', waiting)] : []),
  ];
  const text = parts.join(' · ') || say('evidence');
  const run = (b) => openResearch(ctx, note, b);
  const label = `${say('evidence')}: ${text}`;
  const button = barButton(ctx.doc, { key: 'research', label, text, menu: true, run, cls: 'tk-research-line' });
  button.dataset.panel = 'research';
  return [button];
}

/** The row in More, which is the way in for a note without any evidence. */
export function researchRow(ctx, body, note) {
  if (!known(ctx, note)) return;
  const run = () => openResearch(ctx, note, ctx.screen.moreButton());
  body.appendChild(menuRow(ctx.doc, { key: 'note-research', label: say('evidence'), run }));
}

/** Saves one change, as one step that Undo takes back. */
function save(ctx, send, message) {
  return ctx.screen.run(() => saveMany(ctx, send, message));
}
const post = (ctx, at, body) => ctx.userApi()(`${ctx.coreBase()}/research/links${at}`, { method: 'POST', body });

/** Saves a change of the step. The panel stays, and shows what it is now. */
function saveStep(ctx, note, send, message) {
  const { screen, local } = ctx;
  const again = async () => {
    try {
      await saveMany(ctx, send, message);
    } finally {
      // After a refusal too: it shows what is there now, and what was typed is kept for the next try.
      await ask(ctx, note);
      if (local.research?.of === note.id) draw(ctx, note);
    }
    if (local.research?.of !== note.id) return;
    screen.body.research.querySelector?.('button')?.focus?.();
  };
  return screen.run(again, { stays: true });
}

/** Starts a new draft of a thesis, and goes to it. */
function revise(ctx, note, message) {
  const send = async () => {
    const body = { id: note.id };
    const { saved } = await ctx.userApi()(`${ctx.coreBase()}/research/revise`, { method: 'POST', body });
    made = saved.id;
  };
  let made = null;
  return ctx.screen.run(async () => {
    await saveMany(ctx, send, message);
    goToItem(ctx, made);
  });
}

/** The newest entry of each private challenge on the screen, because a result with a reason answers them. */
const privatelyOpen = ({ challenges }) => challenges.filter((one) => one.isPrivate).map((one) => one.rev);

/** What the parts of the panel need: what is known, and how to save and draw again. */
function partOf(ctx, note, found) {
  const send = (at, body) => ctx.userApi()(`${ctx.coreBase()}/research/${at}`, { method: 'POST', body });
  const again = async () => {
    // What is known is asked for again, and shows until the answer is there.
    if (ctx.local.research?.of === note.id) ctx.local.research.nodes = null;
    await ask(ctx, note);
    if (ctx.local.research?.of !== note.id) return;
    draw(ctx, note);
    ctx.screen.body.research.querySelector?.('button')?.focus?.();
  };
  const door = privateDoor(ctx, { again });
  return {
    ...{ ctx, note, found, body: ctx.screen.body.research, drafts: draftsAt(ctx, `${ctx.coreBase()}/`) },
    private: {
      ...door,
      change: (change) => door.post('step', { note: note.id, rev: found.rev, seen: privatelyOpen(found), change }),
    },
    save: (send, message) => saveStep(ctx, note, send, message),
    post: send,
    change: (change) => send('step', { id: note.id, rev: found.rev, change }),
    suggested: (given) => send('suggested', { id: note.id, rev: found.rev, ...given }),
    revise: (message) => revise(ctx, note, message),
    redraw: () => draw(ctx, note),
    drawLink: (one) =>
      drawOne(
        ctx,
        note,
        GROUPS.find((group) => isOf(group)(one)),
        one,
      ),
  };
}

/** Asks for the reason. What was typed stays until it is saved, also when the panel is closed. */
function askWhy(ctx, note, { group, other, link = null, about = null }) {
  const { doc, screen } = ctx;
  const body = screen.body.research;
  const it = partOf(ctx, note, known(ctx, note));
  const isPrivate = Boolean(link?.isPrivate);
  const drafts = isPrivate ? it.private.drafts : it.drafts;
  const key = [note.id, group.kind, group.isFrom, other.id].join(' ');
  body.textContent = '';
  const label = mk(doc, 'label', 'tk-why-field');
  const box = mk(doc, 'textarea', 'tk-nm-input');
  const saved = link?.why ?? '';
  const kept = drafts.get(key);
  // One kept by an earlier build is only its words.
  const draft = typeof kept === 'string' ? { text: kept } : kept;
  Object.assign(box, { value: draft?.text ?? saved, rows: 4, maxLength: LONGEST });
  box.setAttribute('dir', 'auto');
  box.dataset.k = 'research-why';
  label.append(mk(doc, 'span', '', group.ask ? say(group.ask, { name: nameOf(other) }) : say('why')), box);
  const press = () => {
    const why = box.value.trim();
    const [from, to] = group.isFrom ? [note.id, other.id] : [other.id, note.id];
    const send = async () => {
      if (isPrivate) await it.private.keep({ id: link.id, rev: link.rev, why });
      else if (about) await it.private.post('links', { kind: group.kind, from: note.id, about, why });
      else if (link) await post(ctx, '/keep', { id: link.id, rev: link.rev, why });
      else await post(ctx, '', { kind: group.kind, from, to, why });
      drafts.delete(key);
    };
    return isPrivate ? it.private.save(send) : save(ctx, send, say('saved', { name: nameOf(other) }));
  };
  const go = barButton(doc, {
    key: 'research-save',
    label: say('save'),
    text: say('save'),
    cls: 'is-main',
    run: press,
  });
  const back = barButton(doc, {
    key: 'research-back',
    label: say('back'),
    text: say('back'),
    run: () => draw(ctx, note),
  });
  const sync = () => (go.disabled = !box.value.trim());
  box.addEventListener('input', () => {
    drafts.set(key, { text: box.value, from: draft?.from ?? saved });
    sync();
  });
  sync();
  const row = mk(doc, 'div', 'tk-research-do');
  row.append(go, back);
  body.append(...changedSince(doc, draft, saved), label, row);
  box.focus?.();
}

function choose(ctx, note, group) {
  const taken = new Set(
    known(ctx, note)
      .links.filter(isOf(group))
      .map((one) => one.note.id),
  );
  const can = ctx.local.nodes.filter((one) => isItem(one) && one.id !== note.id && !taken.has(one.id));
  const run = (other) => askWhy(ctx, note, { group, other });
  chooseItem(ctx, ctx.screen.body.research, { title: say(group.add), key: 'research-to', can, run });
}

function drawOne(ctx, note, group, one) {
  const { doc } = ctx;
  const name = nameOf(one.note);
  const box = mk(doc, 'div', `tk-why-one tk-research-one${one.isMine ? '' : ' is-waiting'}`);
  const open = mk(doc, 'button', 'tk-why-for', name);
  Object.assign(open, { type: 'button', dir: 'auto' });
  open.dataset.k = `research-open-${one.id}`;
  const home = homeOf(ctx, one);
  open.disabled = home?.go === null;
  open.onclick = () => {
    ctx.screen.panels.close({ refocus: false });
    if (home) home.go();
    else goToItem(ctx, one.note.id);
  };
  const why = mk(doc, 'p', '', one.why || say('noWhy'));
  why.dir = 'auto';
  box.append(open, ...(home ? [mk(doc, 'p', 'tk-nm-note tk-research-home', home.words)] : []), why);
  if (!one.isMine) box.append(mk(doc, 'p', 'tk-nm-note', say('waiting')));
  if (!known(ctx, note).canChange) return box;
  const row = mk(doc, 'div', 'tk-research-do');
  const button = (key, run) => {
    const given = { key: `research-${key}-${one.id}`, label: say(`${key}For`, { name }), text: say(key), run };
    row.append(barButton(doc, given));
  };
  const edit = () => askWhy(ctx, note, { group, other: one.note, link: one });
  // Without a reason there is nothing to agree with yet, so it asks for one.
  const agreed = { id: one.id, rev: one.rev };
  const door = one.isPrivate ? partOf(ctx, note, known(ctx, note)).private : null;
  const keep = () => save(ctx, () => post(ctx, '/keep', agreed), say('saved', { name }));
  const agree = door ? () => door.save(() => door.keep(agreed)) : keep;
  if (!one.isMine) button('keep', one.why ? agree : edit);
  button('edit', edit);
  const at = `${ctx.coreBase()}/edges/${encodeURIComponent(one.id)}`;
  const remove = () => save(ctx, () => ctx.userApi()(at, { method: 'DELETE' }), say('removed', { name }));
  button('remove', door ? () => door.save(() => door.remove(one.id)) : remove);
  box.append(row);
  return box;
}

const isAbove = ({ challenges }, { id }) => challenges.some((one) => one.id === id && one.state === 'open');

function draw(ctx, note) {
  const { doc, screen } = ctx;
  const found = known(ctx, note);
  const body = screen.body.research;
  body.textContent = '';
  if (!found) {
    // Turned off elsewhere while the panel was open. It says so, and is not left blank.
    const { of, found: last } = ctx.local.research ?? {};
    if (of === note.id && last?.isOn === false) body.append(mk(doc, 'p', 'tk-nm-note', say('off')));
    return;
  }
  const it = partOf(ctx, note, found);
  drawMarks(it);
  if (found.isOn) drawStep(it);
  for (const group of GROUPS) {
    // One that is still to be answered stands above, with what to do about it.
    const these = found.links.filter((one) => isOf(group)(one) && !isAbove(found, one));
    if (these.length > 0) body.append(menuHeading(doc, say(group.title)));
    body.append(...these.map((one) => drawOne(ctx, note, group, one)));
  }
  if (found.links.length === 0 && found.isOn) body.append(mk(doc, 'p', 'tk-nm-note', say('none')));
  drawAnswered(it);
  drawCounted(it);
  if (!found.canChange) return void body.append(mk(doc, 'p', 'tk-nm-note', say('inBrowser')));
  for (const group of GROUPS.filter(({ add }) => add && found.isOn))
    body.append(
      menuRow(doc, { key: `research-${group.add}`, label: say(group.add), run: () => choose(ctx, note, group) }),
    );
  aboutRows(it, (kind, other) => {
    const group = GROUPS.find((one) => one.kind === kind && !one.isFrom);
    askWhy(ctx, note, { group: { ...group, isFrom: true, ask: null }, other, about: other.id });
  });
}

export function openResearch(ctx, note, anchor) {
  draw(ctx, note);
  ctx.screen.panels.open('research', anchor);
}
