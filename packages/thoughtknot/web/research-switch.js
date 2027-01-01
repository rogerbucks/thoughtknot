// The switch "Research steps" in Settings (#3573), for the workspace that is open. Only the user can change it, in the
// browser where they signed in.
import { wordsFor } from './words.js';

const say = wordsFor('researchSwitch', {
  title: 'Research steps',
  offer: 'Offer hypothesis, finding and thesis',
  hint: 'For this workspace. What you wrote stays when it is off, and warnings still show.',
  privateOnly:
    'These steps work with research notes, and this workspace has only private ones. Open another workspace to use them.',
  inBrowser: 'Turn this on or off in your browser, where you sign in.',
});

const AT = '/api/core/research/research/switch';

/**
 * `host.ask(path, options)` goes through the user's own door. It is left out beside an assistant. `host.changed` reads the
 * notes again.
 */
export function createResearchSwitch({ doc, host, setStatus }) {
  const mk = (tag, cls, text = '') => {
    const el = doc.createElement(tag);
    el.className = cls;
    el.textContent = text;
    return el;
  };

  function settingsCard() {
    const el = mk('div', 'tk-settings-card');
    el.append(mk('h3', 'tk-settings-card-title', say('title')));
    if (!host.ask) {
      el.append(mk('span', 'tk-settings-hint', say('inBrowser')));
      return el;
    }
    // The server refuses it here, so there is no box that can't be ticked.
    if (globalThis.__TK_SPACE__?.isPrivateOnly?.()) {
      el.append(mk('span', 'tk-settings-hint', say('privateOnly')));
      return el;
    }
    const label = mk('label', 'tk-settings-checkbox');
    const box = mk('input', '');
    box.type = 'checkbox';
    box.disabled = true;
    // Settings covers the message line of the page, so a refusal is said here too.
    const refused = mk('span', 'tk-settings-hint');
    refused.setAttribute('role', 'status');
    const tell = (words) => {
      refused.textContent = words;
      if (words) setStatus(words);
    };
    const run = async (options) => {
      tell('');
      try {
        box.checked = (await host.ask(AT, options)).isOn;
        box.disabled = false;
        // The note that is open shows it at once.
        // A failure to read them again does not take back a change that was saved.
        if (options) await Promise.resolve(host.changed?.()).catch((err) => tell(err.message));
      } catch (err) {
        // Only a change that was refused is taken back. A read that failed leaves the box as it was, and shut.
        if (options) box.checked = !box.checked;
        tell(err.message);
      }
    };
    box.addEventListener('change', () => void run({ method: 'POST', body: { isOn: box.checked } }));
    label.append(box, mk('span', '', say('offer')));
    el.append(label, mk('span', 'tk-settings-hint', say('hint')), refused);
    void run();
    return el;
  }

  return { settingsCard };
}
