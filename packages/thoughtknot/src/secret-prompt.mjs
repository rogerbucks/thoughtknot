// App-only "Change key" flow for the Fastmail token.
// The local MCP process opens a native macOS window with hidden entry and seals the answer straight into
// secrets.sealed.json. The tool takes no key argument and never returns, logs or echoes the key.
// A key is only ever asked for after the user presses Add key or Change key in Settings. So an assistant is refused,
// and a test run can't open the real window.
import { execFile } from 'node:child_process';
import { Refusal } from './schema.mjs';
import { savingSettings } from './settings-log.mjs';

export const CHANGE_FASTMAIL_KEY_TOOL = 'thoughtknot_change_fastmail_key';

// Shorter than the usual 60-second MCP request limit, so the app always hears the outcome.
const PROMPT_SECONDS = 50;
const KEY_RE = /^[\x21-\x7e]{8,512}$/;

const PROMPT_SCRIPT = [
  'activate',
  `set r to display dialog "Paste the new Fastmail API token. It is encrypted on this Mac and never sent to AI." & return & return & "You see this because Add key or Change key was pressed in ThoughtKnot Settings. If that was not you, press Cancel." & return & return & "This window closes after ${PROMPT_SECONDS} seconds." with title "ThoughtKnot: change Fastmail key" default answer "" with hidden answer buttons {"Cancel", "Save"} default button "Save" cancel button "Cancel" giving up after ${PROMPT_SECONDS}`,
  'if gave up of r then return "timeout"',
  'return "key:" & text returned of r',
];

let promptOpen = false;

function runPrompt(execFileImpl) {
  return new Promise((resolve, reject) => {
    execFileImpl(
      'osascript',
      PROMPT_SCRIPT.flatMap((line) => ['-e', line]),
      { encoding: 'utf8', timeout: (PROMPT_SECONDS + 5) * 1000 },
      (err, stdout, stderr) => {
        if (!err) resolve(String(stdout || '').replace(/\r?\n$/, ''));
        else if (/-128\b/.test(String(stderr || ''))) resolve('cancelled');
        // Never forward the child-process error: it carries the captured output.
        else
          reject(new Refusal('unavailable', 'The macOS key window could not be opened. Your saved key is unchanged.'));
      },
    );
  });
}

export async function changeFastmailKey({
  appSettings,
  studioDb = null,
  execFileImpl = execFile,
  platform = process.platform,
} = {}) {
  if (!appSettings) throw new Refusal('unavailable', 'App settings store is not configured.');
  // Node sets this in every test file, and what a test starts gets it too.
  if (execFileImpl === execFile && process.env.NODE_TEST_CONTEXT) {
    throw new Refusal('unavailable', 'A test run never opens the key window.');
  }
  if (platform !== 'darwin') {
    throw new Refusal('unavailable', 'Changing the Fastmail key here needs macOS. Your saved key is unchanged.');
  }
  if (appSettings.listSecretStatus().locked) {
    throw new Refusal('locked', 'Saved keys are locked because the master key is unavailable in Keychain.');
  }
  if (promptOpen) throw new Refusal('conflict', 'The Fastmail key window is already open on your Mac.');
  promptOpen = true;
  try {
    const answer = await runPrompt(execFileImpl);
    if (answer === 'cancelled') {
      return { ok: false, state: 'cancelled', message: 'Cancelled. Your saved Fastmail key is unchanged.' };
    }
    if (!answer.startsWith('key:')) {
      return {
        ok: false,
        state: 'timeout',
        message: 'The key window timed out. Your saved Fastmail key is unchanged.',
      };
    }
    const key = answer.slice('key:'.length).trim();
    if (!KEY_RE.test(key)) {
      return {
        ok: false,
        state: 'invalid',
        message: 'That does not look like a Fastmail token. Your saved Fastmail key is unchanged.',
      };
    }
    savingSettings(
      studioDb,
      { group: 'app', read: () => ({}), keys: ({ isFailed }) => (isFailed ? [] : ['fastmailToken']) },
      () => appSettings.setSecret('fastmailToken', key),
    );
    return { ok: true, state: 'saved', message: 'New Fastmail key saved.' };
  } finally {
    promptOpen = false;
  }
}

export async function handleChangeFastmailKeyTool(id, toolName, _args, ctx) {
  if (toolName !== CHANGE_FASTMAIL_KEY_TOOL) return null;
  if (!ctx.isAppWindow) {
    throw new Refusal('forbidden', 'Only the user can change this key, with Change key in Settings of the app.');
  }
  const res = await changeFastmailKey({
    appSettings: ctx.appSettings,
    studioDb: ctx.coordinator?.researchDb,
    ...ctx.secretPrompt,
  });
  return {
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text: res.message }], structuredContent: res },
  };
}
