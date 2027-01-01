// Help (#3496): three topics for the screen it was opened from, a search, and one topic at a time.

import { startLayout, startNote } from './app-steps.js';
import { nameKeys } from './app-palette.js';
import { askedFor, readTopics, topicsFor } from './help-topics.js';
import { barButton, icon, mk } from './note-screen-menus.js';
import { createSearch } from './palette-search.js';
import { wordsFor } from './words.js';

const say = wordsFor('help', {
  didNotWork: 'That did not work: {message}',
  title: 'Help',
  find: 'What do you want to do?',
  close: 'Close',
  here: 'Good to know here',
  found: 'Found',
  every: 'All topics',
  all: 'See all topics',
  none: 'Nothing by that name. Try one plain word, such as “find” or “print”.',
  back: 'Back',
  show: 'Show me',
  welcome: 'Show the welcome again',
  open: 'Open help',
  card: 'Help and welcome',
  cardHint: 'Help is on every screen, under the ? button.',
});

export const helpWords = () => ({ title: say('title') });

/** Notes cover the page's own Help in the Antigravity app and on a phone, so their bar has it too. */
export const helpButton = (doc) =>
  barButton(doc, {
    key: 'help',
    label: helpWords().title,
    iconName: 'help',
    cls: 'tk-nb-help',
    run: () => globalThis.window?.__TK_HELP__?.open(),
  });

/** Help lies over the notes, so it is in their own menu too. */
export const helpItem = () => {
  const help = globalThis.window?.__TK_HELP__;
  return help ? [{ label: helpWords().title, wide: true, run: () => help.open() }] : [];
};

