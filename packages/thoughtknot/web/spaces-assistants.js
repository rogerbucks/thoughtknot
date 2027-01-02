// Which assistant may use which workspace, on screen (#3553, docs/design/workspaces.md, "Assistants"). It draws in the window
// of spaces-ui.js. What gives an assistant more asks for the passkey or the access code again.

import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { createSender } from './spaces-again.js';
import { wordsFor } from './words.js';

const say = wordsFor('workspace-assistants', {
  before: '{name} can suggest notes without asking you',
  beforeAsks: 'Asks you each time',
  beforeHint:
    'It is an outside assistant from before there were workspaces. After "Ask me each time" it can not go back to this.',
  beforeKept: 'Can suggest notes without asking',
  beforeKeep: 'Leave it so',
  beforeAsk: 'Ask me each time',
  access: 'Assistants',
  accessOf: 'Assistants in {name}',
  address: 'Address',
  addressHere: 'This address works only for an assistant on this Mac.',
  addressHint:
    'In the settings of the assistant, add a connection (it can be called an MCP server) with this address and key. The key is shown only once.',
  allow: 'Allow for one hour',
  allowed: 'Allowed for one hour.',
  askJob: '{name} asks to {jobs}',
  askIn: 'In {name}',
  back: 'Back',
  can: 'Can use it',
  cannot: "Can't use it",
  change: 'Change {name}',
  copied: 'Copied.',
  copy: 'Copy the key',
  copyAddress: 'Copy the address',
  days: 'Works for',
  day: '{count} days',
  ended: 'Ended on {when}. Make a new one to go on.',
  ends: 'until {when}',
  finance: 'Use finance',
  financeAsk: 'May {name} use finance?',
  financeAskHint:
    'Spend, assets, contracts and Finance topics, but never private notes. Your answer counts in every workspace that it can use.',
  financeNoTopics:
    'There is no topic to mark yet. On the main page, under Topics, choose + New, then come back here. Notes without a topic of their own can not be marked.',
  financeTopics: 'Finance topics',
  financeTopicsHint:
    'An assistant without "Use finance" sees nothing of a marked topic. The app can not tell that any other note is about money.',
  everywhere: 'What you change here counts in every workspace that it can use: {names}.',
  give: 'Let it in',
  giveTitle: 'Let {name} in?',
  jobs: 'What it may do',
  mainTopic: 'General',
  lonely: 'It has no workspace any more, and can not get another one. Remove it, and make a new one.',
  loses: 'It loses its workspace, because that one takes only assistants that you trust.',
  losesJobs: 'It also loses the kinds of work that need trust.',
  levelFirst: 'Save this first. Then you can set what it may do.',
  make: 'Make it',
  name: 'Name',
  haveIt: 'I have copied it',
  new: 'New outside assistant',
  newHint: 'For an assistant outside this Mac. It reads only the topics that you pick.',
  noNow: 'It can not do that. It can ask again.',
  no: 'No',
  ask: 'Ask me',
  yes: 'Yes',
  notNow: 'Not now',
  none: 'No assistant can use this workspace.',
  off: 'Turn off',
  on: 'Turn on',
  offAll: 'Turn off everywhere',
  open: 'Other assistants on this Mac',
  outside: 'Outside assistants from before',
  remove: 'Remove',
  reads: 'Reads these topics: {topics}.',
  removeSure: "{name} loses its access at once, and can't come back with the same key.",
  removeTitle: 'Remove it?',
  save: 'Save',
  saved: 'Saved.',
  secret: 'Its key',
  strangerHint:
    "{space} takes only assistants that you trust. This lets in one that you don't, and from then on it takes others like it too. You can stop that later, under Assistants.",
  strangers: "This workspace also takes assistants that you don't trust.",
  strangersStop: 'Take only trusted ones',
  strangersSure: {
    one: '{names} loses this workspace for good, and needs a new key to come back.',
    other: '{names} lose this workspace for good, and need a new key to come back.',
  },
  tables: 'Make tables',
  take: 'Take it away',
  topics: 'Topics it may read',
  topicFirst: 'Pick at least one topic that it may read.',
  trust: 'How far do you trust it?',
  trusted: 'Trusted',
  trustedHint: 'You know it, such as Claude or Antigravity. It never sees private notes.',
  twoHint:
    'It can use another workspace too, so it can carry words from one to the other, also if a web page tells it to.',
  untrusted: 'Not trusted',
  untrustedHint: 'Anything else. It can read, and it asks you before it writes.',
  turnedOff: 'Turned off',
  upkeep: 'Run watchers, mail and backups',
  write: 'Write notes',
});
/** The same kinds of work inside a sentence. */
const inWords = wordsFor('workspace-assistant-jobs', {
  research: 'read',
  write: 'write notes',
  tables: 'make tables',
  finance: 'use finance',
  upkeep: 'run watchers, mail or backups',
});

