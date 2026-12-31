// The window that loads a folder of notes and files (#3589). First where they go, then what will come in, and only then
// the loading. Nothing is stored before the user agrees to the list. See docs/design/folder-load.md.

import { createRun, undoLoad } from './folder-load-run.js';
import { icon, mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('folderLoad', {
  title: 'Load a folder',
  close: 'Close',
  intro:
    'Bring in a folder of notes and files from this computer. Your own files are only read. They stay as they are.',
  where: 'Where should they go?',
  research: 'Research',
  researchHint: 'Assistants that you allow can read these.',
  private: 'Private',
  privateHint: 'Locked with your passphrase. No assistant can read these.',
  choose: 'Choose a folder',
  chooseHint: 'You see what will come in before anything is stored.',
  locked: 'Your private notes are locked. Unlock them first, then load the folder.',
  phone: 'This device can’t give a whole folder. Do this on your computer.',
  onlyWeb:
    'Loading works in the ThoughtKnot browser app. An assistant can’t start it. Open the browser app, then choose Load a folder in the Search window.',
  again: 'Loads so far',
  loadLine: '{folder}, {when}',
  left: { one: '{count} item is still here.', other: '{count} items are still here.' },
  halfway: 'It stopped before the end. Choose the same folder to go on.',

  reading: 'Reading the folder: {at} of {of}. Nothing is stored yet.',
  loading: 'Loading: {at} of {of}.',
  undoing: 'Moving to the bin: {at} of {of}.',
  stop: 'Stop',

  found: { one: '“{folder}” has {count} file.', other: '“{folder}” has {count} files.' },
  isAgain: 'Part of it came in before. This goes on where it stopped.',
  goes: 'It goes in {where}.',
  none: 'There is nothing new to bring in.',
  empty: 'There are no files in that folder.',
  notes: { one: '{count} note', other: '{count} notes' },
  notesHint: 'You can read and change these in ThoughtKnot. Folders, links and tags are kept.',
  files: { one: '{count} file', other: '{count} files' },
  filesHint: 'Photos, Word, Excel, PDF and others. They are kept whole, to open or save.',
  done: { one: '{count} came in before the stop', other: '{count} came in before the stop' },
  here: { one: '{count} is here already', other: '{count} are here already' },
  hereHint: 'They are the same as before, so they are not added twice.',
  changed: { one: '{count} has changed since the last load', other: '{count} have changed since the last load' },
  changedHint: 'They are left out unless you tick the box. The ones you have here stay as they are.',
  withChanged: 'Bring these in too, next to the older ones',
  refused: { one: '{count} can’t come in', other: '{count} can’t come in' },
  more: { one: 'And {count} more.', other: 'And {count} more.' },
  load: { one: 'Load {count} file', other: 'Load {count} files' },
  finish: 'Finish the load',
  other: 'Choose another folder',

  stopped: 'Stopped at {at} of {of}. What came in is safe.',
  failed: 'It stopped at {at} of {of}: {why} What came in is safe.',
  failedRead: 'The folder could not be read: {why}',
  goOn: 'Go on',
  all: { one: 'The one file is accounted for.', other: 'All {count} files are accounted for.' },
  cameIn: { one: '{count} came in', other: '{count} came in' },
  left_out: { one: '{count} changed file was left out', other: '{count} changed files were left out' },
  suspects: {
    one: '{count} note has text that reads like orders to an AI',
    other: '{count} notes have text that reads like orders to an AI',
  },
  suspectsHint: 'Look at these before you let an assistant read them.',
  lost: {
    one: '{count} link leads to something that is not in the folder. It is still in the words.',
    other: '{count} links lead to something that is not in the folder. They are still in the words.',
  },
  open: 'Open it',
  elsewhere: 'This screen shows only Research. To see these, open ThoughtKnot in the browser and choose Private.',
  undo: 'Undo this load',
  undone: { one: '{count} item is in the bin.', other: '{count} items are in the bin.' },
  kept: { one: '{count} stays, because you worked on it:', other: '{count} stay, because you worked on them:' },
  undoAll: 'Move these to the bin too',
  undoFailed: 'Not all of it was undone: {why} Press Undo again.',

  system: 'A hidden file of the computer or of another app.',
  cloud: 'It is still in iCloud. Download it in Finder first.',
  large: 'A file can be up to 100 MB.',
  empty_file: 'It is empty.',
  unreadable: 'The computer could not read it. It may be only in the cloud, or be a program.',
  moved: 'It changed or moved while it was loading. Load the folder again to bring it in.',
  missing: 'some files are not accounted for yet.',
});
const REASONS = { empty: 'empty_file' };
const reason = (why) => say(REASONS[why] ?? why);
const MOST_LISTED = 200;

/**
 * `api` calls the local page, and is null in the Antigravity app. `openNote(id, zone)` opens the
 * note for the folder. `zones` are the parts of the vault that this app can show.
 */
export function createFolderLoad({ doc, api = null, openNote, setStatus = () => {}, zones = ['research'] }) {
  let ui = null;
  let opener = null;
  let zone = null;
  let run = null;
  let progress = null;
  /** What Close does now. While it loads, that is to stop it first. */
  let busy = null;

  const button = (label, cls, act) => {
    const b = mk(doc, 'button', cls, label);
    b.type = 'button';
    b.onclick = act;
    return b;
  };
  const main = (label, act) => button(label, 'tk-less-btn is-main', act);
  const plain = (label, act) => button(label, 'tk-less-btn', act);
  const row = (...buttons) => {
    const el = mk(doc, 'div', 'tk-help-do');
    el.append(...buttons.filter(Boolean));
    return el;
  };
  const text = (words, cls = '') => mk(doc, 'p', cls, words);

  /** Shows one step. The title keeps the focus, so that a screen reader says where the user is. */
  const show = (...parts) => {
    busy = null;
    progress = null;
    ui.said.textContent = '';
    ui.step.replaceChildren(...parts.filter(Boolean));
    if (ui.dialog.open) ui.title.focus();
  };

  /** One line of a list with a number, which opens to show the names. */
  const group = (key, paths, hint = null) => {
    if (paths.length === 0) return null;
    const el = mk(doc, 'details', 'tk-load-group');
    const head = mk(doc, 'summary');
    head.append(mk(doc, 'strong', '', say(key, { count: paths.length })));
    el.append(head);
    if (hint) el.append(text(hint, 'tk-load-hint'));
    const list = mk(doc, 'ul', 'tk-load-list');
    for (const one of paths.slice(0, MOST_LISTED)) {
      const line = mk(doc, 'li', '', one.path ?? one);
      if (one.why) line.append(mk(doc, 'span', 'tk-load-why', one.why));
      list.append(line);
    }
    el.append(list);
    if (paths.length > MOST_LISTED) el.append(text(say('more', { count: paths.length - MOST_LISTED }), 'tk-load-hint'));
    return el;
  };

  const showWork = (key, stop) => {
    const bar = mk(doc, 'progress', 'tk-load-bar');
    bar.setAttribute('aria-label', say('title'));
    const line = text('');
    show(line, bar, stop && row(plain(say('stop'), stop)));
    busy = stop ?? (() => {});
    let told = 0;
    progress = { at: 0, of: 0 };
    return ({ at, of }) => {
      Object.assign(progress, { at, of });
      Object.assign(bar, { max: Math.max(1, of), value: at });
      line.textContent = say(key, { at, of });
      // A screen reader says it now and then, not for each file.
      if (Date.now() - told < 5000) return;
      told = Date.now();
      ui.said.textContent = line.textContent;
    };
  };

  const whereNow = () => say(zone);

  const showLoads = async (past) => {
    const at = zone;
    // One of its own for each answer, so that a late one is not shown for the other choice.
    const host = mk(doc, 'div');
    past.replaceChildren(host);
    try {
      const { loads } = await api(`/api/core/${at}/loads`);
      if (!host.isConnected || loads.length === 0) return;
      host.append(mk(doc, 'h3', 'tk-load-head', say('again')));
      for (const one of loads.slice(0, 10)) {
        const line = mk(doc, 'div', 'tk-load-past');
        const words = mk(doc, 'div');
        const when = region().moment(one.at);
        words.append(mk(doc, 'strong', '', say('loadLine', { folder: one.folder, when })));
        words.append(text(one.state === 'loading' ? say('halfway') : say('left', { count: one.left }), 'tk-load-hint'));
        const undo = plain(say('undo'), () => void undoIt(one.id));
        line.append(words, undo);
        host.append(line);
      }
    } catch (err) {
      // The list is only a help here, except that it tells when the private notes are locked.
      if (at === 'private' && err.status === 403) host.replaceChildren(text(say('locked')));
      return err.status !== 403;
    }
    return true;
  };

  const showStart = () => {
    run = null;
    if (!api) return show(text(say('onlyWeb')), row(main(say('close'), () => ui.dialog.close())));
    const input = mk(doc, 'input');
    Object.assign(input, { type: 'file', multiple: true, hidden: true, webkitdirectory: true });
    if (
      !('webkitdirectory' in doc.createElement('input')) ||
      doc.defaultView?.matchMedia?.('(pointer: coarse)').matches
    ) {
      return show(text(say('intro')), text(say('phone')));
    }
    const choose = main(say('choose'), () => input.click());
    choose.disabled = true;
    const past = mk(doc, 'div', 'tk-load-pasts');
    const set = mk(doc, 'fieldset', 'tk-load-where');
    set.append(mk(doc, 'legend', '', say('where')));
    zone = null;
    for (const value of ['research', 'private']) {
      const label = mk(doc, 'label', 'tk-load-zone');
      const radio = mk(doc, 'input');
      Object.assign(radio, { type: 'radio', name: 'tk-load-zone', value });
      radio.onchange = async () => {
        zone = value;
        choose.disabled = true;
        const isOpen = await showLoads(past);
        if (zone === value) choose.disabled = isOpen === false;
      };
      const words = mk(doc, 'span');
      words.append(mk(doc, 'strong', '', say(value)), mk(doc, 'span', 'tk-load-hint', say(`${value}Hint`)));
      label.append(radio, words);
      set.append(label);
    }
    input.onchange = () => {
      const picked = [...input.files];
      input.value = '';
      if (picked.length === 0) return void (ui.said.textContent = say('empty'));
      void checkIt(picked);
    };
    show(text(say('intro')), set, input, row(choose), text(say('chooseHint'), 'tk-load-hint'), past);
    return undefined;
  };

  async function checkIt(picked) {
    run = createRun({ api, zone, picked, say: reason });
    const update = showWork('reading', () => run.stop());
    try {
      showPlan(await run.check({ onProgress: update }));
    } catch (err) {
      if (err.isStop) return void showStart();
      show(text(say('failedRead', { why: err.message })), row(main(say('other'), showStart)));
    }
  }

  function showPlan(plan) {
    const { folder, total, notes, files, done, here, changed, refused, isAgain } = plan;
    const fresh = notes.length + files.length;
    const tick = mk(doc, 'input');
    tick.type = 'checkbox';
    const start = main('', () => void loadIt({ withChanged: tick.checked }));
    const draw = () => {
      const count = fresh + (tick.checked ? changed.length : 0);
      start.textContent = count > 0 ? say('load', { count }) : say('finish');
      start.hidden = count === 0 && !isAgain;
    };
    tick.onchange = draw;
    draw();
    const changedGroup = group('changed', changed, say('changedHint'));
    const box = mk(doc, 'label', 'tk-load-tick');
    box.append(tick, mk(doc, 'span', '', say('withChanged')));
    show(
      text(`${say('found', { folder, count: total })} ${say('goes', { where: whereNow() })}`, 'tk-load-lead'),
      isAgain && text(say('isAgain')),
      fresh === 0 && !isAgain && text(say('none')),
      group('notes', notes, say('notesHint')),
      group('files', files, say('filesHint')),
      group('done', done),
      group('here', here, say('hereHint')),
      changedGroup,
      changedGroup && box,
      group('refused', refused),
      row(start, plain(say('other'), showStart)),
    );
  }

  async function loadIt(options) {
    const update = showWork('loading', () => run.stop());
    const leaving = (ev) => ev.preventDefault();
    doc.defaultView?.addEventListener('beforeunload', leaving);
    try {
      showEnd(await run.load({ ...options, onProgress: update }));
    } catch (err) {
      const { at, of } = progress ?? { at: 0, of: 0 };
      const goOn = async () => {
        showWork('loading', () => run.stop())({ at, of });
        try {
          await run.check();
        } catch (error) {
          return void showStop(error, { at, of }, goOn);
        }
        return loadIt(options);
      };
      showStop(err, { at, of }, goOn);
    } finally {
      doc.defaultView?.removeEventListener('beforeunload', leaving);
    }
  }

  function showStop(err, { at, of }, goOn) {
    show(
      text(err.isStop ? say('stopped', { at, of }) : say('failed', { at, of, why: err.message }), 'tk-load-lead'),
      row(
        main(say('goOn'), () => void goOn()),
        plain(say('close'), () => ui.dialog.close()),
      ),
    );
  }

  function showEnd(end) {
    const { total, loaded, here, changed, refused, lost, suspects, root, load } = end;
    const line = (key, count) => count > 0 && mk(doc, 'li', '', say(key, { count }));
    const sums = mk(doc, 'ul', 'tk-load-sums');
    sums.append(...[line('cameIn', loaded), line('here', here), line('left_out', changed)].filter(Boolean));
    const at = zone;
    const go = () => {
      ui.dialog.close();
      opener = null;
      void openNote(root, at);
    };
    show(
      text(say('all', { count: total }), 'tk-load-lead'),
      sums,
      group('refused', refused),
      group('suspects', suspects, say('suspectsHint')),
      lost > 0 && text(say('lost', { count: lost }), 'tk-load-hint'),
      !zones.includes(at) && text(say('elsewhere')),
      row(zones.includes(at) && main(say('open'), go), loaded > 0 && plain(say('undo'), () => void undoIt(load))),
    );
    ui.said.textContent = say('all', { count: total });
  }

  async function undoIt(load, all = false) {
    const update = showWork('undoing', null);
    try {
      const { removed, kept } = await undoLoad({ api, zone, load, all, onProgress: update });
      const list = mk(doc, 'ul', 'tk-load-list');
      list.append(...kept.slice(0, MOST_LISTED).map(({ title }) => mk(doc, 'li', '', title)));
      show(
        text(say('undone', { count: removed }), 'tk-load-lead'),
        kept.length > 0 && text(say('kept', { count: kept.length })),
        kept.length > 0 && list,
        row(
          main(say('close'), () => ui.dialog.close()),
          kept.length > 0 && plain(say('undoAll'), () => void undoIt(load, true)),
        ),
      );
      setStatus(say('undone', { count: removed }));
    } catch (err) {
      show(text(say('undoFailed', { why: err.message })), row(main(say('undo'), () => void undoIt(load, all))));
    }
  }

  const build = () => {
    const dialog = mk(doc, 'dialog', 'tk-palette tk-help tk-load');
    dialog.setAttribute('aria-label', say('title'));
    const close = () => (busy ? busy() : dialog.close());
    const shut = button('', 'tk-palette-close', close);
    shut.setAttribute('aria-label', say('close'));
    shut.append(icon(doc, 'close'));
    const title = mk(doc, 'h2', 'tk-help-title', say('title'));
    title.tabIndex = -1;
    const said = mk(doc, 'p', 'tk-load-said');
    said.setAttribute('role', 'status');
    const step = mk(doc, 'div', 'tk-load-step');
    const body = mk(doc, 'div', 'tk-help-body');
    body.append(title, step, said);
    dialog.append(shut, body);
    dialog.addEventListener('cancel', (ev) => {
      if (!busy) return;
      ev.preventDefault();
      busy();
    });
    // The screen under it has keys of its own, and they may not hear these.
    dialog.addEventListener('keydown', (ev) => ev.stopPropagation());
    dialog.addEventListener('close', () => {
      run = null;
      if (opener?.isConnected) opener.focus?.();
    });
    doc.body.append(dialog);
    ui = { dialog, title, step, said };
  };

  const open = () => {
    if (!ui) build();
    if (ui.dialog.open) return;
    opener = doc.activeElement;
    ui.dialog.showModal();
    showStart();
    ui.title.focus();
  };

  const action = {
    id: 'app.load-folder',
    scope: 'app',
    group: 'Make',
    label: say('title'),
    words: 'import bring in upload folder files notes obsidian markdown word excel photos existing move',
    icon: 'add',
    run: open,
  };
  return { open, action };
}
