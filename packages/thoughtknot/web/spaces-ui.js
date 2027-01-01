// Workspaces on screen (#3553, docs/design/workspaces.md, "Opening and switching"). The name of this one is always in the top
// bar. Pressing it opens a window with all of them. Only in the browser: a pane of an assistant has no `api`.

import { icon, mk } from './note-screen-menus.js';
import { createAssistants } from './spaces-assistants.js';
import { createCopyScreens, offerMove } from './spaces-copy.js';
import { createKeyScreens } from './spaces-key.js';
import { createWorkflowScreen } from './spaces-workflow.js';
import { region } from './region.js';
import { mark, showSpaceName } from './space-name.js';
import { wordsFor } from './words.js';

const say = wordsFor('workspaces', {
  add: 'New workspace',
  archive: 'Archive',
  asks: '{name}. An assistant asks for your OK.',
  archived: 'Archived',
  archivedNow: '{name} is archived. No assistant can use it.',
  archiveHint:
    'An archived workspace is at the end of the list, and no assistant can use it. A backup is made first. You can open it again.',
  back: 'Back',
  backedUp: 'Backed up {when}',
  backups: 'Go back to a backup',
  backupsHint:
    'What you changed since then is not in it. The notes from now are kept in a folder beside it, until you delete that.',
  bad: 'The last backup did not work',
  busy: 'Busy. Try again in a moment.',
  change: 'Change {name}',
  check: 'Check it again',
  checked: '{name} is well again.',
  client: 'Client or confidential',
  clientHint: 'Research notes. No assistant can use it until you say so.',
  close: 'Close',
  colour: 'Colour',
  failed: 'That did not work. {why}',
  find: 'Find a workspace',
  gaps: 'Backed up {when}, but some files were left out',
  here: 'You are here',
  keySaved: 'I have saved it',
  keyShown:
    'Save this recovery key now, for example in your password manager. It opens only these private notes, when you forget the passphrase. It is shown only once. Your workspaces have another key.',
  keyTitle: 'Recovery key of these private notes',
  kind: 'What is it for?',
  locked: 'Locked workspace {number}',
  lockedName: 'Its name is private too. Open its private notes to see or change it.',
  look: 'Name and colour',
  make: 'Make it',
  name: 'Name',
  needRepair: 'Workspaces need repair',
  needsKey: 'Needs its recovery key',
  noBackup: 'No backup yet',
  noBackups:
    'There is no backup to go back to yet. One is made each time backups run by themselves on this Mac. Check my app says whether they do.',
  noName: 'A workspace without a name',
  none: 'Nothing by that name.',
  notReady: 'Needs repair',
  passphrase: 'Passphrase',
  passphraseHint: 'At least 14 characters. You type it to open the notes.',
  personal: 'Personal',
  personalHint: 'Research notes, and private notes if you want them.',
  private: 'Only private notes',
  privateHint: 'Locked with a passphrase, and its name too. No assistant can ever use it.',
  privateNotes: 'Private notes, {when}',
  reopen: 'Open again',
  reopened: '{name} is back. Assistants have to be given it again.',
  researchNotes: 'Research notes, {when}',
  restore: 'Use this one',
  restored: '{name} is as it was {when}.',
  restoredChecked:
    '{name} is as it was {when}. It uses changes by assistants after you check them, because its setting from before could not be read. You can change that.',
  restoredOpen: 'Open it',
  restoreSure: 'Put back the notes from {when}?',
  save: 'Save',
  saved: 'Saved.',
  switchTo: 'Workspace: {name}. Switch or make another.',
  search: 'switch client vault new archive backup restore',
  stay: 'Stay here',
  switchNow: 'Switch',
  symbol: 'Symbol',
  title: 'Workspaces',
  unsaved: 'Not everything is saved',
  unsavedKept: 'What you typed here waits in {name}. You see it again when you come back.',
  unsavedLost: 'What you typed here is lost when you switch. Save it first.',
  tooDamaged: 'Damaged, so it can not be used',
  walls: 'Notes and search of one never reach another. An assistant uses only the ones that you give it.',
});

