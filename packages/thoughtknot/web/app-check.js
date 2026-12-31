// Check my app (#3534): a window that says what works, what needs the user, and what to do next. The server tests and
// answers with names, times and counts. The sentences are here. See docs/design/problem-log.md.

import { icon, mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('check', {
  title: 'Check my app',
  hint: 'Tests your notes file, your backups and the background jobs. It changes nothing.',
  busy: 'Checking. This can take a moment.',
  good: 'Everything that was tested works.',
  bad: { one: '{count} thing needs you.', other: '{count} things need you.' },
  failed: 'The check could not run: {why}',
  again: 'Check again',
  close: 'Close',
  next: 'What to do: ',
  search: 'test health status working broken backup database watchers jobs support troubleshoot',
  ok: 'Works',
  fix: 'Needs you',
  none: 'Not tested',

  notes: 'Your notes',
  private: 'Your private notes',
  backup: 'Backup of your notes',
  privateBackup: 'Backup of your private notes',
  space: 'Space for backups',
  watchers: 'Watchers',
  lists: 'Public lists',
  backupJob: 'Automatic backups',
  watchersJob: 'Automatic watchers',
  web: 'The browser app',
  jobs: 'Background jobs',

  first: 'Press Open ThoughtKnot at the top first. ',
});

/* eslint-disable thoughtknot/words-in-a-list -- this is the word list: `meanings` below makes it from these */
/** What each answer means, and what to do about it. The keys are the answers of src/app-check.mjs. */
const MEANINGS = {
  notes: {
    ok: ['The file opens, and all of it can be read.'],
    closed: ['The file is not open.', 'Close ThoughtKnot and open it again. If this stays, ask for help.'],
    damaged: [
      'Part of the file is damaged.',
      'Stop adding notes, and delete nothing. Press Copy problem report in Settings, and ask for help. A backup can bring your notes back.',
    ],
    failed: ['The file could not be tested.', 'Wait a minute and check again. If this stays, copy the problem report.'],
  },
  backup: {
    ok: ['The last one was made {when}, and it can be read.'],
    'same-disk': [
      'The last one was made {when}, and it can be read. It is on the same disk as your notes, so keep a copy on another disk too.',
    ],
    missing: ['There is no backup.', '{first}Press Backup in Settings, under Workspace and backup.'],
    old: ['The last one was made {when}.', '{first}Press Backup in Settings, under Workspace and backup.'],
    damaged: [
      'The last one, made {when}, has changed since then or is not complete.',
      '{first}Press Backup in Settings, under Workspace and backup. That makes a new one.',
    ],
    script: ['There is no new one in the usual folder. A script makes them, so they can be somewhere else.'],
    test: ['This is a test copy, so it needs none.'],
  },
  space: {
    ok: ['A year of backups needs up to {needs}, and {free} is free.'],
    low: [
      'Only {free} is free on the disk of your backups. A year of them needs up to {needs}.',
      'Make room on that disk soon, or a backup will fail.',
    ],
    gone: ['The folder of your backups is not there.', 'If it is on another disk, connect that disk.'],
  },
  watchers: {
    ok: [{ one: '{count} is on, and it has not failed.', other: '{count} are on, and none failed the last time.' }],
    failed: [
      { one: '{count} failed the last time.', other: '{count} failed the last time.' },
      '{first}Open Watchers to see which, and press Run now.',
    ],
    unused: ['None is on.'],
  },
  lists: {
    ok: [{ one: '{count} is on, and it has not failed.', other: '{count} are on, and none failed the last time.' }],
    failed: [
      { one: '{count} failed the last time.', other: '{count} failed the last time.' },
      '{first}Open References, then Security list, to see which, and press Update.',
    ],
    unused: ['None is on.'],
  },
  backupJob: {
    ok: ['They are on, and the last one finished.'],
    off: [
      'They are off.',
      '{first}Press Backup in Settings, under Workspace and backup. Then ask for help to turn on com.thoughtknot.backup.',
    ],
    failed: [
      'The last one did not finish. This can happen when your private notes were unlocked at the time.',
      'Lock your private notes when you stop, and check again tomorrow. If this stays, copy the problem report.',
    ],
    'no-key': [
      'They leave out your private notes, because their key file is missing. Older backups of them are kept.',
      'Put the file .vault-key.json back in the private folder of your notes, from any older copy of that folder or a backup of the private notes.',
    ],
    elsewhere: [
      'They save another workspace, not this one.',
      '{first}Press Backup in Settings, under Workspace and backup. Then ask for help.',
    ],
  },
  watchersJob: {
    ok: ['They are on, and the last run finished.'],
    off: ['They are off, so nothing is fetched by itself.', 'Ask for help to turn on com.thoughtknot.watchers.'],
    failed: ['The last run did not finish.', 'Check again in ten minutes. If this stays, copy the problem report.'],
    elsewhere: ['They run for another workspace, not this one.', 'Ask for help to change it.'],
    unused: ['No watcher or list is on, so they are not needed.'],
  },
  web: {
    ok: ['It is running.'],
    off: ['It is not running.', 'Restart your Mac. If this stays, copy the problem report.'],
  },
  jobs: { test: ['This is a test copy, so it has none.'] },
};
MEANINGS.private = {
  ...MEANINGS.notes,
  locked: ['They are locked. To test them, unlock them in the browser app and check there.'],
};
MEANINGS.privateBackup = {
  ...MEANINGS.backup,
  missing: ['There is no backup.', 'Lock your private notes. The next automatic backup then takes them too.'],
  old: [
    'The last one was made {when}.',
    'Lock your private notes when you stop. A backup skips them while they are open.',
  ],
  damaged: [
    'The last one, made {when}, has changed since then or is not complete.',
    'Lock your private notes. The next automatic backup then makes a new one.',
  ],
  'no-key': [
    'No new one is made, because the key file of your private notes is missing.',
    'Put the file .vault-key.json back in the private folder of your notes, from any older copy of that folder.',
  ],
};
/** The same for every line. */
const ANYWHERE = {
  unknown: ['This computer could not say.'],
  script: ['It is on. A script starts it, so which workspace it is for can’t be seen here.'],
  'failed-check': ['It could not be tested.', 'Copy the problem report in Settings, and ask for help.'],
};

const sizeOf = (bytes) => {
  const [size, unit] = bytes >= 1e9 ? [bytes / 1e9, 'gigabyte'] : [bytes / 1e6, 'megabyte'];
  return region().number(Math.ceil(size * 10) / 10, { style: 'unit', unit });
};

const meanings = wordsFor(
  'check-means',
  Object.fromEntries(
    Object.entries({ ...MEANINGS, any: ANYWHERE }).flatMap(([id, answers]) =>
      Object.entries(answers).flatMap(([why, [means, next]]) => [
        [`${id} ${why}`, means],
        ...(next ? [[`${id} ${why} next`, next]] : []),
      ]),
    ),
  ),
);
/* eslint-enable thoughtknot/words-in-a-list */

/**
 * The sentences for one line, and null for the next step when there is none. The plain page has no
 * backups, watchers or lists of its own, so from there (`isWhole` is false) the user first goes to the whole app.
 */
export function wordsOf({ id, why, at, count, year, free }, isWhole = true) {
  const own = MEANINGS[id]?.[why];
  const key = own ? `${id} ${why}` : `any ${ANYWHERE[why] ? why : 'unknown'}`;
  const answer = own ?? ANYWHERE[why] ?? ANYWHERE.unknown;
  const values = { count, when: at ? region().moment(at) : '', needs: sizeOf(year ?? 0), free: sizeOf(free ?? 0) };
  return {
    means: meanings(key, values),
    next: answer[1] ? meanings(`${key} next`, { first: isWhole ? '' : say('first') }) : null,
  };
}

const ORDER = { fix: 0, ok: 1, none: 2 };
const SIGNS = { fix: 'details', ok: 'check', none: 'dash' };

export function createCheck({ doc, api = null, callTool = null }) {
  let ui = null;
  let opener = null;

  const ask = async () => {
    if (api) return api('/api/host/check', { method: 'POST', body: {} });
    return (await callTool('thoughtknot_problem', { action: 'check' }))?.structuredContent;
  };
  const button = (label, cls, run) => {
    const b = mk(doc, 'button', cls, label);
    b.type = 'button';
    b.onclick = run;
    return b;
  };

  const drawLine = (check) => {
    const state = SIGNS[check.state] ? check.state : 'none';
    const line = mk(doc, 'li', `tk-check-line is-${state}`);
    const { means, next } = wordsOf(check, Boolean(doc.getElementById('btnBackup')));
    const words = mk(doc, 'div', 'tk-check-words');
    const head = mk(doc, 'p', 'tk-check-head');
    head.append(mk(doc, 'strong', '', say(check.id)), mk(doc, 'span', 'tk-check-state', say(state)));
    words.append(head, mk(doc, 'p', '', means));
    if (next && state === 'fix') {
      const step = mk(doc, 'p', 'tk-check-next');
      step.append(mk(doc, 'strong', '', say('next')), mk(doc, 'span', '', next));
      words.append(step);
    }
    line.append(icon(doc, SIGNS[state]), words);
    return line;
  };

  const run = async () => {
    // Off, and not disabled, so that the focus stays on it.
    if (ui.again.getAttribute('aria-disabled') === 'true') return;
    ui.again.setAttribute('aria-disabled', 'true');
    ui.said.textContent = say('busy');
    ui.list.textContent = '';
    try {
      const { checks } = await ask();
      const known = checks.filter(({ id }) => MEANINGS[id]).sort((a, b) => ORDER[a.state] - ORDER[b.state]);
      const count = known.filter(({ state }) => state === 'fix').length;
      ui.said.textContent = count > 0 ? say('bad', { count }) : say('good');
      ui.list.append(...known.map(drawLine));
    } catch (err) {
      ui.said.textContent = say('failed', { why: err.message });
    } finally {
      ui.again.removeAttribute('aria-disabled');
    }
  };

  const build = () => {
    const dialog = mk(doc, 'dialog', 'tk-palette tk-help tk-check');
    dialog.setAttribute('aria-label', say('title'));
    const close = () => dialog.close();
    const shut = button('', 'tk-palette-close', close);
    shut.setAttribute('aria-label', say('close'));
    shut.append(icon(doc, 'close'));
    const title = mk(doc, 'h2', 'tk-help-title', say('title'));
    title.tabIndex = -1;
    const said = mk(doc, 'p', 'tk-check-said');
    said.setAttribute('role', 'status');
    const list = mk(doc, 'ul', 'tk-check-list');
    const again = button(say('again'), 'tk-less-btn is-main', () => void run());
    const row = mk(doc, 'div', 'tk-help-do');
    row.append(again, button(say('close'), 'tk-less-btn', close));
    const body = mk(doc, 'div', 'tk-help-body');
    body.append(title, mk(doc, 'p', 'tk-check-hint', say('hint')), said, list, row);
    dialog.append(shut, body);
    dialog.addEventListener('click', (ev) => ev.target === dialog && close());
    // The screen under it has keys of its own, and they may not hear these.
    dialog.addEventListener('keydown', (ev) => ev.stopPropagation());
    dialog.addEventListener('close', () => opener?.isConnected && opener.focus?.());
    doc.body.append(dialog);
    ui = { dialog, title, said, list, again };
  };

  const open = () => {
    if (!ui) build();
    if (ui.dialog.open) return;
    opener = doc.activeElement;
    ui.dialog.showModal();
    ui.title.focus();
    return run();
  };

  const action = {
    id: 'app.check',
    scope: 'app',
    group: 'App',
    get label() {
      return say('title');
    },
    get words() {
      return say('search');
    },
    icon: 'check',
    run: () => void open(),
  };
  return { open, action, label: say('title') };
}
