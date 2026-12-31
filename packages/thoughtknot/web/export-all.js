// The window that saves a copy of everything as ordinary files (#3590). First which part, then what will be in it and that
// it is not protected, and only then the copy, which the browser fetches like any download. See
// docs/design/export-everything.md.

import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { createStepWindow } from './step-window.js';
import { wordsFor } from './words.js';

const say = wordsFor('exportAll', {
  title: 'Save a copy of everything',
  close: 'Close',
  intro: 'Get your notes as ordinary files that other apps can open. Nothing in ThoughtKnot changes.',
  where: 'Which part?',
  research: 'Research',
  researchHint: 'The notes that assistants you allow can read.',
  private: 'Private',
  privateHint: 'The notes behind your passphrase. They go in a copy of their own.',
  locked: 'Your private notes are locked. Unlock them first, then save the copy.',
  onlyWeb:
    'Saving a copy works in the ThoughtKnot browser app. An assistant can’t start it. Open the browser app, then choose Save a copy of everything in the Search window.',
  counting: 'Counting your notes…',
  nothing: 'There is nothing in this part yet.',

  lead: 'You get one ZIP file, with:',
  notes: { one: '{count} note, as Markdown in folders', other: '{count} notes, as Markdown in folders' },
  folders: {
    one: '{count} note that only holds others, as a folder',
    other: '{count} notes that only hold others, as folders',
  },
  files: { one: '{count} photo or file, as it is', other: '{count} photos and files, as they are' },
  filesSize: {
    one: '{count} photo or file, as it is ({size} MB)',
    other: '{count} photos and files, as they are ({size} MB)',
  },
  drawings: { one: '{count} drawing, as a picture', other: '{count} drawings, as pictures' },
  tables: { one: '{count} table, as CSV', other: '{count} tables, as CSV' },
  comments: { one: '{count} comment, in a list', other: '{count} comments, in a list' },
  leftOut:
    'Not in it: older versions, the bin, and how things are laid out. Your backups have those. Words that you are still typing are not in it either, so save them first.',
  marked: {
    one: 'Also not in it: {count} part of a research note that is marked private.',
    other: 'Also not in it: {count} parts of research notes that are marked private.',
  },
  gone: {
    one: '{count} link leads to something that is not in the copy, such as a note in the bin. It will not open.',
    other: '{count} links lead to something that is not in the copy, such as a note in the bin. They will not open.',
  },
  warn: 'The copy is not protected. Anyone, or any assistant, who can read your files can read it.',
  warnPrivate:
    'These are your private notes, and the copy is not protected. Anyone, or any assistant, who can read your files can read it. Your Downloads folder may also be copied to the cloud or to another backup.',
  passphrase: 'Your passphrase, to be sure that it is you',
  noPass: 'Type your passphrase first.',
  save: 'Save the copy',
  savePrivate: 'Save without protection',

  waiting: 'Starting the download…',
  saving: 'Saving: {at} of {of}. Keep this window open.',
  stop: 'Stop',
  failed: 'The copy was not saved. {why}',
  noDownload: 'The browser did not start the download. Allow downloads for this page, and try again.',
  lockedNow: 'The private notes were locked.',
  again: 'Try again',
  done: 'The copy is complete.',
  doneShort: { one: 'The copy is there, without {count} file.', other: 'The copy is there, without {count} files.' },
  missing: { one: '{count} file could not be read', other: '{count} files could not be read' },
  doneWhere: 'It is where your browser puts downloads. Open the ZIP file, and begin with “Read me first”.',
  back: 'To bring the notes back, choose Load a folder and pick the Notes folder in it.',
  words: 'export download take out archive zip markdown csv leave move backup all notes files',
  remove: 'Delete the ZIP file and its folder when you no longer need them.',
});

const ASK_MS = 500;
/** A ticket is good for a minute, so after that nothing will come. */
const MOST_WAIT_MS = 60_000;
const MB = 1024 * 1024;

