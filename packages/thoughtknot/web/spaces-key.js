// The recovery key of the workspaces on screen (#3553, docs/design/workspaces.md, "Keys"): saving it, typing it when it is
// gone from this Mac, and making a damaged list again. It draws in the window of spaces-ui.js.

import { mk } from './note-screen-menus.js';
import { passkeyFor } from './spaces-again.js';
import { wordsFor } from './words.js';

const say = wordsFor('workspace-key', {
  again: 'Show it again',
  back: 'Back',
  backSome: 'What this key opens is back. The list says which ones still need something.',
  card: "Your workspaces can't be opened on another Mac yet",
  cardHint:
    'Save their recovery key once. Without it, nobody can open them if this Mac is lost, not even from a backup.',
  copied: 'Copied.',
  copy: 'Copy',
  gone: "The key of your workspaces isn't on this Mac",
  goneHint: 'Your notes are still here. Type the recovery key that you saved to open them.',
  go: 'Open them',
  key: 'Recovery key',
  listHint: 'Your notes are not touched. All assistants lose their access, and you can give it back.',
  listTitle: 'The list of your workspaces is damaged',
  look: 'Look again',
  makeList: 'Make the list again',
  more: 'One more minute',
  mended: 'Your workspaces are back.',
  newKey: 'Go on without it',
  newKeyDone: 'Your first workspace is open. The others wait for their old recovery key.',
  noKey: "I don't have it",
  noKeyHint:
    'Your first workspace opens again. The others stay shut until you find the key, and nothing in them is deleted. All assistants lose their access. This Mac gets a new key, so save that one too.',
  noKeyTitle: 'Go on without the key?',
  noPasskey:
    'This needs a passkey, and there is none here. You can see the key in Terminal, in the folder of ThoughtKnot:',
  otherWrong: 'Your workspaces need repair',
  notShown:
    'The key is not shown, because it was not confirmed that it is you. Go back and try again, or see it in Terminal, in the folder of ThoughtKnot:',
  over: 'The key is off the screen now. Show it again if you need more time.',
  prove: 'Type part {part} of the key',
  proveHint: 'Part 1 is the first one after the W. This shows that you can read what you saved.',
  proveTitle: 'Did you save it?',
  save: 'Save the key',
  saveHint:
    'Put it in a password manager, or write it on paper. It opens the research notes of every workspace except the first one. Private notes have a key of their own.',
  saved: 'The recovery key is saved.',
  savedIt: 'I saved it',
  soon: 'It goes away in one minute, so nobody else reads it.',
  soonGone: 'It goes away in {count} seconds.',
  still: 'It still needs repair.',
  terminalHint: 'Come back here when you have done that.',
  title: 'Recovery key of your workspaces',
  typeIt: 'Type its recovery key',
  yes: 'Yes',
});

const ROUTE = '/api/host/spaces';
const SHOWN_MS = 60_000;
/** How long before the key goes away the window says so. */
const WARN_MS = 20_000;

