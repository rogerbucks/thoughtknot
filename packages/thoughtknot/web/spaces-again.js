// Sends a change that the app may want to know the user again for (#3553): with their passkey, or else the access code.
// What gives an assistant more needs that, because somebody else can be at an open window.
import { mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('workspace-again', {
  code: 'Access code',
  codeHint: 'The one that you sign in with.',
  codeTitle: 'Is it you?',
  go: 'Go on',
});

/** The browser asks for the passkey. Null when the user said no, or there is none here. */
export const passkeyFor = (again) => globalThis.__TK_PASSKEYS__?.answerAgain(again) ?? null;

/** Makes `send(url, body, back)`. It gives the answer, or null when the user stopped. `back` draws the screen from before. */
export function createSender({ doc, api, win, askPasskey = passkeyFor }) {
  /** `why` is what was wrong with the code before. */
  const askCode = (back, why = '') =>
    win.question((answer) => {
      const { label, input } = win.field(say('code'), '', 'password');
      const stop = () => {
        back();
        answer(null);
      };
      const hint = mk(doc, 'p', 'tk-space-hint', say('codeHint'));
      const form = win.form([label], async () => answer({ secret: input.value }), say('go'));
      win.show(say('codeTitle'), stop, hint, form);
      win.tell(why);
      input.focus();
    });
  return async function send(url, body, back) {
    const { again, isNeeded } = await api(url, { method: 'POST', body: { ...body, isQuestion: true } });
    const change = (proof) => api(url, { method: 'POST', body: { ...body, ...(proof ? { proof } : {}) } });
    if (!isNeeded) return change(null);
    const passkey = again && (await askPasskey(again));
    if (passkey) return change(passkey);
    let why = '';
    for (;;) {
      const proof = await askCode(back, why);
      if (!proof) return null;
      try {
        return await change(proof);
      } catch (err) {
        // A slip in the code is typed again here. Anything else is said on the screen from before.
        if (err.code !== 'ask_again') {
          back();
          throw err;
        }
        why = err.message;
      }
    }
  };
}
