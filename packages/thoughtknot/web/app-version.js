// Which version of the app this is, for both apps. Settings says it in full. The top of every screen has a flag only in a
// copy that is not for the user's real notes: TEST, or one that is being built.
import { mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('version', {
  title: 'Version',
  ship: 'Ship {ship} · v{version}',
  plain: 'v{version}',
  test: 'TEST',
  testShip: 'TEST · Ship {ship}',
  dev: 'v{version} · dev',
  isTest: 'This is the TEST copy, with sample notes. Your real notes are not here.',
  commit: 'Commit {commit}',
  signIn: 'Sign in to see the version.',
  keywords: 'about version ship release commit test prod build number',
});

let now = null;
let fill = () => {};

/** What the flag at the top says, or '' for the app with the user's own notes. */
export function flagOf({ mode, ship, version }) {
  if (mode === 'test') return ship ? say('testShip', { ship }) : say('test');
  return mode === 'dev' ? say('dev', { version }) : '';
}

/** `runtime` is what the app says of itself (getRuntimeInfo in src/mcp-html.mjs). */
export function showVersion(flag, runtime) {
  if (!runtime?.version) return;
  now = runtime;
  if (flag) {
    flag.textContent = flagOf(runtime);
    flag.className = `mm-badge ${runtime.mode === 'test' ? 'tk-test-flag' : 'warn'}`;
    flag.hidden = !flag.textContent;
  }
  fill();
}

/** The card in Settings. It may be made before the app has said which version it is. */
export function versionCard(doc) {
  const el = mk(doc, 'div', 'tk-settings-card');
  const which = mk(doc, 'strong', 'tk-version-name');
  const more = mk(doc, 'span', 'tk-settings-hint');
  el.append(mk(doc, 'h3', 'tk-settings-card-title', say('title')), which, more);
  fill = () => {
    which.textContent = now ? say(now.ship ? 'ship' : 'plain', now) : '';
    more.textContent = now
      ? [now.mode === 'test' && say('isTest'), now.commit && say('commit', { commit: String(now.commit).slice(0, 9) })]
          .filter(Boolean)
          .join(' ')
      : say('signIn');
  };
  fill();
  return el;
}

export const versionWords = () => ({ label: say('title'), keywords: say('keywords') });

if (globalThis.window)
  globalThis.window.__TK_VERSION__ = {
    card: versionCard,
    words: versionWords,
    isTest: () => now?.mode === 'test',
  };
