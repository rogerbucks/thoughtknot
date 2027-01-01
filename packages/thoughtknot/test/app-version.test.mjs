import fs from 'node:fs';
// The flag that says TEST at the top of every screen, and the card "Version" in Settings (#3827).
import assert from 'node:assert/strict';
import test from 'node:test';
import { serveStaticOrStudio } from '../src/server-static.mjs';
import { flagOf, showVersion, versionCard } from '../web/app-version.js';
import { makeFakeDoc } from './fake-dom.mjs';

test('only a copy that is not for real notes has a flag at the top, and TEST names its ship', () => {
  assert.equal(flagOf({ mode: 'test', ship: 4, version: '1.0.0' }), 'TEST · Ship 4');
  assert.equal(flagOf({ mode: 'test', ship: null, version: '1.0.0' }), 'TEST');
  assert.equal(flagOf({ mode: 'dev', version: '1.0.0' }), 'v1.0.0 · dev');
  assert.equal(flagOf({ mode: 'release', ship: 4, version: '1.0.0' }), '');
});

test('the card in Settings fills in when the app has said which version it is', () => {
  const doc = makeFakeDoc();
  const [, which, more] = versionCard(doc).children;
  assert.match(more.textContent, /Sign in/);
  const flag = doc.createElement('span');
  showVersion(flag, { mode: 'test', ship: 4, version: '1.0.0', commit: '1633403f46baeac6' });
  assert.equal(which.textContent, 'Ship 4 · v1.0.0');
  assert.match(more.textContent, /TEST copy, with sample notes.* Commit 1633403f4$/);
  assert.deepEqual([flag.hidden, flag.textContent], [false, 'TEST · Ship 4']);
  showVersion(flag, { mode: 'release', ship: null, version: '1.0.0', commit: null });
  assert.deepEqual([flag.hidden, which.textContent, more.textContent], [true, 'v1.0.0', '']);
  showVersion(flag, null);
  assert.equal(which.textContent, 'v1.0.0', 'an answer without a version changes nothing');
});

test('a test copy says TEST before anybody has signed in, on both pages, and the real app never does', (t) => {
  const before = process.env.THOUGHTKNOT_TEST_COPY;
  t.after(() => {
    if (before === undefined) delete process.env.THOUGHTKNOT_TEST_COPY;
    else process.env.THOUGHTKNOT_TEST_COPY = before;
  });
  const page = (at) => {
    let html = '';
    serveStaticOrStudio('GET', at, { writeHead() {}, end: (body) => (html = String(body)) });
    return html;
  };
  const flag = /<span [^>]*id="app-?version-?badge"[^>]*>TEST<\/span>/i;
  for (const at of ['/', '/app']) {
    process.env.THOUGHTKNOT_TEST_COPY = '1';
    assert.match(page(at), /<title>TEST · ThoughtKnot<\/title>/);
    assert.match(flag.exec(page(at))[0], /tk-test-flag/);
    assert.doesNotMatch(flag.exec(page(at))[0], / hidden/);
    delete process.env.THOUGHTKNOT_TEST_COPY;
    assert.match(page(at), /<title>ThoughtKnot<\/title>/);
    assert.doesNotMatch(page(at), flag);
  }
});

test('the tools of the canvas are put away on the screens that cover it', () => {
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../web/styles.css', import.meta.url), 'utf8');
  assert.match(app, /toggle\('is-off-canvas', isPub \|\| isResearch \|\| isReview\)/);
  const rule = /\.is-off-canvas\s+\.canvas-toolbar[^{]*\{\s*display: none;/.exec(css)[0];
  for (const id of ['tool-ink', 'tool-select', 'tool-note', 'tool-connect', 'btn-delete-selected'])
    assert.ok(rule.includes(`#${id}`), id);
  assert.ok(!rule.includes('#btn-undo'));
});
