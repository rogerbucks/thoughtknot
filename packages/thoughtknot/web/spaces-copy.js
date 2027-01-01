// Copying or moving a note, a selection or a whole topic to another workspace, in the window with all of them (#3553,
// docs/design/workspaces.md, "Copying or moving"). The notes are copied and checked first. Only then the original can go in
// the Bin, so at every moment they are in at least one of the two.
import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { mark } from './space-name.js';
import { legacyIdOf } from './stage2-scope.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('workspace-copy', {
  again: 'Copy again',
  alsoHere: {
    one: '{count} of them is also in a note that stays, so it stays here too.',
    other: '{count} of them are also in a note that stays, so they stay here too.',
  },
  bin: 'Put the original in the Bin',
  binAnyway: 'Put the copy in the Bin',
  binWithout: 'Put the original in the Bin anyway',
  changed:
    'The copy was changed or used after it was made. Put it in the Bin anyway? What is used by something else there stays.',
  copied: 'Copied to {name}, and checked. It is in both workspaces now.',
  copy: 'Copy',
  copyHint: 'It stays here as well.',
  copyTo: 'Copy or move to {name}',
  done: 'Done',
  goes: 'Goes: {what}.',
  how: 'What happens here?',
  into: 'Topic there',
  keep: 'Keep both',
  keptBoth: 'The earlier copy could not go, so it is still there too.',
  againstStays: {
    one: '{count} note that speaks against what you copy stays here. The copy won’t show it.',
    other: '{count} notes that speak against what you copy stay here. The copy won’t show them.',
  },
  linksBecome: 'In the copy, a link to a note that stays here becomes plain words.',
  links: { one: '{count} link', other: '{count} links' },
  comments: { one: '{count} comment', other: '{count} comments' },
  judged: {
    one: 'your result and likelihood on {count} research note, with their reasons',
    other: 'your results and likelihoods on {count} research notes, with their reasons',
  },
  fresh: 'New workspace',
  freshHint:
    'For research notes. No assistant can use it until you say so. It is made now, and then you pick what to do.',
  freshMake: 'Make it',
  freshMade: '{name} is made. The notes are not copied yet.',
  formulaWords: 'A formula goes along, and it has these words in it: {words}.',
  filesMissing: {
    one: '{count} file could not be read here, so the copy does not have it. The original is still here.',
    other: '{count} files could not be read here, so the copy does not have them. The original is still here.',
  },
  files: { one: '{count} file', other: '{count} files' },
  items: { one: '{count} item', other: '{count} items' },
  notes: { one: '{count} note', other: '{count} notes' },
  locked: 'Locked. Open its private notes in another window first.',
  move: 'Move',
  moveHint: 'It goes in the Bin here, once the copy is checked.',
  moved: 'Moved to {name}. The original is in the Bin here.',
  movedPart: 'Moved to {name}. What is also used in other notes stayed here.',
  name: 'Name',
  notChecked: {
    one: '{count} has a change by an assistant that you have not checked. It shows in the copy at once. That copy has no tick, and neither has the copy of a note that it is in.',
    other:
      '{count} have a change by an assistant that you have not checked. It shows in the copies at once. Those have no tick, and neither have the copies of the notes that they are in.',
  },
  older: 'old versions',
  openThere: 'Open it there',
  openSpace: 'Open {name}',
  private: 'Private notes',
  readers: { one: '{names} can read that workspace.', other: '{names} can read that workspace.' },
  open: 'Other assistants on this Mac',
  outside: 'Outside assistants from before',
  research: 'Research notes',
  row: 'To another workspace',
  rowHint: 'Copy or move',
  saveFirst: 'Something you typed is not saved yet. Wait a moment, or save it, and try again.',
  savedIn: 'Saved in {name}.',
  stays: 'Not in the copy, only here: {what}.',
  staysMove: 'Not in the copy: {what}. They go in the Bin with the original, and are gone when you empty it.',
  staysHere: 'It is in both workspaces now.',
  title: 'Copy or move to another workspace',
  topicRow: 'This topic to another workspace',
  tryAgain: 'Try again',
  undo: 'Undo',
  undoHint: 'You can undo this until you close this window or open the other workspace.',
  undone: 'Undone. It is only here, as before.',
  undoneEarlier: 'Undone here. The earlier copy is still in {name}.',
  undonePart: 'Undone here. What is used by something else there stayed there too.',
  where: 'Where in it?',
  working: 'Copying. This window can close when it is done.',
});

