// Copy problem report (#3533): the notice when work may be at risk, the card in Settings and the action in the palette.
// The log is on this computer, and it never holds what the user wrote. See docs/design/problem-log.md.

import { createCheck } from './app-check.js';
import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('problems', {
  search: 'bug error fault crash broken wrong log support troubleshoot fix',
  title: 'Problems',
  copy: 'Copy problem report',
  copied: 'Problem report copied. Paste it to whoever helps you.',
  byHand: 'Copy the report below by hand.',
  none: 'No problems to report.',
  failed: 'The report could not be copied: {why}',
  risk: 'Something went wrong. Check that your last change is there.',
  number: 'Problem {number}',
  latest: 'The last one was problem {number}, {when}.',
  close: 'Close',
  see: 'See what it says',
  private: 'The log stays on this computer. It says what failed, and never what you wrote.',
});

const PATH = '/api/host/problems';

/** `api` calls the local page. In the Antigravity app there is none, and `callTool` asks the plugin instead. */
export function createProblems({ doc, api = null, callTool = null, setStatus, screenNow = () => '' }) {
  const check = createCheck({ doc, api, callTool });
  const told = new Set();
  let notice = null;

  const note = async (crash) => {
    const sent = { ...crash, screen: screenNow() };
    if (api) return (await api(PATH, { method: 'POST', body: sent }))?.problem;
    return (await callTool('thoughtknot_problem', { action: 'note', crash: sent }))?.structuredContent?.problem;
  };

  /** Safari needs the clipboard to be asked for in the click itself, so it is given the text as a promise. */
  const putText = async (reading) => {
    const { navigator, ClipboardItem, Blob } = doc.defaultView;
    if (navigator.clipboard?.write && ClipboardItem) {
      const blob = reading.then(({ report }) => new Blob([report ?? ''], { type: 'text/plain' }));
      return navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    }
    return navigator.clipboard.writeText((await reading).report ?? '');
  };

  /** Answers with what to tell the user, and with the text when it has to be copied by hand. */
  const copy = async (number = null) => {
    try {
      if (!api) {
        const answer = await callTool('thoughtknot_problem', { action: 'copy', ...(number ? { number } : {}) });
        return { message: say(answer?.structuredContent?.copied ? 'copied' : 'none') };
      }
      const reading = api(number ? `${PATH}?number=${number}` : PATH);
      const written = putText(reading).then(
        () => true,
        () => false,
      );
      const { report } = await reading;
      if (!report) return { message: say('none') };
      return (await written) ? { message: say('copied') } : { message: say('byHand'), text: report };
    } catch (err) {
      return { message: say('failed', { why: err.message }) };
    }
  };

  const button = (label, cls, run) => {
    const b = mk(doc, 'button', cls, label);
    b.type = 'button';
    b.onclick = run;
    return b;
  };
  const reportBox = (text) => {
    const box = mk(doc, 'textarea', 'tk-problem-text');
    Object.assign(box, { readOnly: true, value: text, rows: 8 });
    box.setAttribute('aria-label', say('title'));
    return box;
  };

  const showNotice = (number, start = '') => {
    notice?.remove();
    const box = mk(doc, 'div', 'tk-problem');
    box.setAttribute('role', 'alert');
    const words = mk(doc, 'p', '', start || say('risk'));
    const row = mk(doc, 'div', 'tk-problem-do');
    const close = () => {
      box.remove();
      notice = null;
    };
    const copyIt = button(say('copy'), 'tk-less-btn is-main', async () => {
      const { message, text } = await copy(number);
      words.textContent = message;
      if (!text) return;
      copyIt.replaceWith(reportBox(text));
      box.querySelector('textarea').select();
    });
    row.append(copyIt, button(say('close'), 'tk-less-btn', close));
    box.append(
      words,
      ...(number ? [mk(doc, 'span', 'tk-problem-number', say('number', { number: String(number) }))] : []),
      row,
    );
    // Behind an open window it could be neither seen nor pressed.
    const over = [...doc.querySelectorAll('dialog[open]')].at(-1) ?? doc.body;
    over.append(box);
    notice = box;
  };

  const hear = async ({ crash, number, isAct }) => {
    try {
      const noted = number ?? (await note(crash));
      // The rest is noted without a word. One notice for each problem is enough.
      if ((number || isAct) && noted && !told.has(noted)) {
        told.add(noted);
        showNotice(noted);
      }
    } catch {
      // Signed out, or no connection. There is nobody to tell, and trying again could go on for ever.
    }
  };

  const drawLatest = async (line, see) => {
    try {
      const { latest, report } = await api(PATH);
      line.textContent = latest
        ? say('latest', { number: String(latest.number), when: region().moment(latest.at) })
        : say('none');
      if (report) see.append(mk(doc, 'summary', '', say('see')), reportBox(report));
      see.hidden = !report;
    } catch {
      line.remove();
    }
  };

  const settingsCard = () => {
    const card = mk(doc, 'div', 'tk-settings-card');
    const row = mk(doc, 'div', 'tk-settings-chips');
    const said = mk(doc, 'p', 'tk-settings-hint tk-problem-said');
    said.setAttribute('role', 'status');
    row.append(
      button(check.label, 'tk-settings-chip', () => void check.open()),
      button(say('copy'), 'tk-settings-chip', async () => {
        const { message, text } = await copy();
        said.textContent = message;
        if (!text) return;
        const see = card.querySelector('details');
        see.open = true;
        see.querySelector('textarea')?.select();
      }),
    );
    card.append(mk(doc, 'h3', 'tk-settings-card-title', say('title')), row, said);
    if (api) {
      const line = mk(doc, 'span', 'tk-settings-hint');
      const see = mk(doc, 'details', 'tk-problem-see');
      see.hidden = true;
      card.append(line, see);
      void drawLatest(line, see);
    }
    card.append(mk(doc, 'span', 'tk-settings-hint', say('private')));
    return card;
  };

  const action = {
    id: 'app.problem',
    scope: 'app',
    group: 'App',
    get label() {
      return say('copy');
    },
    get words() {
      return say('search');
    },
    icon: 'details',
    run: async () => {
      const { message, text } = await copy();
      if (!text) return setStatus(message);
      showNotice(null, message);
      notice.querySelector('.tk-problem-do').before(reportBox(text));
    },
  };
  return { hear, settingsCard, actions: [check.action, action] };
}

/** Starts it for the whole app, and answers with its actions for the list. */
export function startProblems(host) {
  const problems = createProblems(host);
  const watch = globalThis.window?.__TK_PROBLEMS__;
  if (watch) {
    watch.settingsCard = problems.settingsCard;
    watch.listen(problems.hear);
  }
  return problems.actions;
}