/** `api` calls the local page, and is null in the Antigravity app. `wait` is for the tests. */
export function createExportAll({ doc, api = null, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  let zone = null;
  /** Another one for each step that asks the server, so that a late answer is not shown for another choice. */
  let turn = 0;
  const win = createStepWindow({
    doc,
    title: say('title'),
    close: say('close'),
    onOpen: () => showStart(),
    onClose: () => (turn += 1),
  });
  const { show, main, plain, row, text, tell, open } = win;
  const base = () => `/api/core/${zone}/exports`;

  const list = (words) => {
    const el = mk(doc, 'ul', 'tk-load-sums');
    el.append(...words.filter(Boolean).map((one) => mk(doc, 'li', '', one)));
    return el;
  };
  const warning = (words) => {
    const el = text(words, 'tk-x-warn');
    el.setAttribute('role', 'alert');
    return el;
  };

  const showStart = () => {
    turn += 1;
    zone = null;
    if (!api) return show(text(say('onlyWeb')), row(main(say('close'), win.close)));
    const host = mk(doc, 'div');
    const set = win.choices({
      legend: say('where'),
      name: 'tk-export-zone',
      options: ['research', 'private'].map((value) => ({ value, label: say(value), hint: say(`${value}Hint`) })),
      pick: (value) => {
        zone = value;
        void showPlan(host);
      },
    });
    return show(text(say('intro')), set, host);
  };

  /** What will be in the copy, under the choice, so that the other part is one press away. */
  async function showPlan(host) {
    const mine = (turn += 1);
    const at = zone;
    host.replaceChildren(text(say('counting'), 'tk-load-hint'));
    let counts;
    try {
      counts = await api(`${base()}/check`, { method: 'POST', body: {} });
    } catch (err) {
      if (mine !== turn) return;
      const isLocked = at === 'private' && err.status === 403;
      return void host.replaceChildren(text(isLocked ? say('locked') : err.message));
    }
    if (mine !== turn) return;
    const { notes, folders = 0, files, drawings, tables, comments, bytes, locked, gone } = counts;
    if (notes + folders + files + drawings + tables + comments === 0)
      return void host.replaceChildren(text(say('nothing')));
    const size = Math.round(bytes / MB);
    const line = (key, count, more = {}) => count > 0 && say(key, { count, ...more });
    const isPrivate = at === 'private';
    const pass = mk(doc, 'input', 'tk-export-pass');
    Object.assign(pass, { type: 'password', autocomplete: 'current-password' });
    const fault = mk(doc, 'p', 'form-error');
    fault.setAttribute('role', 'alert');
    let isBusy = false;
    const start = async () => {
      fault.textContent = isPrivate && !pass.value ? say('noPass') : '';
      if (fault.textContent) return void pass.focus();
      if (isBusy) return;
      isBusy = true;
      try {
        const { id } = await api(`${base()}/start`, {
          method: 'POST',
          body: isPrivate ? { passphrase: pass.value } : {},
        });
        if (mine === turn) void fetchCopy(id);
      } catch (err) {
        fault.textContent = err.code === 'locked' ? say('locked') : err.message;
        if (isPrivate) pass.select();
      } finally {
        isBusy = false;
      }
    };
    const label = mk(doc, 'label', 'tk-export-ask', say('passphrase'));
    label.append(pass);
    const go = main(say(isPrivate ? 'savePrivate' : 'save'), null);
    go.type = 'submit';
    const form = mk(doc, 'form');
    form.noValidate = true;
    form.onsubmit = (ev) => {
      ev.preventDefault();
      void start();
    };
    form.append(
      ...[
        text(say('lead'), 'tk-load-lead'),
        list([
          line('notes', notes),
          line('folders', folders),
          size > 0 ? line('filesSize', files, { size: region().number(size) }) : line('files', files),
          line('drawings', drawings),
          line('tables', tables),
          line('comments', comments),
        ]),
        text(say('leftOut'), 'tk-load-hint'),
        locked > 0 && text(say('marked', { count: locked }), 'tk-load-hint'),
        gone > 0 && text(say('gone', { count: gone }), 'tk-load-hint'),
        warning(say(isPrivate ? 'warnPrivate' : 'warn')),
        isPrivate && label,
        fault,
        row(go),
      ].filter(Boolean),
    );
    host.replaceChildren(form);
  }

  const showFailed = (why) =>
    show(warning(say('failed', { why })), row(main(say('again'), showStart), plain(say('close'), win.close)));

  /** Hands the download to the browser, and asks how far it is until it ends. */
  async function fetchCopy(id) {
    const mine = (turn += 1);
    const url = `${base()}/${id}`;
    const update = win.showWork({
      label: say('title'),
      words: (step) => (step.of > 0 ? say('saving', step) : say('waiting')),
      stop: {
        label: say('stop'),
        run: () => void api(`${url}/stop`, { method: 'POST', body: {} }).catch(() => {}),
      },
    });
    update({ at: 0, of: 0 });
    const leaving = (ev) => ev.preventDefault();
    doc.defaultView?.addEventListener('beforeunload', leaving);
    try {
      const link = mk(doc, 'a');
      // The browser asks for it by itself, so the workspace has to be in the address already.
      link.href = globalThis.__TK_SPACE__?.at(url) ?? url;
      link.download = '';
      link.click();
      for (let waited = 0; ; waited += ASK_MS) {
        await wait(ASK_MS);
        const now = await api(`${url}/state`);
        if (now.state === 'done') return void (mine === turn && showEnd(now));
        if (now.state === 'failed') return void (mine === turn && showFailed(now.why));
        if (mine !== turn) return;
        if (now.state === 'waiting' && waited >= MOST_WAIT_MS) break;
        if (mine === turn) update(now);
      }
      if (mine === turn) showFailed(say('noDownload'));
    } catch (err) {
      if (mine !== turn) return;
      const why = err.status === 404 ? say('noDownload') : err.code === 'locked' ? say('lockedNow') : err.message;
      showFailed(why);
    } finally {
      doc.defaultView?.removeEventListener('beforeunload', leaving);
    }
  }

  function showEnd({ missing }) {
    const count = missing.length;
    const names = mk(doc, 'details', 'tk-load-group');
    const paths = mk(doc, 'ul', 'tk-load-list');
    paths.append(...missing.slice(0, 200).map((path) => mk(doc, 'li', '', path)));
    names.append(mk(doc, 'summary', '', say('missing', { count })), paths);
    const words = count > 0 ? say('doneShort', { count }) : say('done');
    show(
      text(words, 'tk-load-lead'),
      count > 0 && names,
      text(say('doneWhere')),
      text(say('back')),
      zone === 'private' && warning(say('remove')),
      row(main(say('close'), win.close)),
    );
    tell(words);
  }

  const action = {
    id: 'app.export-all',
    scope: 'app',
    group: 'App',
    label: say('title'),
    words: say('words'),
    icon: 'save',
    run: open,
  };
  return { open, action };
}
