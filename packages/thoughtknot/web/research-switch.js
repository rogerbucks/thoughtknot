// The switch "Research steps" in Settings (#3573), for the workspace that is open. Only the user can change it, in the
// browser where they signed in.
import { wordsFor } from './words.js';

const say = wordsFor('researchSwitch', {
  title: 'Research steps',
  offer: 'Offer hypothesis, finding and thesis',
  hint: 'For this workspace. What you wrote stays when it is off, and warnings still show.',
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
    const label = mk('label', 'tk-settings-checkbox');
    const box = mk('input', '');
    box.type = 'checkbox';
    box.disabled = true;
    const run = async (options) => {
      try {
        box.checked = (await host.ask(AT, options)).isOn;
        box.disabled = false;
        // The note that is open shows it at once.
        // A failure to read them again does not take back a change that was saved.
        if (options) await Promise.resolve(host.changed?.()).catch((err) => setStatus(err.message));
      } catch (err) {
        // Only a change that was refused is taken back. A read that failed leaves the box as it was, and shut.
        if (options) box.checked = !box.checked;
        setStatus(err.message);
      }
    };
    box.addEventListener('change', () => void run({ method: 'POST', body: { isOn: box.checked } }));
    label.append(box, mk('span', '', say('offer')));
    el.append(label, mk('span', 'tk-settings-hint', say('hint')));
    void run();
    return el;
  }

  return { settingsCard };
}
