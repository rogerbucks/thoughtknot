// The recovery key of the workspaces on screen (#3553, docs/design/workspaces.md, "Keys"): saving it, typing it when it is
// gone from this Mac, and making a damaged list again. It draws in the window of spaces-ui.js.

import { mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('workspace-key', {
  again: 'Show it again',
  back: 'Back',
  card: "Your workspaces can't be opened on another Mac yet",
  cardHint: 'Save their recovery key once. Without it, a lost Mac takes them along.',
  copied: 'Copied.',
  copy: 'Copy',
  gone: "The key of your workspaces isn't on this Mac",
  goneHint: 'Your notes are still here. Type the recovery key that you saved to open them.',
  go: 'Open them',
  key: 'Recovery key',
  listHint: 'Your notes are not touched. All assistants lose their access, and you can give it back.',
  listTitle: 'The list of your workspaces is damaged',
  makeList: 'Make the list again',
  mended: 'Your workspaces are back.',
  newKey: 'Go on without it',
  noKey: "I don't have it",
  noKeyHint: 'My notes open again. The others stay shut until you find the key, and nothing in them is deleted.',
  noKeyTitle: 'Go on without the key?',
  noPasskey:
    'This needs a passkey, and there is none here. You can see the key in Terminal, in the folder of ThoughtKnot:',
  otherWrong: 'Your workspaces need repair',
  prove: 'Type part {part} of the 8 after the W',
  proveHint: 'This shows that you can read what you saved.',
  proveTitle: 'Did you save it?',
  save: 'Save the key',
  saveHint: 'Put it in a password manager, or write it on paper. It opens every workspace except My notes.',
  saved: 'The recovery key is saved.',
  savedIt: 'I saved it',
  soon: 'It goes away in one minute.',
  title: 'Recovery key of your workspaces',
  typeIt: 'Type its recovery key',
  yes: 'Yes',
});

const ROUTE = '/api/host/spaces';
const SHOWN_MS = 60_000;

/** The browser asks for the passkey. Null when the user said no. */
const passkeyFor = (again) => globalThis.__TK_PASSKEYS__?.answerAgain(again) ?? null;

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
    if (!proof) return undefined;
    return drawKey(await post('/key', { proof }), back);
  }

  function drawTerminal(command, back) {
    show(
      say('title'),
      back,
      mk(doc, 'p', '', say('noPasskey')),
      mk(doc, 'code', 'tk-space-code', command),
      row(copyOf(command)),
    );
    win.focusFirst();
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
    const timer = setTimeout(prove, showMs);
    timer.unref?.();
    hide = () => {
      clearTimeout(timer);
      code.textContent = '';
      hide = () => {};
    };
    win.onClose(() => hide());
    const go = button(say('savedIt'), 'tk-less-btn is-main', prove);
    const stop = () => {
      hide();
      back();
    };
    show(say('title'), stop, mk(doc, 'p', '', say('saveHint')), code, hint(say('soon')), row(go, copyOf(key)));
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
    const send = async () => onDone(await post('/mend', { key: input.value }), say('mended'));
    show(title, back, mk(doc, 'p', '', hintText), form([label], send, say('go')), more);
    input.focus();
  }

  function drawNoKey(back) {
    const go = button(
      say('newKey'),
      'tk-less-btn is-main',
      () => void attempt(async () => onDone(await post('/mend', { isNewKey: true }), say('mended'))),
    );
    show(
      say('noKeyTitle'),
      back,
      mk(doc, 'p', '', say('noKeyHint')),
      row(go, button(say('back'), 'tk-less-btn', back)),
    );
    go.focus();
  }

  /** What is wrong with the list, and the one thing that helps. */
  function drawFault({ part, message }) {
    const again = () => drawFault({ part, message });
    if (part === 'app-key') {
      const more = row(button(say('noKey'), 'tk-less-btn', () => drawNoKey(again)));
      drawType(null, { title: say('gone'), more });
      return;
    }
    if (part !== 'list') {
      show(say('otherWrong'), null, mk(doc, 'p', '', message));
      win.focusClose();
      return;
    }
    const go = button(
      say('makeList'),
      'tk-less-btn is-main',
      () => void attempt(async () => onDone(await post('/mend', {}), say('mended'))),
    );
    show(say('listTitle'), null, mk(doc, 'p', '', say('listHint')), row(go));
    go.focus();
  }

  return { card, drawFault, drawType, typeIt: () => say('typeIt') };
}