export function createHelp({ doc, list, openPalette, openNote, setStatus, placeNow, showWelcome }) {
  const search = createSearch();
  let ui = null;
  let topic = null;
  let isAll = false;
  let place = '';
  let topics = [];
  let opener = null;

  const button = (label, cls, run) => {
    const b = mk(doc, 'button', cls, label);
    b.type = 'button';
    b.onclick = run;
    return b;
  };
  const close = () => ui?.dialog.open && ui.dialog.close();

  const starts = {
    write: { can: () => true, run: () => startNote(list) },
    find: { can: () => true, run: () => void openPalette() },
    layout: { can: () => true, run: () => startLayout({ doc, list, openNote }) },
  };
  const startOf = (id) => starts[id] || { can: () => list.can(id), run: () => list.run(id) };
  const show = async (run) => {
    close();
    try {
      const why = await run();
      if (typeof why === 'string' && why) setStatus(why);
    } catch (err) {
      setStatus(say('didNotWork', { message: err.message }));
    }
  };

  const open = (next) => {
    topic = next;
    draw();
    (next ? ui.body.querySelector('h2') : ui.input).focus();
  };
  const drawTopic = () => {
    const title = mk(doc, 'h2', 'tk-help-title', topic.title);
    title.tabIndex = -1;
    const steps = mk(doc, 'ol', 'tk-help-steps');
    for (const step of topic.steps) steps.append(mk(doc, 'li', '', step));
    const foot = mk(doc, 'div', 'tk-help-do');
    const start = topic.run && startOf(topic.run);
    if (start?.can()) foot.append(button(say('show'), 'tk-less-btn is-main', () => void show(start.run)));
    foot.append(button(say('back'), 'tk-less-btn', () => open(null)));
    ui.body.append(title, steps, foot);
  };
  const drawList = () => {
    const typed = ui.input.value.trim();
    const some = typed ? search.rank(topics, askedFor(typed)) : isAll ? topics : topicsFor(topics, place);
    ui.said.textContent = some.length === 0 ? say('none') : '';
    if (some.length > 0) {
      ui.body.append(mk(doc, 'h2', 'tk-palette-group', say(typed ? 'found' : isAll ? 'every' : 'here')));
    }
    for (const one of some) {
      const row = button('', 'tk-help-row', () => open(one));
      row.append(mk(doc, 'span', '', one.title), icon(doc, 'closed'));
      ui.body.append(row);
    }
    if (typed || isAll) return;
    const more = mk(doc, 'div', 'tk-help-do');
    more.append(
      button(say('all'), 'tk-less-btn', () => {
        isAll = true;
        draw();
        ui.body.querySelector('.tk-help-row')?.focus();
      }),
      button(say('welcome'), 'tk-less-btn', () => (close(), showWelcome())),
    );
    ui.body.append(more);
  };
  function draw() {
    ui.body.textContent = '';
    ui.said.textContent = '';
    ui.head.hidden = Boolean(topic);
    if (topic) drawTopic();
    else drawList();
  }

  const build = () => {
    const dialog = mk(doc, 'dialog', 'tk-palette tk-help');
    dialog.setAttribute('aria-label', say('title'));
    const head = mk(doc, 'div', 'tk-palette-head');
    const input = mk(doc, 'input', 'tk-palette-input');
    Object.assign(input, { type: 'text', autocomplete: 'off', enterKeyHint: 'search', placeholder: say('find') });
    input.setAttribute('aria-label', say('find'));
    input.oninput = draw;
    input.onkeydown = (ev) => {
      if (ev.key !== 'Enter' || ev.isComposing) return;
      ev.preventDefault();
      if (input.value.trim()) ui.body.querySelector('.tk-help-row')?.click();
    };
    const shut = button('', 'tk-palette-close', close);
    shut.setAttribute('aria-label', say('close'));
    shut.append(icon(doc, 'close'));
    head.append(icon(doc, 'search'), input);
    const body = mk(doc, 'div', 'tk-help-body');
    const said = mk(doc, 'p', 'tk-palette-said');
    said.setAttribute('role', 'status');
    dialog.append(shut, head, body, said);
    dialog.addEventListener('click', (ev) => ev.target === dialog && close());
    dialog.addEventListener('cancel', (ev) => {
      if (!topic || ev.target !== dialog) return;
      ev.preventDefault();
      open(null);
    });
    // The screen under it has keys of its own, and they may not hear these.
    dialog.addEventListener('keydown', (ev) => ev.stopPropagation());
    dialog.addEventListener('close', () => opener?.isConnected && opener.focus?.());
    doc.body.append(dialog);
    ui = { dialog, head, input, body, said };
  };

  const openHelp = () => {
    if (!ui) build();
    if (ui.dialog.open) return;
    const written = (keys) => nameKeys(keys)[0].join(' ');
    const all = readTopics({ search: written('mod+k'), undo: written('mod+z') });
    // One about something that is not in this app now would only confuse.
    topics = all.filter(({ needs }) => !needs || list.can(needs));
    [topic, isAll, place, opener] = [null, false, placeNow(), doc.activeElement];
    ui.input.value = '';
    ui.dialog.showModal();
    draw();
    // On a phone the keyboard would cover the three topics.
    const isTouch = doc.defaultView?.matchMedia?.('(pointer: coarse)').matches;
    (isTouch ? ui.body.querySelector('.tk-help-row') : ui.input)?.focus();
  };

  /** The card in Settings. That is a window too, so it closes first. */
  const settingsCard = () => {
    const card = mk(doc, 'div', 'tk-settings-card');
    const row = mk(doc, 'div', 'tk-settings-chips');
    const leave = (run) => (ev) => {
      ev.currentTarget.closest('dialog')?.close();
      run();
    };
    row.append(
      button(say('open'), 'tk-settings-chip', leave(openHelp)),
      button(say('welcome'), 'tk-settings-chip', leave(showWelcome)),
    );
    card.append(
      mk(doc, 'h3', 'tk-settings-card-title', say('card')),
      row,
      mk(doc, 'span', 'tk-settings-hint', say('cardHint')),
    );
    return card;
  };
  return { open: openHelp, settingsCard };
}