/** The words of the choices, for people who don't see the colour or the shape. */
const looks = wordsFor('workspace-looks', {
  blue: 'Blue',
  green: 'Green',
  amber: 'Amber',
  purple: 'Purple',
  teal: 'Teal',
  red: 'Red',
  pink: 'Pink',
  grey: 'Grey',
  circle: 'Circle',
  square: 'Square',
  triangle: 'Triangle',
  diamond: 'Diamond',
  star: 'Star',
  hexagon: 'Hexagon',
  leaf: 'Leaf',
});

const ROUTE = '/api/host/spaces';
const FIND_FROM = 8;

const whenOf = (iso) => region().moment(iso);

/** What one line of the list says under the name. */
export function lineOf(one, codeNow) {
  if (one.needsKey) return say('needsKey');
  if (one.state === 'repair') return say('notReady');
  if (one.state !== 'ready' && one.state !== 'archived') return say('busy');
  if (one.code === codeNow) return say('here');
  if (one.isFirst) return '';
  const { backup } = one;
  if (!backup?.goodAt) return say(backup && !backup.ok ? 'bad' : 'noBackup');
  if (!backup.ok) return say('bad');
  return say(backup.missingFiles || backup.unsealedFiles ? 'gaps' : 'backedUp', { when: whenOf(backup.goodAt) });
}

/**
 * `api(url, { method, body })` asks the app. `go(address)` loads another page. `space` is `__TK_SPACE__`, which knows the
 * workspace of this page, and `saving` whether all that was typed on it is saved. Returns the button for the top bar, and what the list of actions gets.
 */
