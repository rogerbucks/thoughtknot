// The Lenses screen in Obsidian (editor spec §33, lenses_screen_opens and its kin): lenses-view.ts and lenses.ts. It
// opens full screen from the ribbon and a command, on the Now lens. It keeps up with notes as they change. It shows a
// list or a board and changes a status on its card. It opens a note on a tap and saves a lens as a note. The built plugin,
// against the stand-ins.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { build, load, settled, until } from './host/load-plugin.js';

before(() => build());

const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const FILES = {
  'Work/Late.md': `---\nstatus: doing\ndue: ${day(-2)}\n---\n# Late\n#project\n`,
  'Work/Soon.md': `---\nstatus: doing\ndue: ${day(3)}\n---\nSoon, see [[Late]]\n`,
  'Ask.md': '---\nstatus: open\n---\nWhy?\n',
  'Quiet.md': '---\nstatus: done\n---\nNothing to do.\n',
};
const view = (env) => env.app.workspace.getLeavesOfType('thoughtknot-lenses')[0]?.view;
const screen = (env) => view(env)?.contentEl;
const titles = (env) =>
  screen(env)
    .querySelectorAll('.thoughtknot-lens-card-title')
    .map((t) => t.textContent);
const open = async (env) => {
  await env.state.commands.find((c) => c.id === 'open-lenses').callback();
  await until(() => !!screen(env)?.querySelector('.thoughtknot-lenses-head'));
};

describe('the Lenses screen (lenses_screen_opens)', () => {
  // proves: lenses_screen_opens
  test('opens full screen in a tab from the ribbon and from a command, and only once', async () => {
    const env = await load({ files: FILES });
    try {
      const ribbon = env.state.ribbon.find((r) => r.title === 'Open lenses');
      assert.ok(ribbon, 'an icon in the ribbon');
      ribbon.callback();
      await until(() => !!screen(env)?.querySelector('.thoughtknot-lenses-head'));
      const leaves = env.app.workspace.getLeavesOfType('thoughtknot-lenses');
      assert.equal(leaves.length, 1);
      assert.equal(leaves[0].how, 'tab', 'a tab of the main area, full size');
      assert.equal(view(env).getDisplayText(), 'Lenses');
      await open(env);
      assert.equal(env.app.workspace.getLeavesOfType('thoughtknot-lenses').length, 1, 'the command shows the one open');
      assert.ok(!env.app.workspace.getLeavesOfType('thoughtknot-lenses')[0].view.containerEl.closest('.bases-view'));
    } finally {
      env.uninstall();
    }
  });
});

describe('the Now lens on the screen (lenses_now_home)', () => {
  // proves: lenses_now_home
  test('opens on what needs the person, says why, and sends nothing to an AI', async () => {
    const env = await load({ files: FILES });
    try {
      await open(env);
      assert.deepEqual(titles(env), ['Late', 'Soon', 'Ask']);
      const why = screen(env)
        .querySelectorAll('.thoughtknot-lens-why')
        .map((w) => w.textContent);
      assert.deepEqual(why, ['Past its due date', 'Due soon', 'Open question']);
      assert.deepEqual(env.state.requests, [], 'no request of any kind');
    } finally {
      env.uninstall();
    }
  });

  // proves: lenses_now_home
  test('the second time, a note changed since shows as changed', async () => {
    const env = await load({ files: FILES, mtimes: { 'Quiet.md': Date.now() + 60_000 } });
    try {
      env.state.local.set('thoughtknot-lenses-opened', Date.now() - 60_000);
      await open(env);
      assert.ok(titles(env).includes('Quiet'));
      assert.match(screen(env).textContent, /Changed since you last looked/);
    } finally {
      env.uninstall();
    }
  });
});

describe('the index the screen reads (lenses_index_metadata)', () => {
  // proves: lenses_index_metadata
  test('follows a note as it changes, is renamed and is deleted, reading only what changed', async () => {
    const env = await load({ files: FILES });
    try {
      await open(env);
      const reads = env.state.reads?.length ?? 0;
      await env.app.vault.create('New.md', '---\nstatus: open\n---\nNew question\n');
      await until(() => titles(env).includes('New'));
      await env.app.vault.rename(env.app.vault.getFileByPath('Ask.md'), 'Asked.md');
      await until(() => titles(env).includes('Asked') && !titles(env).includes('Ask'));
      await env.app.vault.delete(env.app.vault.getFileByPath('New.md'));
      await until(() => !titles(env).includes('New'));
      assert.equal(env.state.reads?.length ?? 0, reads, 'no note text read: the cache alone');
      view(env).leaf.detach();
      assert.equal(env.state.cacheListening(), 0, 'it stops listening once closed');
    } finally {
      env.uninstall();
    }
  });
});