/** What each page has, so that the menu of a note and the message after a new one can open the window. */
const pages = new WeakMap();

const isTopic = (node) => node.kind === 'topics';
const topicIdOf = (node) => String(legacyIdOf(node) || node.id);

/** The row in the menu of a note, a selection or a topic, or null when there is nowhere else or this can't go. */
export function copyRowFor(ctx, nodes) {
  const page = pages.get(ctx.doc);
  if (!page || !ctx.userApi() || ctx.coreBase() !== '/api/core/research' || nodes.length === 0) return null;
  if (nodes.some((node) => node.kind === 'grouping')) return null;
  const [first] = nodes;
  if (isTopic(first)) {
    // Moving a topic to a workspace of its own is how a second one often starts.
    if (nodes.length > 1 || !page.isOn()) return null;
    return { label: say('topicRow'), hint: say('rowHint'), run: () => page.open({ topic: topicIdOf(first) }) };
  }
  if (!page.canCopy() || nodes.some((node) => node._virtual || isTopic(node))) return null;
  return { label: say('row'), hint: say('rowHint'), run: () => page.open({ ids: nodes.map(({ id }) => id) }) };
}

/** After a new note: says where it was saved, with a way to put it somewhere else. Nothing with one workspace. */
export function offerMove(doc, noteId) {
  const page = pages.get(doc);
  if (!page?.canCopy()) return;
  const more = [{ label: say('move'), run: () => page.open({ ids: [noteId], isMove: true }) }];
  showUndoToast({
    doc,
    hostEl: doc.body,
    message: say('savedIn', { name: page.hereName() }),
    more,
    durationMs: 10_000,
  });
}

const newId = () => globalThis.crypto.randomUUID();