export function createSpaces({ doc, api, setStatus, go, saving = null, space = globalThis.__TK_SPACE__ }) {
  let all = [];
  let choices = { colours: [], symbols: [] };
  let ui = null;
  let opener = null;
  let isBusy = false;
  let fault = null;
  let isKeySaved = true;
  /** While the window shows something that is shown only once, a press beside it or Escape doesn't close it. */
  let isHeld = false;
  /** A page that lets go of its private notes keeps only a window that is held (`stays` in app.js). */
  function hold(on) {
    isHeld = on;
    ui.dialog.classList.toggle('is-held', on);
    ui.shut.hidden = on;
  }
  /** One with only private notes has no name on the screen while it is locked, so it is told apart by a number. */
  const nameOf = (one) => {
    if (one.name) return one.name;
    if (!one.isPrivateOnly) return say('noName');
    return say('locked', { number: all.filter((each) => each.isPrivateOnly).indexOf(one) + 1 });
  };
  const here = () => all.find((one) => one.code === space?.code) ?? all.find((one) => one.isFirst);

  const chip = mk(doc, 'button', 'tk-space-chip');
  chip.type = 'button';
  chip.hidden = true;
  chip.dataset.k = 'space';
  chip.setAttribute('aria-haspopup', 'dialog');
  chip.onclick = () => void open();
  const hasAsks = () => all.some((one) => one.asks > 0);

  function drawChip() {
    const one = here();
    chip.hidden = !one && !fault;
    chip.textContent = '';
    if (fault) {
      chip.append(icon(doc, 'tools'), mk(doc, 'span', 'tk-space-name', say('needRepair')));
      chip.title = say('needRepair');
      chip.setAttribute('aria-label', chip.title);
    }
    showSpaceName(doc, one && all.length > 1 ? { ...one, name: nameOf(one) } : null);
    if (!one) return;
    chip.append(mark(doc, one), mk(doc, 'span', 'tk-space-name', nameOf(one)));
    if (hasAsks()) chip.append(icon(doc, 'bell'));
    chip.append(icon(doc, 'opened'));
    chip.title = say(hasAsks() ? 'asks' : 'switchTo', { name: nameOf(one) });
    chip.setAttribute('aria-label', chip.title);
  }
  function take(answer) {
    if (!answer?.isOn) return false;
    all = answer.spaces;
    fault = answer.fault ?? null;
    choices = answer.looks ?? choices;
    isKeySaved = answer.isKeySaved ?? true;
    drawChip();
    return true;
  }
  const refresh = async () => take(await api(ROUTE, { skipAuthPrompt: true }));
  const post = (path, body) => api(`${ROUTE}${path}`, { method: 'POST', body });

  const button = (text, cls, run) => {
    const b = mk(doc, 'button', cls, text);
    b.type = 'button';
    b.onclick = run;
    return b;
  };
  const tell = (text) => (ui.said.textContent = text);
  /** One at a time. What went wrong is said in the window, and nothing in it is lost. */
  async function attempt(run) {
    if (isBusy) return;
    isBusy = true;
    tell('');
    ui.dialog.setAttribute('aria-busy', 'true');
    try {
      await run();
    } catch (err) {
      tell(say('failed', { why: err.message }));
    } finally {
      isBusy = false;
      ui.dialog.removeAttribute('aria-busy');
    }
  }
  /** Waits for an answer inside something that `attempt` runs. Closing the window is no answer. */
  async function question(draw) {
    isBusy = false;
    ui.dialog.removeAttribute('aria-busy');
    let stop;
    try {
      return await new Promise((resolve) => {
        stop = () => resolve(null);
        ui.dialog.addEventListener('close', stop);
        draw(resolve);
      });
    } finally {
      ui.dialog.removeEventListener('close', stop);
      isBusy = true;
    }
  }
  /** Another workspace is another page, so nothing of this one stays in memory. */
  const switchTo = (one, isSure = false) => {
    if (one.code === here()?.code) return void ui.dialog.close();
    if (!isSure && saving && saving.state() !== 'saved') return void drawUnsaved(one);
    const { pathname } = doc.defaultView.location;
    // The shared app shows research only.
    go(`/s/${one.code}${/\/app\/?$/.test(pathname) && !one.isPrivateOnly ? '/app' : '/'}`);
  };

  function show(title, back, ...parts) {
    ui.title.textContent = title;
    ui.back.hidden = !back;
    ui.back.onclick = back;
    ui.shut.hidden = isHeld;
    ui.body.textContent = '';
    ui.body.append(...parts.filter(Boolean));
    tell('');
  }

  // --- All of them ---

  function rowOf(one) {
    const row = mk(doc, 'div', 'tk-space-row');
    const isShut = one.state !== 'ready';
    const main = button('', 'tk-space-open', () => switchTo(one));
    const words = mk(doc, 'span', 'tk-space-words');
    words.append(mk(doc, 'strong', '', nameOf(one)), mk(doc, 'small', '', lineOf(one, here()?.code)));
    main.append(mark(doc, one), words);
    main.disabled = isShut;
    if (one.code === here()?.code) main.setAttribute('aria-current', 'page');
    row.append(
      main,
      moreButton(say('change', { name: nameOf(one) }), () => drawOne(one.code)),
    );
    return row;
  }
  function drawAll() {
    if (fault) return keys.drawFault(fault);
    const cards = hasAsks() ? assistants.cards(drawAll) : [];
    // One thing to decide at a time, so what an assistant asks comes first.
    if (cards.length === 0 && !isKeySaved && all.some((one) => !one.isFirst)) cards.push(keys.card(drawAll));
    const list = mk(doc, 'div', 'tk-space-list');
    const fill = (typed = '') => {
      const wanted = typed.trim().toLocaleLowerCase();
      const some = all.filter((one) => nameOf(one).toLocaleLowerCase().includes(wanted));
      const archived = some.filter((one) => one.state === 'archived');
      list.textContent = '';
      list.append(...some.filter((one) => one.state !== 'archived').map(rowOf));
      if (archived.length) list.append(mk(doc, 'h3', 'tk-palette-group', say('archived')), ...archived.map(rowOf));
      if (some.length === 0) list.append(mk(doc, 'p', 'tk-space-hint', say('none')));
    };
    let find = null;
    if (all.length >= FIND_FROM) {
      find = mk(doc, 'input', 'tk-space-field');
      Object.assign(find, { type: 'text', autocomplete: 'off', placeholder: say('find') });
      find.setAttribute('aria-label', say('find'));
      find.oninput = () => fill(find.value);
    }
    fill();
    const foot = mk(doc, 'div', 'tk-help-do');
    // One main button at a time: a card that asks for something has it.
    const asks = cards.some((card) => card.querySelector('.is-main'));
    foot.append(button(say('add'), asks ? 'tk-less-btn' : 'tk-less-btn is-main', drawNew));
    show(say('title'), null, ...cards, find, list, mk(doc, 'p', 'tk-space-hint', say('walls')), foot);
    (find ?? ui.body.querySelector('[aria-current], .tk-space-open'))?.focus();
    return undefined;
  }

  function drawUnsaved(one) {
    const foot = mk(doc, 'div', 'tk-help-do');
    foot.append(
      button(say('stay'), 'tk-less-btn is-main', () => ui.dialog.close()),
      button(say('switchNow'), 'tk-less-btn', () => switchTo(one, true)),
    );
    const words = saving.isKept() ? say('unsavedKept', { name: nameOf(here()) }) : say('unsavedLost');
    show(say('unsaved'), drawAll, mk(doc, 'p', '', words), foot);
    foot.firstChild.focus();
  }

  // --- A new one ---

  const nameField = (value) => field(say('name'), value);
  function field(title, value, type = 'text') {
    const label = mk(doc, 'label', 'tk-space-label', title);
    const input = mk(doc, 'input', 'tk-space-field');
    Object.assign(input, { type, value, maxLength: 80, autocomplete: 'off' });
    label.append(input);
    return { label, input };
  }
  /** One choice of a few, with the arrow keys and Tab as in any form. */
  function pick(legend, name, options, chosen) {
    const box = mk(doc, 'fieldset', 'tk-space-pick');
    const inputs = [];
    box.append(mk(doc, 'legend', '', legend));
    for (const { value, label, hint, sign } of options) {
      const row = mk(doc, 'label', hint ? 'tk-space-kind' : 'tk-space-look');
      const input = mk(doc, 'input');
      Object.assign(input, { type: 'radio', name: `tk-space-${name}`, value, checked: value === chosen });
      inputs.push(input);
      const words = mk(doc, 'span', 'tk-space-words', hint ? null : label);
      if (hint) words.append(mk(doc, 'strong', '', label), mk(doc, 'small', '', hint));
      row.append(input, ...(sign ? [sign] : []), words);
      box.append(row);
    }
    return { box, value: () => inputs.find((one) => one.checked)?.value };
  }
  function form(parts, submit, label) {
    const el = mk(doc, 'form', 'tk-space-form');
    const go = mk(doc, 'button', 'tk-less-btn is-main', label);
    go.type = 'submit';
    const foot = mk(doc, 'div', 'tk-help-do');
    foot.append(go);
    el.append(...parts, foot);
    el.onsubmit = (ev) => {
      ev.preventDefault();
      void attempt(submit);
    };
    return el;
  }
  function drawNew() {
    const { label, input } = nameField('');
    input.required = true;
    const kinds = ['client', 'personal', 'private'].map((value) => ({
      value,
      label: say(value),
      hint: say(`${value}Hint`),
    }));
    const kind = pick(say('kind'), 'kind', kinds, 'client');
    const pass = field(say('passphrase'), '', 'password');
    Object.assign(pass.input, { autocomplete: 'new-password', maxLength: 1000, minLength: 14 });
    pass.label.append(mk(doc, 'small', '', say('passphraseHint')));
    const isPrivate = () => kind.value() === 'private';
    kind.box.onchange = () => {
      pass.label.hidden = !isPrivate();
      pass.input.required = isPrivate();
    };
    kind.box.onchange();
    const make = async () => {
      const body = { name: input.value, kind: kind.value() };
      // Private notes open in one workspace at a time, so this can lock those of this page before the key is here.
      hold(isPrivate());
      let made = {};
      try {
        made = await post('', isPrivate() ? { ...body, passphrase: pass.input.value } : body);
      } finally {
        if (!made.recoveryKey) hold(false);
      }
      pass.input.value = '';
      return made.recoveryKey ? drawKeyOnce(made) : switchTo({ code: made.code });
    };
    show(say('add'), drawAll, form([label, kind.box, pass.label], make, say('make')));
    input.focus();
  }

  /** The recovery key of private notes. It is not kept anywhere, so there is no way back from here. */
  function drawKeyOnce({ code, recoveryKey }) {
    const foot = mk(doc, 'div', 'tk-help-do');
    foot.append(
      button(say('keySaved'), 'tk-less-btn is-main', () => {
        hold(false);
        switchTo({ code, isPrivateOnly: true });
      }),
    );
    show(say('keyTitle'), null, mk(doc, 'p', '', say('keyShown')), mk(doc, 'code', 'tk-space-code', recoveryKey), foot);
    foot.firstChild.focus();
  }

  // --- One of them ---

  function drawOne(code) {
    const one = all.find((each) => each.code === code);
    if (!one) return drawAll();
    const name = nameOf(one);
    const { label, input } = nameField(one.name ?? '');
    const isHidden = one.isPrivateOnly && !one.name;
    const colour = pick(
      say('colour'),
      'colour',
      choices.colours.map((value) => ({ value, label: looks(value), sign: mark(doc, { ...one, colour: value }) })),
      one.colour,
    );
    const symbol = pick(
      say('symbol'),
      'symbol',
      choices.symbols.map((value) => ({ value, label: looks(value), sign: mark(doc, { ...one, symbol: value }) })),
      one.symbol,
    );
    const picked = () => ({ colour: colour.value(), symbol: symbol.value() });
    const save = async () => {
      take(await post(`/${code}/look`, { ...(isHidden ? {} : { name: input.value }), ...picked() }));
      drawAll();
      tell(say('saved'));
    };
    const act = (path, said) => () =>
      attempt(async () => {
        take(await post(`/${code}/${path}`, {}));
        drawAll();
        tell(say(said, { name }));
      });
    const more = mk(doc, 'div', 'tk-help-do');
    const isShut = one.state === 'archived';
    if (!one.isFirst && !isShut)
      more.append(button(say('backups'), 'tk-less-btn', () => void attempt(() => drawBackups(one))));
    if (!isShut && one.holds.includes('research')) {
      more.append(button(assistants.title(), 'tk-less-btn', () => openAssistants(one.code)));
      if (one.state === 'ready') {
        const run = () => void attempt(() => flow.open(code, () => drawOne(code)));
        more.append(button(flow.title(), 'tk-less-btn', run));
      }
    }
    if (one.state === 'repair' && !one.needsKey)
      more.append(button(say('check'), 'tk-less-btn is-main', act('check', 'checked')));
    if (one.needsKey) more.append(button(keys.typeIt(), 'tk-less-btn', () => keys.drawType(() => drawOne(code))));
    if (isShut) more.append(button(say('reopen'), 'tk-less-btn', act('reopen', 'reopened')));
    else if (one.state === 'ready') more.append(button(say('archive'), 'tk-less-btn', act('archive', 'archivedNow')));
    const settings = form(
      [isHidden ? mk(doc, 'p', 'tk-space-hint', say('lockedName')) : label, colour.box, symbol.box],
      save,
      say('save'),
    );
    // One that needs a look has that as its main button.
    if (more.querySelector('.is-main')) settings.querySelector('.is-main').className = 'tk-less-btn';
    show(name, drawAll, settings, more, isShut ? null : mk(doc, 'p', 'tk-space-hint', say('archiveHint')));
    (isHidden ? ui.back : input).focus();
    return undefined;
  }

  const openAssistants = (code) => void attempt(() => assistants.open(code, () => drawOne(code)));
  const moreButton = (words, run) => {
    const more = button('', 'tk-less-btn is-icon', run);
    more.setAttribute('aria-label', words);
    more.title = words;
    more.append(icon(doc, 'more'));
    return more;
  };
  const win = { button, pick, form, field, show, attempt, question, moreButton };
  Object.assign(win, {
    tell: (text) => tell(text),
    focusBack: () => ui.back.focus(),
    hold,
    onClose: (run) => ui.dialog.addEventListener('close', run, { once: true }),
    close: () => ui.dialog.close(),
    focusMain: () => ui.body.querySelector('.is-main')?.focus(),
    focusFirst: () => (ui.body.querySelector('button') ?? ui.back).focus(),
  });
  const assistants = createAssistants({ doc, api, win, nameOf, spaces: () => all, onChange: refresh });
  createCopyScreens({
    doc,
    api,
    win,
    nameOf,
    here,
    spaces: () => all,
    refresh,
    openWindow: (draw) => open(draw),
    go,
    saving,
  });
  const flow = createWorkflowScreen({ doc, api, win });
  /** After a repair the page still shows what it had, so it is loaded again when the window closes. */
  const onDone = (answer, words) => {
    const wasShut = fault !== null;
    take(answer);
    drawAll();
    tell(words);
    if (wasShut) win.onClose(() => go(`${doc.defaultView.location.pathname}`));
  };
  const keys = createKeyScreens({ doc, api, win, onDone });

  async function drawBackups(one) {
    let found = { research: [], private: [] };
    try {
      found = await api(`${ROUTE}/${one.code}/backups`);
    } catch (err) {
      if (err.status !== 404) throw err;
    }
    const list = mk(doc, 'div', 'tk-space-list');
    for (const half of ['research', 'private']) {
      for (const { id, createdAt, isDamaged } of found[half]) {
        const when = whenOf(createdAt);
        const row = mk(doc, 'div', 'tk-space-row');
        const words = mk(doc, 'span', 'tk-space-words');
        words.append(mk(doc, 'strong', '', say(half === 'research' ? 'researchNotes' : 'privateNotes', { when })));
        if (isDamaged) words.append(mk(doc, 'small', '', say('tooDamaged')));
        const use = button(say('restore'), 'tk-less-btn', () => drawSure(one, half, id, when));
        use.disabled = isDamaged;
        use.setAttribute('aria-label', `${say('restore')}: ${when}`);
        row.append(words, use);
        list.append(row);
      }
    }
    const isEmpty = list.children.length === 0;
    show(say('backups'), () => drawOne(one.code), isEmpty ? mk(doc, 'p', 'tk-space-hint', say('noBackups')) : list);
    ui.back.focus();
  }

  function drawSure(one, half, id, when) {
    const back = () => void attempt(() => drawBackups(one));
    const run = () =>
      attempt(async () => {
        const answer = await post(`/${one.code}/restore`, { [half]: id });
        take(answer);
        const said = say(answer.isNowChecked ? 'restoredChecked' : 'restored', { name: nameOf(one), when });
        // What this page shows is from before.
        if (one.code === here()?.code) {
          const open = () => go(doc.defaultView.location.href);
          if (!answer.isNowChecked) return open();
          // It has to be read before the page loads again, and nothing on the page from before can be used until then.
          hold(true);
          const next = button(say('restoredOpen'), 'tk-less-btn is-main', open);
          const why = mk(doc, 'p', '', said);
          why.id = 'tk-space-stricter';
          // Read out with the button, which is where a screen reader is.
          next.setAttribute('aria-describedby', why.id);
          show(nameOf(one), null, why, next);
          return next.focus();
        }
        drawAll();
        return tell(said);
      });
    const foot = mk(doc, 'div', 'tk-help-do');
    foot.append(button(say('restore'), 'tk-less-btn is-main', run), button(say('back'), 'tk-less-btn', back));
    show(
      nameOf(one),
      back,
      mk(doc, 'p', '', say('restoreSure', { when })),
      mk(doc, 'p', 'tk-space-hint', say('backupsHint')),
      foot,
    );
    foot.firstChild.focus();
  }

  // --- The window ---

  function build() {
    const dialog = mk(doc, 'dialog', 'tk-palette tk-help tk-spaces');
    const head = mk(doc, 'div', 'tk-space-head');
    const back = button('', 'tk-less-btn is-icon', null);
    back.setAttribute('aria-label', say('back'));
    back.append(icon(doc, 'back'));
    const title = mk(doc, 'h2', 'tk-help-title');
    title.id = 'tk-spaces-title';
    dialog.setAttribute('aria-labelledby', title.id);
    const shut = button('', 'tk-palette-close', () => dialog.close());
    shut.setAttribute('aria-label', say('close'));
    shut.append(icon(doc, 'close'));
    head.append(back, title, shut);
    const body = mk(doc, 'div', 'tk-help-body');
    const said = mk(doc, 'p', 'tk-palette-said');
    said.setAttribute('role', 'status');
    dialog.append(head, body, said);
    dialog.addEventListener('click', (ev) => ev.target === dialog && !isHeld && dialog.close());
    dialog.addEventListener('cancel', (ev) => isHeld && ev.preventDefault());
    dialog.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (isHeld && ev.key === 'Escape') ev.preventDefault();
    });
    dialog.addEventListener('close', () => opener?.isConnected && opener.focus?.());
    doc.body.append(dialog);
    ui = { dialog, back, title, body, said, shut };
  }
  /** `draw` shows something else than the list. */
  async function open(draw = drawAll) {
    if (!ui) build();
    if (ui.dialog.open) return;
    opener = doc.activeElement;
    try {
      if (!(await refresh())) return;
      if (hasAsks()) await assistants.read();
    } catch (err) {
      setStatus(say('failed', { why: err.message }));
      return;
    }
    ui.dialog.showModal();
    draw();
  }

  const action = {
    id: 'app.workspaces',
    scope: 'app',
    group: 'Go to',
    label: say('title'),
    words: say('search'),
    icon: 'layout',
    state: () => (chip.hidden ? null : { off: '' }),
    run: () => open(),
  };
  return { chip, action, refresh, open, needsRepair: () => fault !== null };
}

/** Puts the name in the top bar of either app. Without workspaces, or without a sign-in, nothing is there. */
export function startSpaces({ doc, api, setStatus, saving }) {
  if (!api) return null;
  const go = (address) => doc.defaultView.location.assign(address);
  const spaces = createSpaces({ doc, api, setStatus, go, saving });
  doc.getElementById('spaceSlot')?.append(spaces.chip);
  let isRead = false;
  const read = async () => {
    if (isRead) return;
    isRead = true;
    await spaces.refresh().catch(() => (isRead = false));
    // No notes can be shown until it is mended, so the page doesn't wait for the user to find the button.
    if (spaces.needsRepair()) await spaces.open();
  };
  doc.defaultView?.addEventListener?.('tk-signed-in', () => void read());
  // The name of one with only private notes comes and goes with them.
  doc.defaultView?.addEventListener?.('tk-private-opened', () => void spaces.refresh().catch(() => {}));
  doc.addEventListener?.('tk-note-saved', ({ detail }) => offerMove(doc, detail.id));
  // An assistant that needs an OK says so to the user, who then comes here.
  doc.addEventListener?.('visibilitychange', () => {
    if (isRead && !doc.hidden) void spaces.refresh().catch(() => {});
  });
  return spaces;
}
