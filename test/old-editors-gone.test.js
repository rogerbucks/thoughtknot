// The old editors stay retired (editor spec ES§13, old_editors_retired). Roger retired them on 25 Dec 2026.
// They were the Obsidian plugin, the VS Code extension, the Claude Code editor and the Cowork skill. Sync, web, sharing
// and the old desktop and phone app went too. Nothing of them may come back by a merge, and nothing left may import, build or publish them.
// Several fixed security risks lived in that code alone (quality/risks.json), so this test is what keeps them out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, read, readJSON } from './repository/repo.js';

const NAMES = ['app', 'boundary', 'claude-code', 'cowork', 'obsidian', 'sync', 'vscode', 'web'];
const FOLDERS = [...NAMES.map((n) => `packages/${n}`), 'packages/core/src/display'];
const WORKFLOWS = ['desktop-app.yml', 'mobile-app.yml'];

const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 })
  .split('\n')
  .filter((f) => f && existsSync(join(ROOT, f)));

test('no file of the old editors is in the repository', () => {
  const back = tracked.filter((f) => FOLDERS.some((d) => f.startsWith(`${d}/`)));
  assert.deepEqual(back, []);
});

test('the two workflows that built the old app are gone, and no workflow calls them', () => {
  const flows = tracked.filter((f) => /^\.github\/workflows\/.*\.ya?ml$/.test(f));
  assert.ok(flows.length > 5, 'the control: the workflows are read');
  for (const f of flows) {
    assert.ok(!WORKFLOWS.includes(f.split('/').at(-1)), f);
    for (const w of WORKFLOWS) assert.ok(!read(f).includes(w), `${f} names ${w}`);
  }
});

test('no code left imports one of the old packages, and none is installed as a workspace', () => {
  const old = new RegExp(`['"]@thoughtknot/(?:${NAMES.join('|')}|core/display)(?:/[^'"]*)?['"]`);
  const code = tracked.filter(
    (f) => /^(packages|scripts|examples)\/.*\.(ts|js|mjs|json)$/.test(f) && !/fixtures/.test(f),
  );
  assert.ok(code.length > 500, 'the control: the code is read');
  assert.deepEqual(
    code.filter((f) => old.test(read(f))),
    [],
  );
  const installed = Object.keys(readJSON('package-lock.json').packages);
  for (const n of NAMES) assert.ok(!installed.includes(`packages/${n}`), n);
});
