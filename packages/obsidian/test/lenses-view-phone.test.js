// The Lenses screen on a phone (editor spec §33, lenses_phone_first): lenses-view.ts and its styles. Every target is
// at least 44px, nothing scrolls sideways in Obsidian's narrow phone pane, and the words are plain, in sentence case.
// A desktop gets the same screen. The built plugin, against the stand-ins, and styles.css as written.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { build, load, until } from './host/load-plugin.js';
import { read } from '../../../test/repository/repo.js';

before(() => build());

const FILES = { 'Ask.md': '---\nstatus: open\n---\nA question with a very long name that runs on and on\n' };
const screen = (env) => env.app.workspace.getLeavesOfType('thoughtknot-lenses')[0]?.view?.contentEl;
const open = async (options) => {
  const env = await load({ files: FILES, ...options });
  await env.state.commands.find((c) => c.id === 'open-lenses').callback();
  await until(() => !!screen(env)?.querySelector('.thoughtknot-lens-card'));
  return env;
};
/** The declarations of the rule whose selector list holds `selector`, from styles.css. */
const rule = (css, selector) => {
  const at = css.indexOf(`${selector} {`) >= 0 ? css.indexOf(`${selector} {`) : css.indexOf(`${selector},`);
  assert.ok(at >= 0, `styles.css styles ${selector}`);
  return css.slice(css.indexOf('{', at), css.indexOf('}', at));
};

describe('the Lenses screen on a phone (lenses_phone_first)', () => {
  // proves: lenses_phone_first
  test('every button, list and field is at least 44px, and nothing scrolls sideways', () => {
    const css = read('styles.css');
    for (const s of ['.thoughtknot-lenses button', '.thoughtknot-lenses select', '.thoughtknot-lenses input'])
      assert.match(rule(css, s), /min-height: 44px;[\s\S]*min-width: 44px;/, s);
    assert.match(rule(css, '.thoughtknot-lens-card'), /min-height: 44px;/);
    assert.match(rule(css, '.thoughtknot-lenses'), /overflow-x: hidden;/);
    assert.match(rule(css, '.thoughtknot-lens-card-title'), /overflow-wrap: anywhere;/, 'a long name wraps');
    assert.match(rule(css, '.thoughtknot-lens-board'), /minmax\(min\(100%/, 'a board column never wider than the pane');
    assert.match(rule(css, '.thoughtknot-lenses-foot'), /position: sticky;[\s\S]*bottom: 0;/, 'chips in thumb reach');
  });

  // proves: lenses_phone_first
  test('on a phone the screen says so, and a desktop has the same parts', async () => {
    const phone = await open({ mobile: true, width: 375 });
    const parts = (env) =>
      ['.thoughtknot-lenses-head', '.thoughtknot-lens-card', '.thoughtknot-lens-chips'].map(
        (s) => !!screen(env).querySelector(s),
      );
    try {
      assert.ok(screen(phone).classList.contains('is-phone'));
      assert.deepEqual(parts(phone), [true, true, true]);
    } finally {
      phone.uninstall();
    }
    const desk = await open({ width: 1200 });
    try {
      assert.ok(!screen(desk).classList.contains('is-phone'));
      assert.deepEqual(parts(desk), [true, true, true]);
    } finally {
      desk.uninstall();
    }
  });

  // proves: lenses_phone_first
  test('its words are plain and in sentence case', async () => {
    const env = await open({ mobile: true, width: 375 });
    try {
      const said = screen(env)
        .querySelectorAll('button, option, .thoughtknot-lens-why')
        .map((b) => b.textContent.replace(/^\+ /, ''))
        .filter((t) => /^[A-Z]/.test(t));
      assert.ok(said.length >= 6, said.join(' | '));
      for (const t of said) assert.doesNotMatch(t, /\s[A-Z][a-z]/, `sentence case: ${t}`);
    } finally {
      env.uninstall();
    }
  });
});