describe('a list or a board (lenses_list_board)', () => {
  // proves: lenses_list_board
  test('switches the same notes from a list to a board grouped by status, then by another property', async () => {
    const env = await load({ files: FILES });
    try {
      await open(env);
      const list = titles(env);
      screen(env).querySelector('[data-view="board"]').click();
      const columns = screen(env)
        .querySelectorAll('.thoughtknot-lens-column')
        .map((c) => c.getAttribute('data-value'));
      assert.deepEqual(columns, ['doing', 'open']);
      assert.deepEqual([...titles(env)].sort(), [...list].sort(), 'the same notes');
      assert.equal(screen(env).querySelector('[data-view="board"]').getAttribute('aria-pressed'), 'true');
      const by = screen(env).querySelector('.thoughtknot-lenses-group-by');
      by.value = 'due';
      by.dispatch('change');
      assert.equal(screen(env).querySelectorAll('.thoughtknot-lens-column').length, 3, 'two due dates and none');
      screen(env).querySelector('[data-view="list"]').click();
      assert.equal(screen(env).querySelector('.thoughtknot-lens-board'), null);
    } finally {
      env.uninstall();
    }
  });
});

describe('a card (lenses_card_edit)', () => {
  // proves: lenses_card_edit
  test('changes its status in place through the front matter writer, and a tap elsewhere opens the note', async () => {
    const env = await load({ files: FILES });
    try {
      await open(env);
      const card = screen(env).querySelector('[data-path="Ask.md"]');
      const pick = card.querySelector('select');
      assert.equal(pick.getAttribute('aria-label'), 'Change status of Ask');
      pick.click();
      assert.equal(env.state.opened, undefined, 'the list opens no note');
      pick.value = 'done';
      pick.dispatch('change');
      await until(() => env.state.files.get('Ask.md').includes('status: done'));
      assert.match(env.state.files.get('Ask.md'), /^---\nstatus: done\n---\nWhy\?\n$/);
      await until(() => !titles(env).includes('Ask'), 2000);
      screen(env).querySelector('[data-path="Work/Late.md"] .thoughtknot-lens-card-title').click();
      assert.deepEqual(env.state.opened, { link: 'Work/Late.md', from: '', newLeaf: false });
    } finally {
      env.uninstall();
    }
  });
});

describe('Save lens (lenses_saved_note)', () => {
  // proves: lenses_saved_note
  test('writes a small note with the filters and view, lists it, and opens it again as saved', async () => {
    const env = await load({ files: FILES });
    try {
      await open(env);
      screen(env).querySelector('[data-view="board"]').click();
      screen(env).querySelector('.thoughtknot-lens-chip[data-kind="folder"]').click();
      [...screen(env).querySelectorAll('.thoughtknot-lens-choice')].find((b) => b.textContent === 'Work').click();
      screen(env).querySelector('.thoughtknot-lenses-save').click();
      const name = screen(env).querySelector('.thoughtknot-lenses-name');
      name.value = 'Work board';
      screen(env).querySelector('.thoughtknot-lenses-save-go').click();
      await until(() => env.state.files.has('Lenses/Work board.md'));
      assert.equal(
        env.state.files.get('Lenses/Work board.md'),
        '---\nthoughtknot: lens\nlens-view: board\nlens-group-by: status\nlens-sort: changed\nlens-folder: Work\n---\n\n' +
          'A lens saved from the Lenses screen. Open it there to see its notes.\n',
      );
      await until(() => screen(env).querySelectorAll('.thoughtknot-lenses-pick option').length === 2);
      const pick = screen(env).querySelector('.thoughtknot-lenses-pick');
      pick.value = '';
      pick.dispatch('change');
      assert.equal(screen(env).querySelector('.thoughtknot-lens-chip.is-applied'), null, 'the Now lens again');
      pick.value = 'Lenses/Work board.md';
      pick.dispatch('change');
      await settled();
      assert.deepEqual([...titles(env)].sort(), ['Late', 'Soon']);
      assert.ok(screen(env).querySelector('.thoughtknot-lens-board'), 'as a board, as saved');
      assert.match(screen(env).querySelector('.thoughtknot-lens-chip.is-applied').textContent, /Folder: Work/);
      assert.deepEqual(view(env).getState(), { lens: 'Lenses/Work board.md' });
    } finally {
      env.uninstall();
    }
  });
});