export function createCopyScreens({ doc, api, win, nameOf, here, spaces, refresh, openWindow, go, saving }) {
  const post = (path, body) => api(`/api/host/spaces/${here().code}/copies${path}`, { method: 'POST', body });
  const others = () => spaces().filter((one) => one.code !== here()?.code && one.state === 'ready');
  const text = (words, cls = '') => mk(doc, 'p', cls, words);
  const feet = (...buttons) => {
    const foot = mk(doc, 'div', 'tk-help-do');
    foot.append(...buttons.filter(Boolean));
    return foot;
  };
  const main = (words, run) => win.button(words, 'tk-less-btn is-main', run);
  const side = (words, run) => win.button(words, 'tk-less-btn', run);

  /** First: which workspace. */
  function drawPick(what) {
    const list = mk(doc, 'div', 'tk-space-list');
    for (const one of others()) {
      const row = mk(doc, 'div', 'tk-space-row');
      const isShut = one.isPrivateOnly && !one.isPrivateOpen;
      const button = win.button('', 'tk-space-open', () => void win.attempt(() => drawHow(what, one)));
      const words = mk(doc, 'span', 'tk-space-words');
      words.append(mk(doc, 'strong', '', nameOf(one)), mk(doc, 'small', '', isShut ? say('locked') : ''));
      button.append(mark(doc, one), words);
      button.disabled = isShut;
      row.append(button);
      list.append(row);
    }
    win.show(say('title'), null, list, feet(side(say('fresh'), () => drawFresh(what))));
    win.focusFirst();
  }

  /** Until it is done the window stays: what follows, such as Undo, is in it. */
  const held = (run) => async () => {
    win.hold(true);
    try {
      return await run();
    } finally {
      win.hold(false);
    }
  };

  /** A new one to put them in. No assistant can use it until the user says so. */
  function drawFresh(what) {
    const { label, input } = win.field(say('name'), '');
    input.required = true;
    // Made already when only what came after that went wrong.
    let code = null;
    const make = async () => {
      // When these notes can't go anywhere, that is said before there is an empty workspace.
      const { isMove: _isMove, ...picked } = what;
      await post('/look', picked);
      code ??= (await api('/api/host/spaces', { method: 'POST', body: { name: input.value, kind: 'client' } })).code;
      input.readOnly = true;
      await refresh();
      const made = spaces().find((one) => one.code === code);
      try {
        await drawHow(what, made);
      } catch (err) {
        drawPick(what);
        win.tell(`${say('freshMade', { name: nameOf(made) })} ${err.message}`);
      }
    };
    const hint = text(say('freshHint'), 'tk-space-hint');
    win.show(say('fresh'), () => drawPick(what), win.form([label, hint], make, say('freshMake')));
    input.focus();
  }

  const joined = (parts) => parts.filter(Boolean).join(', ');
  const counted = (key, count) => (count > 0 ? say(key, { count }) : '');

  /** Then: what goes and what stays, where it goes, and whether it stays here too. */
  async function drawHow(what, to) {
    const { isMove = false, ...picked } = what;
    const zones = to.holds.filter((zone) => zone === 'research' || to.isPrivateOpen);
    const readers = text('');
    readers.setAttribute('role', 'status');
    const topicsOf = async (zone) => {
      const there = await api(`/api/host/spaces/${to.code}/copies/topics`, { method: 'POST', body: { zone } });
      const names = there.readers.map(({ kind, name }) => (['open', 'outside'].includes(kind) ? say(kind) : name));
      readers.textContent = names.length ? say('readers', { count: names.length, names: region().list(names) }) : '';
      return there.topics;
    };
    const [look, topics] = await Promise.all([post('/look', picked), topicsOf(zones[0])]);
    const { goes, stays, notChecked, formulaWords = [] } = look;
    const label = mk(doc, 'label', 'tk-space-label', say('into'));
    const select = mk(doc, 'select', 'tk-space-field');
    const fill = (found) => {
      select.textContent = '';
      for (const { id, title } of found) {
        const option = mk(doc, 'option', '', title);
        option.value = id;
        select.append(option);
      }
      select.value = found[0].id;
    };
    fill(topics);
    label.append(select);
    label.hidden = picked.topic !== undefined;
    const zone = win.pick(
      say('where'),
      'zone',
      zones.map((value) => ({ value, label: say(value) })),
      zones[0],
    );
    zone.box.hidden = zones.length < 2;
    zone.box.onchange = () => void win.attempt(async () => fill(await topicsOf(zone.value())));
    const how = win.pick(
      say('how'),
      'how',
      ['copy', 'move'].map((value) => ({ value, label: say(value), hint: say(`${value}Hint`) })),
      isMove ? 'move' : 'copy',
    );
    const form = (run) => {
      const el = win.form([zone.box, label, how.box], run, say(how.value()));
      const go = el.querySelector('.is-main');
      how.box.onchange = () => {
        go.textContent = say(how.value());
        left.textContent = say(how.value() === 'move' ? 'staysMove' : 'stays', { what: staysWords });
      };
      how.box.onchange();
      return el;
    };
    const goesWords = joined([
      counted('notes', goes.notes),
      counted('items', goes.items),
      counted('files', goes.files),
    ]);
    const staysWords = joined([
      counted('judged', stays.judged),
      counted('links', stays.links),
      counted('comments', stays.comments),
      say('older'),
    ]);
    const left = text('');
    left.setAttribute('role', 'status');
    // The same choices are the same copy, also when the answer to the first try got lost.
    const ids = new Map();
    const run = () => {
      // A whole topic brings its own, so nothing is put in one that is there.
      const target = {
        code: to.code,
        zone: zone.value(),
        ...(picked.topic === undefined ? { topic: select.value } : {}),
      };
      const choice = JSON.stringify(target);
      if (!ids.has(choice)) ids.set(choice, newId());
      const body = { ...picked, to: target };
      return start({ what, to, isMove: how.value() === 'move', copyId: ids.get(choice), body });
    };
    win.show(
      say('copyTo', { name: nameOf(to) }),
      () => drawPick(what),
      text(say('goes', { what: goesWords })),
      left,
      stays.against > 0 ? text(say('againstStays', { count: stays.against })) : null,
      stays.links > 0 ? text(say('linksBecome'), 'tk-space-hint') : null,
      stays.alsoUsedHere > 0 ? text(say('alsoHere', { count: stays.alsoUsedHere }), 'tk-space-hint') : null,
      notChecked > 0 ? text(say('notChecked', { count: notChecked }), 'tk-space-hint') : null,
      formulaWords.length > 0 ? text(say('formulaWords', { words: region().list(formulaWords) })) : null,
      readers,
      form(held(run)),
    );
    win.focusFirst();
  }

  async function start(job) {
    // What is typed and not saved is not in the copy, and must not go in the Bin unseen.
    if (saving && saving.state() !== 'saved') return void win.tell(say('saveFirst'));
    win.tell(say('working'));
    const made = await post('', { copyId: job.copyId, ...job.body });
    let keptBoth = false;
    if (job.earlier) {
      try {
        keptBoth = Boolean((await post('/undo', { copyId: job.earlier })).asks);
      } catch (err) {
        // Part of the original is gone since, so the earlier copy may be the only one that has it. It stays.
        if (err.code !== 'conflict') throw err;
        keptBoth = true;
      }
      job.earlier = null;
    }
    if (job.isMove) return binOriginal(job, made, keptBoth);
    drawMade(job, made, { said: say('copied', { name: nameOf(job.to) }), keptBoth });
    return undefined;
  }

  async function binOriginal(job, made, keptBoth = false, isSure = false) {
    try {
      const done = await post('/bin', { copyId: job.copyId, isSure });
      if (done.asks) return drawMissing(job, made, keptBoth);
      leaveLater(job);
      const said = say(done.stayed > 0 ? 'movedPart' : 'moved', { name: nameOf(job.to) });
      drawMade(job, done, { said, isBinned: true, keptBoth });
    } catch (err) {
      // The copy is there and the original too, so the user hears both. Only a "no" of the app needs another copy.
      const next = err.code === 'conflict' ? () => again(job) : () => binOriginal(job, made, keptBoth, isSure);
      const why = { text: err.message, label: say(err.code === 'conflict' ? 'again' : 'tryAgain'), next };
      drawMade(job, made, { said: say('copied', { name: nameOf(job.to) }), why, keptBoth });
    }
    return undefined;
  }

  /** A file that could not be read is only in the original, so the original goes only when the user says so. */
  function drawMissing(job, made, keptBoth) {
    const shown = { said: say('copied', { name: nameOf(job.to) }), keptBoth };
    win.show(
      nameOf(job.to),
      null,
      text(say('filesMissing', { count: made.missingFiles })),
      feet(
        main(say('keep'), () => drawMade(job, made, shown)),
        side(say('binWithout'), () => void win.attempt(held(() => binOriginal(job, made, keptBoth, true)))),
      ),
    );
    win.focusMain();
  }

  /** The page still shows what is in the Bin now, so it is loaded again when the window closes. */
  function leaveLater(job) {
    job.isGone = true;
    win.onClose(() => job.isGone && go(doc.defaultView.location.pathname));
  }

  function again(job) {
    job.next ??= { ...job, copyId: newId(), earlier: job.copyId };
    return start(job.next);
  }

  /** Last: what was done, and what the user can still do. */
  function drawMade(job, made, { said, why = null, isBinned = false, keptBoth = false }) {
    const isWhole = made.to.zone === 'private' || job.body.topic !== undefined;
    const page = isWhole ? '/' : `/app?note=${encodeURIComponent(made.openId)}`;
    win.show(
      nameOf(job.to),
      null,
      text(said),
      why ? text(why.text) : null,
      keptBoth ? text(say('keptBoth'), 'tk-space-hint') : null,
      !isBinned && made.missingFiles > 0
        ? text(say('filesMissing', { count: made.missingFiles }), 'tk-space-hint')
        : null,
      text(say('undoHint'), 'tk-space-hint'),
      feet(
        why ? main(why.label, () => void win.attempt(held(why.next))) : main(say('done'), () => win.close()),
        !why && !isBinned ? side(say('bin'), () => void win.attempt(held(() => binOriginal(job, made)))) : null,
        side(isWhole ? say('openSpace', { name: nameOf(job.to) }) : say('openThere'), () =>
          go(`/s/${job.to.code}${page}`),
        ),
        side(say('undo'), () => void win.attempt(() => undo(job, { keptBoth }))),
      ),
    );
    win.focusMain();
  }

  /** `more` can say that a changed copy goes too, or that it stays while the original comes back. */
  async function undo(job, { keptBoth, more = {} }) {
    const answer = await post('/undo', { copyId: job.copyId, ...more });
    if (!answer.asks) {
      const name = nameOf(job.to);
      const words = answer.isCopyKept
        ? say('staysHere')
        : say(answer.stayed > 0 ? 'undonePart' : keptBoth ? 'undoneEarlier' : 'undone', { name });
      win.show(say('title'), null, text(words), feet(main(say('done'), () => win.close())));
      win.focusMain();
      return;
    }
    win.show(
      nameOf(job.to),
      null,
      text(say('changed')),
      feet(
        main(say('keep'), () => void win.attempt(() => undo(job, { keptBoth, more: { keepCopy: true } }))),
        side(say('binAnyway'), () => void win.attempt(() => undo(job, { keptBoth, more: { isSure: true } }))),
      ),
    );
    win.focusMain();
  }

  const page = {
    isOn: () => Boolean(here()),
    canCopy: () => others().length > 0,
    hereName: () => nameOf(here()),
    open: (what) => openWindow(() => drawPick(what)),
  };
  pages.set(doc, page);
  return page;
}