const ROUTE = '/api/host/assistants';
const DAYS = [7, 30, 90, 365];
const SETTINGS = ['write', 'tables', 'finance', 'upkeep'];
const ANSWERS = ['no', 'ask', 'yes'];
/** One line for many assistants, for the first workspace only. */
const FOR_MANY = ['open', 'outside'];

/** `win` is the window with what it draws with, and `onChange` hears when the list of workspaces has to be read again. */
export function createAssistants({ doc, api, win, nameOf, spaces, onChange }) {
  const { button, pick, form, field, show, tell, attempt } = win;
  const sendChange = createSender({ doc, api, win });
  const NONE = { code: null, tokens: [] };
  let now = { assistants: [], accepts: {}, asks: [], fromBefore: NONE };
  const hint = (text) => mk(doc, 'p', 'tk-space-hint', text);
  const row = (...parts) => {
    const el = mk(doc, 'div', 'tk-help-do');
    el.append(...parts);
    return el;
  };
  const nameOfOne = ({ kind, name }) => (FOR_MANY.includes(kind) ? say(kind) : name);
  const findSpace = (code) => spaces().find((one) => one.code === code);
  const take = ({ assistants, accepts, asks, fromBefore = NONE }) => (now = { assistants, accepts, asks, fromBefore });
  const read = async () => take(await api(ROUTE));

  /** Sends a change, and asks who it is first when the app wants that. Null when the user stopped. */
  async function send(path, body, back) {
    const answer = await sendChange(`${ROUTE}${path}`, body, back);
    if (!answer) return null;
    take(answer);
    await onChange();
    return answer;
  }
  /** A change that ends on the screen that `after` draws. When it is refused, that screen says why. */
  const act = (path, body, after, said) => () =>
    void attempt(async () => {
      let answer;
      try {
        answer = await send(path, body, after);
      } catch (err) {
        after();
        throw err;
      }
      if (!answer) return;
      after();
      tell(say(said ?? 'saved'));
    });

  // --- What they ask ---

  /** A card for each question that is open. `after` draws the screen that they are on again. */
  function cards(after, code = null) {
    const asked = now.asks
      .filter((ask) => !code || ask.code === code)
      .map((ask) => {
        const one = now.assistants.find(({ id }) => id === ask.id);
        const space = findSpace(ask.code);
        if (!one || !space) return null;
        const card = mk(doc, 'section', 'tk-space-ask');
        const list = region().list(ask.jobs.map((job) => inWords(job)));
        const title = mk(doc, 'strong', '', say('askJob', { name: ask.name ?? nameOfOne(one), jobs: list }));
        const which = { code: ask.code, ...(ask.mark ? { mark: ask.mark } : {}) };
        const body = { ...which, jobs: ask.jobs };
        card.append(
          title,
          mk(doc, 'small', '', say('askIn', { name: nameOf(space) })),
          row(
            button(say('allow'), 'tk-less-btn is-main', act(`/${ask.id}/allow`, body, after, 'allowed')),
            button(say('notNow'), 'tk-less-btn', act(`/${ask.id}/refuse`, which, after, 'noNow')),
          ),
        );
        return card;
      })
      .filter(Boolean);
    return code && code !== now.fromBefore.code ? asked : [...asked, ...oldCards(after)];
  }

  const sayOld = (token, answer, after) => act('/before/say', { token, answer }, after);
  const oldButtons = ({ id, name }, after, answers) =>
    row(
      ...answers.map(([answer, words]) => {
        const b = button(say(words), 'tk-less-btn', sayOld(id, answer, after));
        b.setAttribute('aria-label', `${b.textContent}: ${name}`);
        return b;
      }),
    );
  /** One for each outside assistant from before that can still suggest notes without a card. */
  const oldCards = (after) =>
    now.fromBefore.tokens
      .filter(({ answer }) => answer === null)
      .map((one) => {
        const card = mk(doc, 'section', 'tk-space-ask');
        const answers = [
          ['ask', 'beforeAsk'],
          ['keep', 'beforeKeep'],
          ['off', 'off'],
        ];
        card.append(
          mk(doc, 'strong', '', say('before', { name: one.name })),
          mk(doc, 'small', '', say('beforeHint')),
          oldButtons(one, after, answers),
        );
        return card;
      });

  /** The same ones on the screen of their line, to change it later. */
  const oldList = (after) =>
    now.fromBefore.tokens.map((one) => {
      const line = mk(doc, 'div', 'tk-space-row');
      const words = mk(doc, 'span', 'tk-space-words');
      const does = say(one.answer === 'ask' ? 'beforeAsks' : 'beforeKept');
      words.append(mk(doc, 'strong', '', one.name), mk(doc, 'small', '', does));
      const answers = [['off', 'off']];
      if (one.answer !== 'ask') answers.unshift(['ask', 'beforeAsk']);
      line.append(words, oldButtons(one, after, answers));
      return line;
    });

  /** Asked once of each trusted one, and one at a time. "Ask me" is where it starts, and is an answer too. */
  function financeCard(code, after) {
    const open = now.assistants.filter((each) => each.isFinanceOpen && each.spaces.includes(code));
    // Antigravity first, which the user knows by name.
    const one = open.find(({ kind }) => kind === 'plugin') ?? open[0];
    if (!one) return null;
    const card = mk(doc, 'section', 'tk-space-ask');
    const name = nameOfOne(one);
    const answers = ANSWERS.map((answer) => {
      const b = button(say(answer), 'tk-less-btn', act(`/${one.id}/jobs`, { answers: { finance: answer } }, after));
      b.setAttribute('aria-label', `${b.textContent}: ${say('financeAsk', { name })}`);
      return b;
    });
    card.append(
      mk(doc, 'strong', '', say('financeAsk', { name })),
      mk(doc, 'small', '', say('financeAskHint')),
      row(...answers),
    );
    return card;
  }

  // --- The assistants of one workspace ---

  function lineOf(one, code) {
    if (one.expiresAt && Date.parse(one.expiresAt) <= Date.now())
      return say('ended', { when: region().dayOfInstant(one.expiresAt) });
    if (!one.isOn) return say('turnedOff');
    const parts = [say(one.level), say(one.spaces.includes(code) ? 'can' : 'cannot')];
    if (one.expiresAt) parts.push(say('ends', { when: region().dayOfInstant(one.expiresAt) }));
    return parts.join(' · ');
  }
  /** Each only where it can be of use: a token is for one workspace, and the lines for many are for the first one. */
  const canGive = (one) => one.kind !== 'token';
  const fits = (one, space) =>
    one.spaces.includes(space.code) ||
    (one.kind === 'token' ? one.spaces.length === 0 : one.kind === 'plugin' || space.isFirst);

  function drawList(code, back) {
    const space = findSpace(code);
    const again = () => drawList(code, back);
    const list = mk(doc, 'div', 'tk-space-list');
    for (const one of now.assistants.filter((each) => fits(each, space))) {
      const name = nameOfOne(one);
      const line = mk(doc, 'div', 'tk-space-row');
      const words = mk(doc, 'span', 'tk-space-words');
      words.append(mk(doc, 'strong', '', name), mk(doc, 'small', '', lineOf(one, code)));
      const hasIt = one.spaces.includes(code);
      line.append(words);
      // An outside one is for one workspace. It is turned off or removed on its own screen.
      if (canGive(one)) {
        const main = hasIt
          ? button(say('take'), 'tk-less-btn', act(`/${one.id}/take`, { code }, again))
          : button(say('give'), 'tk-less-btn', () => drawGive(one, code, again));
        main.setAttribute('aria-label', `${main.textContent}: ${name}`);
        line.append(main);
      }
      line.append(win.moreButton(say('change', { name }), () => void attempt(() => openOne(one, again))));
      list.append(line);
    }
    const isEmpty = !now.assistants.some((one) => one.isOn && one.spaces.includes(code));
    show(
      say('accessOf', { name: nameOf(space) }),
      back,
      ...cards(again, code),
      financeCard(code, again),
      isEmpty ? hint(say('none')) : null,
      list,
      now.accepts[code]?.includes('untrusted') && !space.isFirst ? strangers(code, again) : null,
      row(
        button(say('new'), 'tk-less-btn is-main', () => void attempt(() => drawNew(code, again))),
        button(say('financeTopics'), 'tk-less-btn', () => void attempt(() => drawFinance(code, again))),
      ),
    );
    win.focusFirst();
  }

  /** What the user once let in stays open for others like it, so here it can be closed again. */
  const strangers = (code, after) => {
    const box = mk(doc, 'div', '');
    box.append(
      hint(say('strangers')),
      row(button(say('strangersStop'), 'tk-less-btn', () => stopStrangers(code, after))),
    );
    return box;
  };

  /** An outside one that loses its workspace can't get it back, so its name is said first. */
  function stopStrangers(code, back) {
    const stop = act('/strangers/stop', { code }, back);
    const lost = now.assistants.filter((one) => one.level === 'untrusted' && one.spaces.includes(code)).map(nameOfOne);
    if (lost.length === 0) return stop();
    show(
      say('strangersStop'),
      back,
      mk(doc, 'p', '', say('strangersSure', { count: lost.length, names: region().list(lost) })),
      row(button(say('strangersStop'), 'tk-less-btn is-main', stop), button(say('back'), 'tk-less-btn', back)),
    );
    win.focusBack();
    return undefined;
  }

  /** Says what it means before it is given, when it means more than usual. */
  function drawGive(one, code, back) {
    const isStranger = !now.accepts[code]?.includes(one.level);
    const hasOther = one.spaces.length > 0;
    const give = act(`/${one.id}/give`, { code, ...(isStranger ? { isAccepted: true } : {}) }, back);
    if (!isStranger && !hasOther) return give();
    const go = button(say('give'), 'tk-less-btn is-main', give);
    show(
      say('giveTitle', { name: nameOfOne(one) }),
      back,
      isStranger ? mk(doc, 'p', '', say('strangerHint', { space: nameOf(findSpace(code)) })) : null,
      hasOther ? mk(doc, 'p', '', say('twoHint')) : null,
      row(go, button(say('back'), 'tk-less-btn', back)),
    );
    // Not on the button that gives: Enter pressed twice would then give access without reading this.
    win.focusBack();
    return undefined;
  }

  // --- One of them ---

  const trustPick = (chosen) =>
    pick(
      say('trust'),
      'trust',
      ['trusted', 'untrusted'].map((value) => ({ value, label: say(value), hint: say(`${value}Hint`) })),
      chosen,
    );

  /** The names of its topics are in its own workspace. */
  async function openOne({ id, spaces: [code], topics }, back) {
    if (!topics || !code) return void drawOne(id, back);
    // Also when that workspace can't be opened now, it must be possible to turn this one off.
    const { topics: there } = await api(`${ROUTE}/topics/${code}`).catch(() => ({ topics: [] }));
    const names = there.filter((one) => topics.includes(one.id)).map(({ title }) => title ?? say('mainTopic'));
    return void drawOne(id, back, names);
  }

  function drawOne(id, back, topics = []) {
    const one = now.assistants.find((each) => each.id === id);
    if (!one) return back();
    const again = () => drawOne(id, back, topics);
    const parts = [];
    if (one.kind === 'token' && one.spaces.length === 0) parts.push(hint(say('lonely')));
    else if (topics.length > 0) parts.push(hint(say('reads', { topics: region().list(topics) })));
    const names = one.spaces.map(findSpace).filter(Boolean).map(nameOf);
    // An outside one is for one workspace, so only the others can surprise somebody elsewhere.
    if (one.kind === 'plugin' && names.length > 0) parts.push(hint(say('everywhere', { names: region().list(names) })));
    const jobs = mk(doc, 'fieldset', 'tk-space-pick');
    jobs.append(mk(doc, 'legend', '', say('jobs')));
    const selects = {};
    for (const job of SETTINGS) {
      const { now: chosen, most } = one.jobs[job];
      const label = mk(doc, 'label', 'tk-space-job');
      const select = mk(doc, 'select', 'tk-space-field');
      for (const answer of ANSWERS.slice(0, ANSWERS.indexOf(most) + 1)) {
        const option = mk(doc, 'option', '', say(answer));
        option.value = answer;
        option.selected = answer === chosen;
        select.append(option);
      }
      select.value = chosen;
      select.disabled = most === 'no';
      selects[job] = select;
      label.append(mk(doc, 'span', '', say(job)), select);
      jobs.append(label);
    }
    // One on this Mac has no topics of its own, so it is trusted, or it is off.
    const trust = one.kind === 'token' ? trustPick(one.level) : null;
    const level = () => trust?.value() ?? one.level;
    if (trust) {
      const loses = hint('');
      // What it may do depends on how far it is trusted, so that is saved first.
      trust.box.onchange = () => {
        jobs.hidden = level() !== one.level;
        const hasPlace = one.spaces.every((code) => now.accepts[code]?.includes(level()));
        const said = hasPlace ? [] : ['loses'];
        if (level() === 'untrusted') said.push('losesJobs');
        loses.textContent = jobs.hidden ? [...said, 'levelFirst'].map((words) => say(words)).join(' ') : '';
      };
      trust.box.onchange();
      loses.setAttribute('role', 'status');
      parts.push(trust.box, loses);
    }
    parts.push(jobs);
    const save = async () => {
      const isLevel = level() !== one.level;
      const changed = SETTINGS.filter((job) => selects[job].value !== one.jobs[job].now);
      const answers = Object.fromEntries(changed.map((job) => [job, selects[job].value]));
      const isSame = !isLevel && changed.length === 0;
      const change = isLevel ? ['level', { level: level() }] : ['jobs', { answers }];
      if (!isSame && !(await send(`/${id}/${change[0]}`, change[1], draw))) return;
      again();
      tell(say('saved'));
    };
    const settings = form(parts, save, say('save'));
    const below = [];
    if (one.kind === 'outside') below.push(...oldList(again));
    const turn = one.isOn ? 'off' : 'on';
    const words = one.isOn && one.spaces.length > 1 ? 'offAll' : turn;
    const more = row(button(say(words), 'tk-less-btn', act(`/${id}/${turn}`, {}, again)));
    if (one.kind === 'token') more.append(button(say('remove'), 'tk-less-btn', () => drawRemove(one, back, again)));
    const draw = () => {
      show(nameOfOne(one), back, settings, ...below, more);
      win.focusBack();
    };
    return draw();
  }

  function drawRemove(one, after, back) {
    const go = button(say('remove'), 'tk-less-btn is-main', act(`/${one.id}/remove`, {}, after));
    show(
      say('removeTitle'),
      back,
      mk(doc, 'p', '', say('removeSure', { name: nameOfOne(one) })),
      row(go, button(say('back'), 'tk-less-btn', back)),
    );
    win.focusBack();
  }

  // --- The topics that are about money ---

  /** A box to tick, and the words beside it. */
  function tick(value, words, isOn) {
    const line = mk(doc, 'label', 'tk-space-look');
    const check = mk(doc, 'input');
    Object.assign(check, { type: 'checkbox', value, checked: isOn });
    line.append(check, mk(doc, 'span', 'tk-space-words', words));
    return { line, check };
  }

  async function drawFinance(code, back) {
    const { topics } = await api(`${ROUTE}/topics/${code}`);
    const box = mk(doc, 'fieldset', 'tk-space-pick');
    box.append(mk(doc, 'legend', '', say('financeTopics')));
    // The notes that have no topic of their own can't be marked.
    const boxes = topics
      .filter(({ id }) => id !== 'workspace-main')
      .map(({ id, title, isFinance }) => {
        const { line, check } = tick(id, title, isFinance);
        box.append(line);
        return check;
      });
    const save = async () => {
      const marked = boxes.filter((one) => one.checked).map((one) => one.value);
      if (!(await send(`/finance-topics/${code}`, { topics: marked }, draw))) return;
      back();
      tell(say('saved'));
    };
    const all = boxes.length ? form([box], save, say('save')) : hint(say('financeNoTopics'));
    const draw = () => {
      show(say('financeTopics'), back, hint(say('financeTopicsHint')), all);
      win.focusBack();
    };
    draw();
  }

  // --- A new outside assistant ---

  async function drawNew(code, back) {
    const { topics } = await api(`${ROUTE}/topics/${code}`);
    const { label, input } = field(say('name'), '');
    input.required = true;
    const trust = trustPick('untrusted');
    const isStranger = () => !now.accepts[code]?.includes(trust.value());
    const stranger = mk(doc, 'p', '', say('strangerHint', { space: nameOf(findSpace(code)) }));
    trust.box.onchange = () => void (stranger.hidden = !isStranger());
    stranger.setAttribute('role', 'status');
    trust.box.onchange();
    const box = mk(doc, 'fieldset', 'tk-space-pick');
    box.append(mk(doc, 'legend', '', say('topics')));
    const boxes = topics.map(({ id, title }) => {
      const { line, check } = tick(id, title ?? say('mainTopic'), false);
      box.append(line);
      return check;
    });
    const days = mk(doc, 'select', 'tk-space-field');
    for (const count of DAYS) {
      const option = mk(doc, 'option', '', say('day', { count }));
      option.value = String(count);
      option.selected = count === 30;
      days.append(option);
    }
    const until = mk(doc, 'label', 'tk-space-label', say('days'));
    until.append(days);
    const make = async () => {
      if (!boxes.some((one) => one.checked)) {
        tell(say('topicFirst'));
        boxes[0].focus();
        return;
      }
      const level = trust.value();
      const body = {
        name: input.value,
        level,
        code,
        days: Number(days.value) || 30,
        topics: boxes.filter((one) => one.checked).map((one) => one.value),
        // Only when the screen said that it opens the workspace to more than it takes now.
        ...(stranger.hidden ? {} : { isAccepted: true }),
      };
      const made = await send('', body, draw);
      if (made) drawSecret(made.secret, back);
    };
    const all = form([label, trust.box, stranger, box, until], make, say('make'));
    // What was filled in is still there when the user comes back from the question who they are.
    const draw = () => {
      show(say('new'), back, hint(say('newHint')), all);
      input.focus();
    };
    draw();
  }

  /** The secret is on the screen only until the user goes on. The window stays, so a slip doesn't lose it. */
  function drawSecret(secret, back) {
    const shown = (words, value) => {
      const { label, input } = field(words, value);
      input.readOnly = true;
      input.onfocus = () => input.select?.();
      return label;
    };
    const url = `${doc.defaultView.location.origin}/mcp/external`;
    const address = shown(say('address'), url);
    win.hold(true);
    const end = () => {
      win.hold(false);
      back();
    };
    const copyButton = (words, cls, value) =>
      button(
        say(words),
        cls,
        () =>
          void attempt(async () => {
            await doc.defaultView.navigator.clipboard.writeText(value);
            tell(say('copied'));
          }),
      );
    const copy = copyButton('copy', 'tk-less-btn is-main', secret);
    const isLocal = /^(?:localhost|127\.|\[::1\])/.test(doc.defaultView.location.hostname ?? '');
    show(
      say('new'),
      null,
      mk(doc, 'p', '', say('addressHint')),
      address,
      isLocal ? hint(say('addressHere')) : null,
      shown(say('secret'), secret),
      row(copy, copyButton('copyAddress', 'tk-less-btn', url), button(say('haveIt'), 'tk-less-btn', end)),
    );
    copy.focus();
  }

  return {
    read,
    cards,
    title: () => say('access'),
    open: async (code, back) => {
      await read();
      drawList(code, back);
    },
  };
}
