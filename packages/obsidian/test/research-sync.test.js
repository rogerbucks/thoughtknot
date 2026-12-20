// Bring in notes from the ThoughtKnot research app (research spec 19). The app saves a workspace as a zip of notes. The
// command puts each in the vault's ThoughtKnot folder. It never writes over a note the person edited, nor outside that
// folder, nor from a zip the app did not write. The zips here are made by the app's own core file.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, load, root, until } from './host/load-plugin.js';

before(() => build());

const core = new Function(
  `${readFileSync(`${root}packages/research/src/js/80-vault-core.js`, 'utf8')}; return { vtNote, vtZip };`,
)();
const DIR = 'ThoughtKnot/Security/Terms/';
const note = (id, name, definition) => core.vtNote({ name, kind: 'term', definition }, { id, ws: 't1', links: [] });
const zipOf = (files) => core.vtZip(Object.entries(files).map(([path, text]) => ({ path, text })));
const button = (m, text) => m.contentEl.querySelectorAll('button').find((b) => b.textContent.includes(text));

/** Runs the command on the vault's one zip and presses Bring in; gives the notice it says. */
async function bringIn(env) {
  await env.state.commands.find((c) => c.id === 'bring-in-research-notes').callback();
  const m = env.state.modals.at(-1);
  const said = env.state.notices.length;
  button(m, 'Bring in').click();
  await until(() => env.state.notices.length > said);
  return env.state.notices.at(-1);
}

describe('Bring in notes from the research app', () => {
  // proves: research_app_obsidian_plugin
  test('new notes are written, unedited ones replaced, and a note the person edited is kept', async () => {
    const was = note('i2', 'Access', 'Old wording.');
    const edited = note('i3', 'Audit', 'From the app.').replace('From the app.', 'My own wording.');
    const zip = zipOf({
      [`${DIR}Least privilege.md`]: note('i1', 'Least privilege', 'Only what is needed.'),
      [`${DIR}Access.md`]: note('i2', 'Access', 'New wording.'),
      [`${DIR}Audit.md`]: note('i3', 'Audit', 'The app changed this.'),
      'ThoughtKnot/Security/Security board.md': '---\ntk-workspace: "Security"\n---\n# Security\n',
    });
    const env = await load({
      files: {
        'Downloads/Security - Obsidian.zip': zip,
        [`${DIR}Access.md`]: was,
        [`${DIR}Audit.md`]: edited,
        'ThoughtKnot/Security/Security board.md': '---\ntk-workspace: "Security"\n---\n# Old\n',
      },
    });
    try {
      const said = await bringIn(env);
      assert.match(said, /1 new, 2 updated, 0 the same, 1 kept with your edits/);
      assert.match(env.state.files.get(`${DIR}Least privilege.md`), /Only what is needed\./);
      assert.match(env.state.files.get(`${DIR}Access.md`), /New wording\./, 'an unedited note takes the app version');
      assert.equal(env.state.files.get(`${DIR}Audit.md`), edited, 'the edited note stays as the person left it');
      assert.match(
        env.state.files.get('ThoughtKnot/Security/Security board.md'),
        /# Security/,
        'the board note is made',
      );
      assert.match(await bringIn(env), /0 new, 0 updated, 3 the same, 1 kept/, 'a second run changes nothing');
    } finally {
      env.uninstall();
    }
  });

  // proves: research_app_obsidian_plugin
  test('a zip with a file outside the ThoughtKnot folder, or one the app did not write, writes nothing', async () => {
    const outside = zipOf({ [`${DIR}A.md`]: note('i1', 'A', 'x'), '.obsidian/plugins/x/main.js': 'bad()' });
    const damaged = zipOf({ [`${DIR}B.md`]: note('i2', 'B', 'y') });
    damaged[40] ^= 0xff;
    for (const [bytes, why] of [
      [outside, /outside the ThoughtKnot folder/],
      [damaged, /damaged/],
    ]) {
      const env = await load({ files: { 'app.zip': bytes } });
      try {
        assert.match(await bringIn(env), why);
        assert.deepEqual(
          [...env.state.files.keys()].filter((p) => p.startsWith('ThoughtKnot/') || p.startsWith('.obsidian/')),
          [],
        );
      } finally {
        env.uninstall();
      }
    }
  });

  // proves: research_app_obsidian_plugin
  test('with no zip in the vault, the command says so and opens nothing', async () => {
    const env = await load({ files: { 'Note.md': '# Note\n' } });
    try {
      await env.state.commands.find((c) => c.id === 'bring-in-research-notes').callback();
      assert.match(env.state.notices.at(-1), /No zip is in this vault/);
      assert.equal(env.state.modals.length, 0);
    } finally {
      env.uninstall();
    }
  });
});
