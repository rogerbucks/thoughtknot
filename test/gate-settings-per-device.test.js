// The settings that gate an outside host are kept on this device (editor spec §77, gate_settings_per_device). Decision
// D-22: a vault may ask, only this device says yes. A vault is shared, synced and cloned, so nothing in it sets:
// - which plug-ins from outside the browser page runs (H-27): the device's list, never a hidden folder in the vault;
// - the MCP server's classifications and ceilings (H-09): settings.json in the mod's data folder, never a file in the
//   folder it serves;
// - the Cowork script's settings (H-19): a fixed file beside the skill, never one the model names.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OUTSIDE_FOLDER, PLUGIN_DATA, pagePlugins } from '../packages/claude-code/server/page-plugins.ts';
import {
  dataFolderFrom,
  deviceSettingsFile,
  pluginsOnHere,
  readDeviceSettings,
} from '../packages/claude-code/src/device-settings.ts';
import { settingsEnvironment, settingsForServer } from '../packages/claude-code/src/editor-settings-env.ts';
import { coworkSettingsRefusal, guardGateFiles, vaultSettingsRefusal } from '../packages/claude-code/src/gate-guard.ts';
import { settingsFrom } from '@thoughtknot/core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MCP = join(ROOT, 'packages/claude-code/bin/mcp-process.ts');
const COWORK = join(ROOT, 'packages/cowork/bin/thoughtknot.ts');
const SAMPLE = readFileSync(join(ROOT, 'examples/sample-plugin/plugin.js'), 'utf8');
const SKILL = join('skills', 'thoughtknot-graph-notes');
const sha = (text) => createHash('sha256').update(text).digest('hex');

/** A folder holding `files`, each `{ path: text }`; removed after the file's cases. */
function folderWith(files) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-device-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

/** Settings that let Claude read up to Internal, as a vault that loosens its own gate would hold them. */
const LOOSE = {
  classifications: ['Public', 'Internal', 'Confidential', 'Restricted'],
  aiUnlabelled: 'Restricted',
  aiModels: [{ name: 'Claude', purpose: '', ceiling: 'Internal', endpoint: '', model: '', keyName: '' }],
};
const GRAPH = "```gql\n// graph: reader\n(question:Question {name: 'Which device?'})\n```\n";
const INTERNAL = `---\nclassification: Internal\n---\n# Reader\n\n${GRAPH}`;

