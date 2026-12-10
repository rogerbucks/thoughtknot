// The filter chips of the Lenses screen (editor spec §33, lenses_filter_chips): lens-chips.ts. At the bottom, a chip
// adds a tag, a folder or one property's value. An applied filter is a chip that removes it. A chip opens a sheet from
// the bottom on a phone and a popover on a desktop. The built plugin, against the stand-ins.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { build, load, until } from './host/load-plugin.js';

before(() => build());

const FILES = {
  'Work/A.md': '---\nstatus: open\nowner: Sam\n---\n#project\n',
  'Work/B.md': '---\nstatus: open\nowner: Kim\n---\nB\n',
  'Home/C.md': '---\nstatus: open\n---\n#project\n',
};
const screen = (env) => env.app.workspace.getLeavesOfType('thoughtknot-lenses')[0]?.view?.contentEl;
const titles = (env) =>
  screen(env)
    .querySelectorAll('.thoughtknot-lens-card-title')
    .map((t) => t.textContent);
const choose = (env, text) =>
  [...screen(env).querySelectorAll('.thoughtknot-lens-choice')].find((b) => b.textContent === text).click();
const open = async (options) => {
  const env = await load({ files: FILES, ...options });
  await env.state.commands.find((c) => c.id === 'open-lenses').callback();
  await until(() => !!screen(env)?.querySelector('.thoughtknot-lens-chips'));
  return env;
};

describe('the filter chips (lenses_filter_chips)', () => {
  // proves: lenses_filter_chips
  test('sit at the bottom, add a tag, a folder and a property’s value, and each applied one is removed by its chip', async () => {
    const env = await open();
    try {
      assert.ok(screen(env).children.at(-1).classList.contains('thoughtknot-lenses-foot'), 'the chips come last');
      const kinds = screen(env)
        .querySelectorAll('.thoughtknot-lens-chip.is-add')
        .map((c) => c.textContent);
      assert.deepEqual(kinds, ['+ Tag', '+ Folder', '+ Property']);
      screen(env).querySelector('.thoughtknot-lens-chip[data-kind="tag"]').click();
      choose(env, 'project');
      assert.deepEqual(titles(env).sort(), ['A', 'C']);
      screen(env).querySelector('.thoughtknot-lens-chip[data-kind="property"]').click();
      choose(env, 'owner');
      choose(env, 'Sam');
      assert.deepEqual(titles(env), ['A']);
      const applied = screen(env)
        .querySelectorAll('.thoughtknot-lens-chip.is-applied')
        .map((c) => c.querySelector('.thoughtknot-lens-chip-label').textContent);
      assert.deepEqual(applied, ['Tag: project', 'owner: Sam']);
      const off = screen(env).querySelector('.thoughtknot-lens-chip[data-kind="tag"] .thoughtknot-lens-chip-remove');
      assert.equal(off.getAttribute('aria-label'), 'Remove Tag: project');
      off.click();
      assert.deepEqual(titles(env), ['A'], 'the owner filter still holds');
      screen(env).querySelector('.thoughtknot-lens-chip[data-kind="folder"]').click();
      choose(env, 'Work');
      assert.equal(screen(env).querySelectorAll('.thoughtknot-lens-chip.is-applied').length, 2);
    } finally {
      env.uninstall();
    }
  });

  // proves: lenses_filter_chips
  test('a chip opens a popover on a desktop, which Escape puts away with nothing changed', async () => {
    const env = await open();
    try {
      screen(env).querySelector('.thoughtknot-lens-chip[data-kind="folder"]').click();
      const pop = screen(env).querySelector('.thoughtknot-lens-chooser');
      assert.ok(pop.classList.contains('thoughtknot-lens-popover'));
      assert.equal(pop.getAttribute('role'), 'dialog');
      assert.equal(pop.getAttribute('aria-label'), 'Pick a folder');
      pop.dispatch('keydown', { key: 'Escape' });
      assert.equal(screen(env).querySelector('.thoughtknot-lens-chooser'), null);
      assert.equal(titles(env).length, 3, 'nothing filtered');
    } finally {
      env.uninstall();
    }
  });

  // proves: lenses_filter_chips
  test('on a phone a chip opens a sheet from the bottom, with Close', async () => {
    const env = await open({ mobile: true, width: 375 });
    try {
      screen(env).querySelector('.thoughtknot-lens-chip[data-kind="tag"]').click();
      const sheet = screen(env).querySelector('.thoughtknot-lens-chooser');
      assert.ok(sheet.classList.contains('thoughtknot-lens-sheet'));
      sheet.querySelector('.thoughtknot-lens-close').click();
      assert.equal(screen(env).querySelector('.thoughtknot-lens-chooser'), null);
    } finally {
      env.uninstall();
    }
  });
});