/** `win` is the window with what it draws with. `onDone` takes the new list and draws all workspaces, with a line of words. */
export function createKeyScreens({ doc, api, win, onDone, askPasskey = passkeyFor, showMs = SHOWN_MS }) {
  const { button, field, form, show, attempt, tell } = win;
  const hint = (text) => mk(doc, 'p', 'tk-space-hint', text);
  const row = (...parts) => {
    const el = mk(doc, 'div', 'tk-help-do');
    el.append(...parts);
    return el;
  };
  const post = (path, body) => api(`${ROUTE}${path}`, { method: 'POST', body });
  /** Takes the key off the screen, and out of the page. */
  let hide = () => {};

  /** For the top of the window while the key isn't saved. */
  function card(back) {
    const el = mk(doc, 'section', 'tk-space-ask');
    el.append(
      mk(doc, 'strong', '', say('card')),
      mk(doc, 'small', '', say('cardHint')),
      row(button(say('save'), 'tk-less-btn is-main', () => void attempt(() => ask(back)))),
    );
    return el;
  }

  async function ask(back) {
    const { again, command } = await post('/key', { isQuestion: true });
    if (!again) return drawTerminal(command, back);
    const proof = await askPasskey(again);
    // This browser may not have the passkey that the app knows, so there is always the other way.
    if (!proof) return drawTerminal(command, back, say('notShown'));
    return drawKey(await post('/key', { proof }), back);
  }

  function drawTerminal(command, back, why = say('noPasskey')) {
    show(
      say('title'),
      back,
      mk(doc, 'p', '', why),
      mk(doc, 'code', 'tk-space-code', command),
      hint(say('terminalHint')),
      row(copyOf(command), lookButton()),
    );
    win.focusFirst();
  }

  /** For what was done somewhere else, such as in Terminal or in a folder. */
  const lookButton = () => button(say('look'), 'tk-less-btn', () => void attempt(lookAgain));
  async function lookAgain() {
    const answer = await api(ROUTE);
    onDone(answer, answer.fault ? say('still') : '');
  }

  const copyOf = (text) =>
    button(
      say('copy'),
      'tk-less-btn',
      () =>
        void attempt(async () => {
          await doc.defaultView.navigator.clipboard.writeText(text);
          tell(say('copied'));
        }),
    );

  function drawKey({ key, part }, back) {
    const code = mk(doc, 'code', 'tk-space-code', key);
    const prove = () => {
      hide();
      drawProve(part, back);
    };
    let timers = [];
    const stopTimers = () => timers.splice(0).forEach((one) => clearTimeout(one));
    const later = (run, ms) => {
      const timer = setTimeout(run, ms);
      timer.unref?.();
      return timer;
    };
    const start = () => {
      stopTimers();
      tell('');
      timers = [
        later(() => tell(say('soonGone', { count: WARN_MS / 1000 })), showMs - WARN_MS),
        later(() => (prove(), tell(say('over'))), showMs),
      ];
    };
    hide = () => {
      stopTimers();
      code.textContent = '';
      hide = () => {};
    };
    win.onClose(() => hide());
    const go = button(say('savedIt'), 'tk-less-btn is-main', prove);
    const stop = () => {
      hide();
      back();
    };
    const more = button(say('more'), 'tk-less-btn', start);
    show(say('title'), stop, mk(doc, 'p', '', say('saveHint')), code, hint(say('soon')), row(go, copyOf(key), more));
    start();
    go.focus();
  }

  function drawProve(part, back) {
    const { label, input } = field(say('prove', { part }), '');
    input.required = true;
    const send = async () => {
      onDone(await post('/key/saved', { text: input.value }), say('saved'));
    };
    const again = button(say('again'), 'tk-less-btn', () => void attempt(() => ask(back)));
    show(say('proveTitle'), back, form([label], send, say('yes')), hint(say('proveHint')), row(again));
    input.focus();
  }

  // --- When something is wrong ---

  /** For a key from before, for all of them or for the ones that wait for it. Without `back` there is no other screen. */
  function drawType(back, { title = say('typeIt'), hintText = say('goneHint'), more = null } = {}) {
    const { label, input } = field(say('key'), '');
    Object.assign(input, { required: true, maxLength: 120, spellcheck: false });
    const send = async () => done(await post('/mend', { key: input.value }));
    const typing = form([label], send, say('go'));
    // What was typed is still there when the user comes back.
    const draw = () => {
      show(title, back, mk(doc, 'p', '', hintText), typing, more);
      input.focus();
    };
    draw();
    return draw;
  }

  /** A key can open some of them, so this never says that all is well when it is not. */
  const done = (answer) =>
    onDone(answer, say(answer.spaces.some((one) => one.state === 'repair') ? 'backSome' : 'mended'));

  function drawNoKey(back) {
    const go = button(
      say('newKey'),
      'tk-less-btn is-main',
      () => void attempt(async () => onDone(await post('/mend', { isNewKey: true }), say('newKeyDone'))),
    );
    show(
      say('noKeyTitle'),
      back,
      mk(doc, 'p', '', say('noKeyHint')),
      row(go, button(say('back'), 'tk-less-btn', back)),
    );
    win.focusBack();
  }

  /** What is wrong with the list, and the one thing that helps. */
  function drawFault({ part, message }) {
    if (part === 'app-key') {
      let redraw = null;
      const more = row(button(say('noKey'), 'tk-less-btn', () => drawNoKey(redraw)));
      redraw = drawType(null, { title: say('gone'), more });
      return;
    }
    if (part !== 'list') {
      show(say('otherWrong'), null, mk(doc, 'p', '', message), row(lookButton()));
      win.focusFirst();
      return;
    }
    const go = button(
      say('makeList'),
      'tk-less-btn is-main',
      () => void attempt(async () => done(await post('/mend', {}))),
    );
    show(say('listTitle'), null, mk(doc, 'p', '', say('listHint')), row(go));
    go.focus();
  }

  return { card, drawFault, drawType, typeIt: () => say('typeIt') };
}