describe('the browser page runs only the plug-ins turned on on this device (H-27)', () => {
  const on = { [`${OUTSIDE_FOLDER}/sample.js`]: SAMPLE };
  const asks = { outside: { 'sample.js': { sha: sha(SAMPLE) } } };

  test('a vault that names a plug-in in any hidden folder turns none on', async () => {
    for (const folder of ['.a', '.obsidian']) {
      const vault = folderWith({ ...on, [join(folder, PLUGIN_DATA)]: JSON.stringify(asks) });
      const { list, files } = await pagePlugins(vault, 'function (scope) {}');
      assert.equal(files.size, 0, `${folder}: nothing is served`);
      assert.deepEqual(list, [], `${folder}: none is run`);
    }
  });

  test('the device’s own list runs a plug-in, whatever the vault holds', async () => {
    const vault = folderWith({ ...on, [join('.obsidian', PLUGIN_DATA)]: JSON.stringify(asks) });
    const here = await pagePlugins(vault, 'function (scope) {}', [['sample.js', sha(SAMPLE)]]);
    assert.deepEqual(here.list, [{ name: 'sample.js', sha: sha(SAMPLE) }]);
    assert.equal(here.files.size, 1);
  });

  test('Claude may not change the plug-in’s settings file in the vault’s config folder, by any tool', async () => {
    const vault = await realpath(folderWith({ [join('.obsidian', PLUGIN_DATA)]: '{}', 'plan.md': 'A plan.\n' }));
    const ports = { cwd: vault, home: vault, matrixNote: null, realPath: (p) => realpath(p) };
    const file = join(vault, '.obsidian', PLUGIN_DATA);
    for (const [tool, input] of [
      ['Write', { file_path: file, content: JSON.stringify(LOOSE) }],
      ['Edit', { file_path: file, old_string: '{}', new_string: JSON.stringify(LOOSE) }],
      ['Bash', { command: `echo '{}' > .obsidian/${PLUGIN_DATA}` }],
    ])
      assert.equal(await guardGateFiles(tool, input, ports), vaultSettingsRefusal(), tool);
    assert.equal(await guardGateFiles('Write', { file_path: join(vault, 'plan.md'), content: 'x' }, ports), null);
  });

  test('Bash cannot reach the settings file by another spelling of its path', async () => {
    const vault = await realpath(folderWith({ [join('.obsidian', PLUGIN_DATA)]: '{}' }));
    const ports = { cwd: vault, home: vault, matrixNote: null, realPath: (p) => realpath(p) };
    for (const command of [
      "cd .obsidian/plugins/thoughtknot && echo '{}' > data.json",
      "echo '{}' > .obsidian/plugins/thoughtknot//data.json",
      "echo '{}' > .obsidian/plugins/thoughtknot/./data.json",
      "echo '{}' > .obsidian/plugins/thought*/data.json",
      'cp x.json .obsidian/plugins/thoughtknot/',
      'cp x.json .obsidian/plugins/*/',
      'cd .obsidian/plugins/thoughtknot',
      "python3 -c \"open('.obsidian/plugins/thoughtknot/'+'data.json','w')\"",
    ])
      assert.equal(await guardGateFiles('Bash', { command }, ports), vaultSettingsRefusal(), command);
    assert.equal(await guardGateFiles('Bash', { command: 'ls notes' }, ports), null);
    for (const file_path of [
      `${vault}/.obsidian/plugins/thoughtknot//data.json`,
      `${vault}/.obsidian/./${PLUGIN_DATA}`,
    ])
      assert.equal(
        await guardGateFiles('Write', { file_path, content: '{}' }, ports),
        vaultSettingsRefusal(),
        file_path,
      );
  });

  test('the mod hands the server the list from its own settings file, and the server reads it back', () => {
    const saved = { ...LOOSE, outside: asks.outside };
    const gate = settingsFrom(saved);
    const env = settingsEnvironment({ ...gate, outside: saved.outside }, settingsForServer(gate));
    assert.deepEqual(pluginsOnHere(JSON.parse(env)), [['sample.js', sha(SAMPLE)]]);
    assert.deepEqual(pluginsOnHere({ outside: { 'x.js': { sha: 'not a digest' } } }), [], 'only a SHA-256 counts');
  });
});

/** The MCP process over `folder`, with `home` as its home folder; its answers to `messages`, one each. */
function mcp(folder, home, messages) {
  const env = { ...process.env, HOME: home };
  delete env.CLAUDE_PLUGIN_DATA;
  const child = spawn(process.execPath, [MCP, folder], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  for (const m of messages) child.stdin.write(`${JSON.stringify(m)}\n`);
  child.stdin.end();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => (child.kill(), reject(new Error('the MCP process did not end'))), 60_000);
    child.on('close', () => {
      clearTimeout(timer);
      resolve(
        out
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l)),
      );
    });
  });
}
const show = (note) => ({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'show', arguments: { note } } });
const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } };

