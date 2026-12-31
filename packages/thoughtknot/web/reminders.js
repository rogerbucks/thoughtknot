// Reminders and quiet time in both apps (#3498): the window that sets them, and the card that shows what is due. Nothing
// shows until the user turns them on. Rules: docs/design/reminders.md.

import { FIRST_SETTINGS, dueNow, instantAt, offeredTimes } from './reminder-times.js';
import { icon, mk } from './note-screen-menus.js';
import { clockAt, region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('reminders', {
  otherWords: 'remind me later nudge notify alert bell snooze quiet do not disturb',
  about: 'Go through the review inbox',
  all: 'Show all {total}',
  blocked: 'Your browser blocks notices from ThoughtKnot. You can allow them in its settings for this site.',
  change: 'Change',
  changeIt: 'Change the reminder: {words}',
  close: 'Close',
  due: { one: '{count} reminder', other: '{count} reminders' },
  dueNow: 'Due now',
  evening: 'This evening',
  failed: 'That did not work: {why}',
  from: 'Quiet from',
  gone: 'Reminder turned off.',
  hint: 'Off until you turn them on. Quiet time holds them back, and shows them together afterwards.',
  hour: 'In an hour',
  later: 'Later',
  laterIt: 'Later: {words}',
  mac: 'The ThoughtKnot server on this Mac shows them, also while the app is closed. A private one says only that it is due.',
  manage: 'Reminders and quiet time',
  noHere: 'This device does not allow notices outside the app. Reminders still show in the app.',
  none: 'No reminders yet. Set one with the bell beside a to-do, or in the menu of a note.',
  notice: 'A reminder is due.',
  notices: { one: '{count} reminder is due.', other: '{count} reminders are due.' },
  off: 'Off',
  offText: 'Reminders are off. Turn them on to set one.',
  on: 'On',
  open: 'Open',
  openIt: 'Open: {words}',
  openHere: 'Shown while ThoughtKnot is open on this device. A private one says only that it is due.',
  outside: 'Also show outside the app',
  past: 'Choose a time that is still to come.',
  pick: 'Or pick a time',
  private: 'A private reminder',
  quiet: 'Quiet time',
  quietNow: { one: 'Quiet until {time}. {count} is waiting.', other: 'Quiet until {time}. {count} are waiting.' },
  remind: 'Remind me',
  review: 'Remind me about the review inbox',
  same: 'Quiet time needs a start and an end that differ.',
  set: 'Set',
  setFor: 'Reminder set for {when}.',
  stop: 'Turn off',
  stopIt: 'Turn off the reminder: {words}',
  title: 'Reminders',
  to: 'until',
  tomorrow: 'Tomorrow morning',
  turnOn: 'Turn on reminders',
  untitled: 'Untitled',
  upcoming: 'Coming up',
  week: 'In a week',
});

const HERE = 'tk-remind-here';
const SHOWN = 3;
const CHECK_MS = 30_000;
const zoneNow = () => region().timeZone;
const wordsOf = (one) => (one.kind === 'review' ? say('about') : one.words || one.title || say('untitled'));

/**
 * `host.remind(vault, body)` reads the reminders of a vault, or changes them when there is a body. `host.vaults()` gives
 * the open ones, and `host.vault()` the one on the screen. `isInside` is the window in an assistant's app.
 */
export function createReminders({ doc, host, setStatus, now = Date.now, storage = null }) {
  let settings = { ...FIRST_SETTINGS };
  let isMac = false;
  let all = [];
  let ui = null;
  let card = null;
  let drawn = '';
  let opener = null;
  let asking = null;
  let onSet = null;
  let hasRead = false;
  const told = new Set();

  const win = doc.defaultView || globalThis.window;
  const vaultNow = () => host.vault?.() ?? 'research';
  // A private one keeps its words to the private notes, also in the app.
  const nameOf = (one) => (one.vault === 'private' && vaultNow() !== 'private' ? say('private') : wordsOf(one));
  const state = () => dueNow(all, settings, now(), zoneNow());
  const button = (text, cls, run, label = null) => {
    const b = mk(doc, 'button', cls, text);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    b.onclick = run;
    return b;
  };

  const take = (vault, answer) => {
    all = [...all.filter((one) => one.vault !== vault), ...answer.reminders.map((one) => ({ ...one, vault }))];
    if (answer.settings) settings = { ...FIRST_SETTINGS, ...answer.settings };
    if (answer.is_mac !== undefined) isMac = answer.is_mac;
  };

  /** Reads them again. A vault that is locked now has none to show. */
  async function refresh() {
    const open = host.vaults?.() ?? ['research'];
    all = all.filter((one) => open.includes(one.vault));
    for (const vault of open) {
      try {
        const answer = await host.remind(vault);
        if (!answer) {
          all = all.filter((one) => one.vault !== vault);
          continue;
        }
        take(vault, answer);
        hasRead = true;
      } catch {
        if (vault === 'private') all = all.filter((one) => one.vault !== 'private');
      }
    }
    // The clock of the user's region, also for the notices of the server.
    // Back to the device's own only once the region was read, or a window that just opened would undo it.
    const zone = region().set.timeZone ?? (win?.__TK_LANGUAGE__?.isRead?.() ? null : settings.zone);
    if (hasRead && settings.isOn && zone !== settings.zone) {
      await host.remind('research', { settings: { zone } }).then(
        (answer) => take('research', answer),
        () => {},
      );
    }
    drawCard();
    notify();
  }

  async function change(vault, body, said = '') {
    try {
      take(vault, await host.remind(vault, body));
      if (said) setStatus(said);
      drawCard();
      return true;
    } catch (err) {
      complain(say('failed', { why: err.message }));
      return false;
    }
  }
  const complain = (text) => {
    if (ui?.dialog.open) ui.said.textContent = text;
    else setStatus(text);
  };

  // --- Outside the app ---

  const isLoopback = () => /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(win?.location?.hostname || '');
  /** Who can show one outside the app: the server on this Mac, this browser, or nobody. */
  const outside = () => {
    if (isMac && (host.isInside || isLoopback())) return 'mac';
    return !host.isInside && win?.isSecureContext && win.Notification ? 'here' : null;
  };
  const isHereOn = () => storage?.getItem(HERE) === 'on' && win?.Notification?.permission === 'granted';

  async function notify() {
    const due = state().due.filter(({ id, due: at }) => !told.has(`${id} ${at}`));
    for (const { id, due: at } of due) told.add(`${id} ${at}`);
    if (due.length === 0 || outside() !== 'here' || !isHereOn() || (!doc.hidden && doc.hasFocus?.())) return;
    const [one] = due;
    const its = one.vault === 'private' ? say('notice') : wordsOf(one);
    const options = { body: due.length > 1 ? say('notices', { count: due.length }) : its, tag: 'tk-reminders' };
    try {
      const worker = await win.navigator.serviceWorker?.getRegistration?.();
      // A phone allows them only from here.
      if (worker?.showNotification) return void (await worker.showNotification('ThoughtKnot', options));
      const notice = new win.Notification('ThoughtKnot', options);
      notice.onclick = () => (win.focus(), notice.close());
    } catch {}
  }

  // --- The card of what is due ---

  const stop = (one) => change(one.vault, { drop: one.id }, say('gone'));
  const openIt = async (one) => {
    if (ui?.dialog.open) ui.dialog.close();
    // What was begun in this vault is saved first, so it takes a moment.
    if (one.vault !== vaultNow()) await host.goTo?.(one.vault);
    // The vault was locked meanwhile, for one.
    if (one.vault !== vaultNow()) return null;
    return one.kind === 'review' ? host.openReview() : host.openNote(one.node_id);
  };

  function dueRow(one) {
    const words = nameOf(one);
    const row = mk(doc, 'li', 'tk-remind-row');
    const text = mk(doc, 'span', 'tk-remind-words', words);
    text.setAttribute('dir', 'auto');
    const foot = mk(doc, 'div', 'tk-help-do');
    foot.append(
      button(say('open'), 'tk-less-btn is-main', () => void openIt(one), say('openIt', { words })),
      button(say('later'), 'tk-less-btn', () => ask(one), say('laterIt', { words })),
      button(say('stop'), 'tk-less-btn', () => void stop(one), say('stopIt', { words })),
    );
    row.append(text, foot);
    return row;
  }

  /** Where the keyboard goes on when the button it was on is gone. */
  const focusPage = () => {
    const notes = doc.getElementById('notesOverlayDialog');
    for (const el of (notes?.open ? notes : doc).querySelectorAll('button')) {
      el.focus({ preventScroll: true });
      if (doc.activeElement === el) return;
    }
  };

  function drawCard() {
    const { due } = state();
    const notes = doc.getElementById('notesOverlayDialog');
    const home = notes?.open ? notes : doc.body;
    const now_ = JSON.stringify([due.map((one) => [one.id, one.due, nameOf(one)]), region().locale]);
    if (card && due.length > 0 && now_ === drawn && card.parentElement === home) return;
    const hadFocus = card?.contains(doc.activeElement);
    const isNew = now_ !== drawn && due.length > 0;
    drawn = now_;
    card?.remove();
    card = null;
    if (due.length === 0) return void (hadFocus && focusPage());
    card = mk(doc, 'section', 'tk-remind-card');
    card.setAttribute('aria-label', say('title'));
    const head = mk(doc, 'h2', '', say('due', { count: due.length }));
    head.tabIndex = -1;
    head.prepend(icon(doc, 'bell'));
    const list = mk(doc, 'ul', 'tk-remind-list');
    list.append(...due.slice(0, SHOWN).map(dueRow));
    card.append(head, list);
    if (due.length > SHOWN) {
      card.append(button(say('all', { total: due.length }), 'tk-less-btn', () => open()));
    }
    home.append(card);
    if (hadFocus) head.focus();
    if (isNew) spoken.textContent = say('notices', { count: due.length });
  }
  const spoken = mk(doc, 'p', 'tk-save-spoken');
  spoken.setAttribute('role', 'status');

  // --- The window ---

  const chips = (name, isOn, set) => {
    const row = mk(doc, 'div', 'tk-remind-set');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', name);
    row.append(mk(doc, 'span', 'tk-remind-name', name));
    for (const on of [false, true]) {
      const b = button(say(on ? 'on' : 'off'), `tk-less-btn tk-remind-chip${on === isOn ? ' is-main' : ''}`, () =>
        set(on),
      );
      b.dataset.k = `${name} ${on}`;
      b.setAttribute('aria-pressed', String(on === isOn));
      row.append(b);
    }
    return row;
  };
  const saveSettings = async (next) => {
    ui.said.textContent = '';
    await change('research', { settings: { ...next, zone: region().set.timeZone ?? null } });
    draw();
  };

  function quietTimes() {
    const row = mk(doc, 'div', 'tk-remind-times');
    const boxes = ['from', 'to'].map((key) => {
      const label = mk(doc, 'label', '', say(key));
      const box = mk(doc, 'input', '');
      Object.assign(box, { type: 'time', value: settings[key] });
      box.dataset.k = key;
      box.onchange = () => {
        if (!box.value) return void (box.value = settings[key]);
        if (box.value === settings[key === 'from' ? 'to' : 'from']) return complain(say('same'));
        return void saveSettings({ [key]: box.value });
      };
      label.append(box);
      return label;
    });
    row.append(...boxes);
    return row;
  }

  function outsideRow() {
    const who = outside();
    const note = (text) => mk(doc, 'p', 'tk-remind-note', text);
    if (!who) return [note(say('noHere'))];
    if (who === 'mac') {
      return [chips(say('outside'), settings.onMac, (on) => saveSettings({ onMac: on })), note(say('mac'))];
    }
    const set = async (on) => {
      if (on && win.Notification.permission === 'default') await win.Notification.requestPermission();
      storage?.setItem(HERE, on ? 'on' : 'off');
      draw();
    };
    if (win.Notification.permission === 'denied') return [note(say('blocked'))];
    return [chips(say('outside'), isHereOn(), set), note(say('openHere'))];
  }

  function listRow(one) {
    const words = nameOf(one);
    const row = mk(doc, 'li', 'tk-remind-row');
    const text = mk(doc, 'span', 'tk-remind-words', words);
    text.setAttribute('dir', 'auto');
    const when = one.due <= now() ? say('dueNow') : region().moment(one.due);
    const foot = mk(doc, 'div', 'tk-help-do');
    foot.append(
      button(say('open'), 'tk-less-btn', () => void openIt(one), say('openIt', { words })),
      button(say('change'), 'tk-less-btn', () => ask(one, { isBack: true }), say('changeIt', { words })),
      button(say('stop'), 'tk-less-btn', async () => (await stop(one)) && draw(), say('stopIt', { words })),
    );
    row.append(text, mk(doc, 'span', 'tk-remind-when', when), foot);
    return row;
  }

  function drawAll() {
    const { body } = ui;
    const { held, until } = state();
    body.append(chips(say('title'), settings.isOn, (on) => saveSettings({ isOn: on })));
    if (!settings.isOn) return void body.append(mk(doc, 'p', 'tk-remind-note', say('hint')));
    body.append(chips(say('quiet'), settings.isQuiet, (on) => saveSettings({ isQuiet: on })));
    if (settings.isQuiet) body.append(quietTimes());
    if (until !== null) {
      body.append(mk(doc, 'p', 'tk-remind-note', say('quietNow', { time: region().time(until), count: held })));
    }
    body.append(...outsideRow(), mk(doc, 'h3', 'tk-palette-group', say('upcoming')));
    if (all.length === 0) body.append(mk(doc, 'p', 'tk-remind-note', say('none')));
    const list = mk(doc, 'ul', 'tk-remind-list');
    list.append(...[...all].sort((a, b) => a.due - b.due).map(listRow));
    const foot = mk(doc, 'div', 'tk-help-do');
    if (!all.some((one) => one.kind === 'review')) {
      foot.append(
        button(say('review'), 'tk-less-btn', () => ask({ kind: 'review', vault: 'research' }, { isBack: true })),
      );
    }
    body.append(list, foot);
  }

  /** Choosing when. `asking.one` is a reminder that is there already, or what a new one is about. */
  function drawAsk() {
    const { body } = ui;
    const { one, isBack } = asking;
    body.append(mk(doc, 'p', 'tk-remind-words', one.words || one.kind !== 'to-do' ? nameOf(one) : ''));
    if (!settings.isOn) {
      const turnOn = async () => {
        await saveSettings({ isOn: true });
        body.querySelector('[data-k="hour"]')?.focus();
      };
      const foot = mk(doc, 'div', 'tk-help-do');
      foot.append(button(say('turnOn'), 'tk-less-btn is-main', turnOn));
      return void body.append(mk(doc, 'p', 'tk-remind-note', say('offText')), foot);
    }
    const set = async (due) => {
      if (!(due > now())) return void (ui.said.textContent = say('past'));
      const { vault = vaultNow(), id, kind, node_id, comment, part, at, words } = one;
      const body_ = id ? { move: { id, due } } : { add: { kind, node_id, comment, part, at, words, due } };
      if (!(await change(vault, body_, say('setFor', { when: region().moment(due) })))) return;
      const done = onSet;
      if (isBack) back();
      else ui.dialog.close();
      done?.();
    };
    const list = mk(doc, 'div', 'tk-remind-choices');
    for (const [key, due] of offeredTimes(now(), zoneNow())) {
      const b = button('', 'tk-help-row', () => void set(due));
      b.dataset.k = key;
      b.append(mk(doc, 'span', '', say(key)), mk(doc, 'small', '', region().moment(due)));
      list.append(b);
    }
    const own = mk(doc, 'form', 'tk-remind-times');
    const label = mk(doc, 'label', '', say('pick'));
    const box = mk(doc, 'input', '');
    const { day, time } = clockAt(one.id && one.due > now() ? one.due : now() + 60 * 60 * 1000, zoneNow());
    Object.assign(box, { type: 'datetime-local', value: `${day}T${time}`, required: true });
    label.append(box);
    const go = button(say('set'), 'tk-less-btn is-main', null);
    go.type = 'submit';
    own.onsubmit = (ev) => {
      ev.preventDefault();
      const [on, clock] = box.value.split('T');
      if (clock) void set(instantAt(on, clock.slice(0, 5), zoneNow()));
    };
    own.append(label, go);
    body.append(list, own);
    if (one.id) return;
    const has = existing(one);
    if (!has) return;
    const foot = mk(doc, 'div', 'tk-help-do');
    const done = onSet;
    foot.append(
      button(say('stop'), 'tk-less-btn', async () => {
        if (!(await stop(has))) return;
        ui.dialog.close();
        done?.();
      }),
    );
    body.append(mk(doc, 'p', 'tk-remind-note', say('setFor', { when: region().moment(has.due) })), foot);
  }

  function draw() {
    if (!ui?.dialog.open) return;
    const at = doc.activeElement?.dataset?.k;
    ui.body.textContent = '';
    ui.title.textContent = say(asking ? 'remind' : 'manage');
    if (asking) drawAsk();
    else drawAll();
    if (at) [...ui.body.querySelectorAll('[data-k]')].find((el) => el.dataset.k === at)?.focus();
  }
  const back = () => {
    asking = null;
    ui.said.textContent = '';
    draw();
    ui.title.focus();
  };

  function build() {
    const dialog = mk(doc, 'dialog', 'tk-palette tk-help tk-reminders');
    const shut = button('', 'tk-palette-close', () => dialog.close());
    shut.setAttribute('aria-label', say('close'));
    shut.append(icon(doc, 'close'));
    const title = mk(doc, 'h2', 'tk-help-title');
    title.id = 'tk-reminders-title';
    title.tabIndex = -1;
    dialog.setAttribute('aria-labelledby', title.id);
    const body = mk(doc, 'div', 'tk-help-body');
    const said = mk(doc, 'p', 'tk-palette-said');
    said.setAttribute('role', 'alert');
    const head = mk(doc, 'div', 'tk-remind-head');
    head.append(title, shut);
    dialog.append(head, body, said);
    dialog.addEventListener('click', (ev) => ev.target === dialog && dialog.close());
    dialog.addEventListener('cancel', (ev) => {
      if (!asking?.isBack || ev.target !== dialog) return;
      ev.preventDefault();
      back();
    });
    // The screen under it has keys of its own, and they may not hear these.
    dialog.addEventListener('keydown', (ev) => ev.stopPropagation());
    dialog.addEventListener('close', () => {
      asking = null;
      onSet = null;
      const at = doc.activeElement;
      if (at && at !== doc.body && !dialog.contains(at)) return;
      if (opener?.isConnected) opener.focus?.();
      else if (card) card.querySelector('h2').focus();
      else focusPage();
    });
    doc.body.append(dialog);
    ui = { dialog, title, body, said };
  }
  const show = () => {
    if (!ui) build();
    ui.said.textContent = '';
    if (!ui.dialog.open) {
      opener = doc.activeElement;
      ui.dialog.showModal();
    }
    draw();
    ui.title.focus();
  };

  const existing = ({ kind, node_id: id, comment, part, at }) =>
    all.find(
      (one) => one.kind === kind && one.node_id === id && one.comment === comment && one.part === part && one.at === at,
    ) ?? null;
  async function open() {
    asking = null;
    show();
    await refresh();
    if (!asking) draw();
  }
  /** Asks when to be reminded of `one`. `done` runs after it is set or turned off. */
  function ask(one, { isBack = false, done = null } = {}) {
    asking = { one, isBack };
    onSet = done;
    show();
  }

  const settingsCard = () => {
    const el = mk(doc, 'div', 'tk-settings-card');
    const row = mk(doc, 'div', 'tk-settings-chips');
    const go = (ev) => {
      ev.currentTarget.closest('dialog')?.close();
      void open();
    };
    row.append(button(say('manage'), 'tk-settings-chip', go));
    el.append(
      mk(doc, 'h3', 'tk-settings-card-title', say('title')),
      row,
      mk(doc, 'span', 'tk-settings-hint', say('hint')),
    );
    return el;
  };

  /** Starts looking for what is due. */
  function start() {
    doc.body.append(spoken);
    const look = () => {
      if (host.isReady?.() !== false || hasRead) void refresh();
    };
    look();
    const timer = setInterval(look, CHECK_MS);
    doc.addEventListener?.('visibilitychange', () => !doc.hidden && look());
    const notes = doc.getElementById('notesOverlayDialog');
    if (notes && win?.MutationObserver) {
      new win.MutationObserver(drawCard).observe(notes, { attributes: true, attributeFilter: ['open'] });
    }
    return () => clearInterval(timer);
  }
  return { open, ask, existing, refresh, settingsCard, start };
}

/** For the list of actions. */
export const remindersAction = (run) => ({
  id: 'app.reminders',
  scope: 'app',
  group: 'App',
  label: say('manage'),
  words: say('otherWords'),
  icon: 'bell',
  run,
});
