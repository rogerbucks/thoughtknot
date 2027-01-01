// Tests for changing the Fastmail key from the MCP App (#3300).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { dispatchToolCall } from '../src/mcp-tool-dispatch.mjs';
import { THOUGHTKNOT_TOOLS } from '../src/mcp-tools-schema.mjs';
import { changeFastmailKey } from '../src/secret-prompt.mjs';

const TOOL = 'thoughtknot_change_fastmail_key';
const OLD_KEY = ['old', 'fastmail', 'value'].join('-');
const NEW_KEY = ['new', 'fastmail', 'value'].join('-');

function makeStore(t) {
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-3300-cfg-'));
  t.after(() => fs.rmSync(configDir, { recursive: true, force: true }));
  const key = Buffer.alloc(32, 9);
  const store = new AppSettingsStore({ configDir, keyProvider: { getKey: () => key, setKey: () => {} } });
  store.setSecret('fastmailToken', OLD_KEY);
  return store;
}

const answer =
  (stdout, err = null, stderr = '') =>
  (_cmd, _args, _opts, done) =>
    done(err, stdout, stderr);
const prompt = (appSettings, execFileImpl, platform = 'darwin') =>
  changeFastmailKey({ appSettings, execFileImpl, platform });

test('a new key typed in the macOS window replaces the saved one and is not on the command line', async (t) => {
  const store = makeStore(t);
  let call = null;
  const res = await prompt(store, (cmd, args, opts, done) => {
    call = { cmd, args: args.join('\n') };
    done(null, `key:${NEW_KEY}\n`, '');
  });
  assert.equal(res.state, 'saved');
  assert.equal(store.getSecret('fastmailToken'), NEW_KEY);
  assert.equal(call.cmd, 'osascript');
  assert.ok(call.args.includes('with hidden answer'));
  assert.equal(call.args.includes(OLD_KEY), false);
  assert.equal(JSON.stringify(res).includes(NEW_KEY), false);
});

test('cancel, timeout, blank and malformed answers all keep the saved key', async (t) => {
  const store = makeStore(t);
  const cancelled = answer('', new Error('exit 1'), 'execution error: User canceled. (-128)');
  assert.equal((await prompt(store, cancelled)).state, 'cancelled');
  assert.equal((await prompt(store, answer('timeout\n'))).state, 'timeout');
  assert.equal((await prompt(store, answer('key:\n'))).state, 'invalid');
  assert.equal((await prompt(store, answer('key:two words here\n'))).state, 'invalid');
  assert.equal(store.getSecret('fastmailToken'), OLD_KEY);
});

test('a failed window never leaks what was typed, and only one window opens at a time', async (t) => {
  const store = makeStore(t);
  const leaky = Object.assign(new Error(`failed ${NEW_KEY}`), { stdout: NEW_KEY });
  await assert.rejects(prompt(store, answer(NEW_KEY, leaky, 'boom')), (err) => {
    assert.equal(`${err.message}${JSON.stringify(err)}`.includes(NEW_KEY), false);
    return err.code === 'unavailable';
  });
  let finish = null;
  const first = prompt(store, (_c, _a, _o, done) => (finish = done));
  await assert.rejects(prompt(store, answer('timeout')), { code: 'conflict' });
  finish(null, 'timeout\n', '');
  await first;
  await assert.rejects(prompt(store, answer('timeout'), 'linux'), { code: 'unavailable' });
  assert.equal(store.getSecret('fastmailToken'), OLD_KEY);
});

test('the MCP tool is app-only, ignores a key passed as an argument, and never returns the key', async (t) => {
  const store = makeStore(t);
  const spoof = ['spoofed', 'key', 'value'].join('-');
  const secretPrompt = { platform: 'darwin', execFileImpl: answer(`key:${NEW_KEY}\n`) };
  const res = await dispatchToolCall(
    1,
    TOOL,
    { key: spoof, token: spoof },
    { appSettings: store, secretPrompt, isAppWindow: true },
  );
  assert.equal(res.result.structuredContent.ok, true);
  assert.equal(store.getSecret('fastmailToken'), NEW_KEY);
  assert.equal(JSON.stringify(res).includes(NEW_KEY), false);

  const tool = THOUGHTKNOT_TOOLS.find((x) => x.name === TOOL);
  assert.deepEqual(tool._meta.ui.visibility, ['app']);
  assert.deepEqual(tool.inputSchema.properties, {});
  assert.ok(buildMcpAppHtml().includes(TOOL));
});

test('an assistant that calls the tool is refused, and no window opens', async (t) => {
  const store = makeStore(t);
  let opened = 0;
  const secretPrompt = {
    platform: 'darwin',
    execFileImpl: (_cmd, _args, _opts, done) => {
      opened += 1;
      done(null, `key:${NEW_KEY}\n`, '');
    },
  };
  const res = await dispatchToolCall(1, TOOL, {}, { appSettings: store, secretPrompt });
  assert.equal(res.result.isError, true);
  assert.match(JSON.stringify(res), /Only the user can change this key/);
  assert.equal(opened, 0);
  assert.equal(store.getSecret('fastmailToken'), OLD_KEY);
});

test('a test run never opens the real window, also when nothing stands in for it', async (t) => {
  const store = makeStore(t);
  // A stand-in on the PATH, so that this test can't open the window on a Mac either if the guard breaks.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-key-bin-'));
  const before = process.env.PATH;
  t.after(() => {
    process.env.PATH = before;
    fs.rmSync(bin, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(bin, 'osascript'), `#!/bin/sh\necho "key:${NEW_KEY}"\n`, { mode: 0o755 });
  process.env.PATH = bin;
  const asUser = { appSettings: store, isAppWindow: true, secretPrompt: { platform: 'darwin' } };
  const res = await dispatchToolCall(1, TOOL, {}, asUser);
  assert.equal(res.result.isError, true);
  assert.match(JSON.stringify(res), /A test run never opens the key window/);
  assert.equal(store.getSecret('fastmailToken'), OLD_KEY);
});