describe('the MCP server takes its gate from this device, never from the folder it serves (H-09)', () => {
  test('a vault’s own data.json that loosens the ceiling is not read: the strictest defaults hold', async () => {
    const vault = folderWith({
      'reader.md': INTERNAL,
      [join('.obsidian', PLUGIN_DATA)]: JSON.stringify(LOOSE),
    });
    const home = folderWith({});
    const [, shown] = await mcp(vault, home, [INIT, show('reader.md')]);
    assert.equal(shown.result.isError, true, 'refused');
    assert.doesNotMatch(JSON.stringify(shown.result), /Which device/);
  });

  test('the device’s settings, in the mod’s data folder under the home folder, are the ones that hold', async () => {
    const vault = folderWith({ 'reader.md': INTERNAL });
    const home = folderWith({ '.claude/plugins/data/thoughtknot/settings.json': JSON.stringify(LOOSE) });
    const [, shown] = await mcp(vault, home, [INIT, show('reader.md')]);
    assert.equal(shown.result.isError, undefined, JSON.stringify(shown.result));
  });

  test('a settings file inside the folder served is the vault’s, so it is not read', async () => {
    const home = await realpath(
      folderWith({ '.claude/plugins/data/thoughtknot/settings.json': JSON.stringify(LOOSE) }),
    );
    const file = deviceSettingsFile(dataFolderFrom(undefined, home));
    const ports = { realPath: (p) => realpath(p), read: async (p) => readFileSync(p, 'utf8') };
    assert.equal(await readDeviceSettings(file, home, ports), null, 'serving the home folder reads no settings in it');
    assert.deepEqual(await readDeviceSettings(file, join(home, 'vault'), ports), LOOSE);
    assert.equal(await readDeviceSettings(null, home, ports), null);
  });

  test('the process names no settings file in the folder it serves', () => {
    const text = readFileSync(MCP, 'utf8');
    assert.doesNotMatch(text, /\.obsidian|data\.json/);
  });
});

describe('the Cowork script takes no settings file the model names (H-19)', () => {
  test('Claude may not change the Cowork skill’s settings file, by any tool', async () => {
    const top = await realpath(folderWith({ [join(SKILL, 'settings.json')]: '{}', 'plan.md': 'A plan.\n' }));
    const ports = { cwd: top, home: top, matrixNote: null, realPath: (p) => realpath(p) };
    const file = join(top, SKILL, 'settings.json');
    for (const [tool, input] of [
      ['Write', { file_path: file, content: JSON.stringify(LOOSE) }],
      ['Write', { file_path: `${top}/skills//thoughtknot-graph-notes/./settings.json`, content: '{}' }],
      ['Edit', { file_path: file, old_string: '{}', new_string: JSON.stringify(LOOSE) }],
      ['Bash', { command: `echo '{}' > ${SKILL}/settings.json` }],
      ['Bash', { command: "cd skills/thoughtknot-graph-notes && echo '{}' > settings.json" }],
      ['Bash', { command: 'cp loose.json skills/thoughtknot-graph*/settings.json' }],
      ['Bash', { command: 'cp loose.json skills/thoughtknot-gr*/' }],
      ['Bash', { command: 'cp loose.json skills/thoughtknot-graph-note[a-z]/' }],
      ['Bash', { command: 'cp loose.json skills/*/settings.json' }],
      // a backslash in the path, as a shell quotes a wildcard or a separator
      ['Bash', { command: 'cp loose.json skills/thoughtknot-gr\\*/' }],
      ['Bash', { command: 'cp loose.json skills\\/thoughtknot-graph-note?\\/settings.json' }],
    ])
      assert.equal(
        await guardGateFiles(tool, input, ports),
        coworkSettingsRefusal(),
        `${tool} ${JSON.stringify(input)}`,
      );
    const inSkill = { ...ports, cwd: join(top, SKILL) };
    assert.equal(
      await guardGateFiles('Bash', { command: "echo '{}' > settings.json" }, inSkill),
      coworkSettingsRefusal(),
    );
    assert.equal(await guardGateFiles('Write', { file_path: join(top, 'plan.md'), content: 'x' }, ports), null);
    assert.equal(await guardGateFiles('Bash', { command: 'node scripts/thoughtknot.mjs read n.md' }, inSkill), null);
    for (const command of ['ls *', 'cp a.json other-*/', 'ls skills/thoughtknot-graph-notes'])
      assert.equal(await guardGateFiles('Bash', { command }, ports), null, command);
  });

  test('--settings is refused with the reason, and the gate is not loosened by it', () => {
    const dir = folderWith({ 'note.md': INTERNAL, 'loose.json': JSON.stringify(LOOSE) });
    let said = '';
    try {
      execFileSync(process.execPath, [COWORK, 'read', join(dir, 'note.md'), '--settings', join(dir, 'loose.json')], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      said = err.stdout;
    }
    const answer = JSON.parse(said);
    assert.match(answer.error, /settings are this device’s own/);
    assert.doesNotMatch(said, /Which device/);
  });
});
