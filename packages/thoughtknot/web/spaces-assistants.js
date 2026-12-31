// Which assistant may use which workspace, on screen (#3553, docs/design/workspaces.md, "Assistants"). It draws in the window
// of spaces-ui.js. What gives an assistant more asks for the passkey or the access code again.

import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('workspace-assistants', {
  before: '{name} can suggest notes without asking you',
  beforeAsks: 'Asks you each time',
  beforeHint: 'It is an outside assistant from before there were workspaces.',
  beforeKept: 'Can suggest notes without asking',
  beforeKeep: 'Leave it so',
  beforeAsk: 'Ask me each time',
  access: 'Assistants',
  accessOf: 'Assistants in {name}',
  addressHint: 'Give this to the assistant now. It is shown only once.',
  allow: 'Allow for one hour',
  allowed: 'Allowed for one hour.',
  askJob: '{name} asks to {jobs}',
  askIn: 'In {name}',
  back: 'Back',
  can: 'Can use it',
  cannot: "Can't use it",
  change: 'Change {name}',
  code: 'Access code',
  codeHint: 'The one that you sign in with.',
  codeTitle: 'Is it you?',
  copied: 'Copied.',
  copy: 'Copy',
  days: 'Works for',
  day: '{count} days',
  ends: 'until {when}',
  finance: 'Use finance',
  give: 'Let it in',
  giveTitle: 'Let {name} in?',
  go: 'Go on',
  jobs: 'What it may do',
  mainTopic: 'General',
  make: 'Make it',
  name: 'Name',
  new: 'New outside assistant',
  newHint: 'For an assistant outside this Mac. It reads only the topics that you pick.',
  no: 'No',
  ask: 'Ask me',
  yes: 'Yes',
  notNow: 'Not now',
  none: 'No assistant can use this workspace.',
  off: 'Turn off',
  on: 'Turn on',
  open: 'Assistants on this Mac without a key',
  outside: 'Outside assistants from before',
  remove: 'Remove',
  removeSure: "Remove {name}? It loses its access at once, and can't come back with the same key.",
  removeTitle: 'Remove it?',
  saved: 'Saved.',
  secret: 'Its key',
  strangerHint: "{space} takes only assistants that you trust. This lets in one that you don't.",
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
  untrustedHint: 'Anything else. It reads only, and asks before it writes.',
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

/** The browser asks for the passkey. Null when the user said no, or there is none here. */
const passkeyFor = (again) => globalThis.__TK_PASSKEYS__?.answerAgain(again) ?? null;

/** `win` is the window with what it draws with, and `onChange` hears when the list of workspaces has to be read again. */
export function createAssistants({ doc, api, win, nameOf, spaces, onChange, askPasskey = passkeyFor }) {
  const { button, pick, form, field, show, tell, attempt } = win;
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

  /** The access code, for who has no passkey here. `back` draws the screen from before. */
  const askCode = (back) =>
    win.question((answer) => {
      const { label, input } = field(say('code'), '', 'password');
      const stop = () => {
        back();
        answer(null);
      };
      show(
        say('codeTitle'),
        stop,
        hint(say('codeHint')),
        form([label], async () => answer({ secret: input.value }), say('go')),
      );
      input.focus();
    });

  /** Sends a change, and asks who it is first when the app wants that. Null when the user stopped. */
  async function send(path, body, back) {
    const url = `${ROUTE}${path}`;
    const { again, isNeeded } = await api(url, { method: 'POST', body: { ...body, isQuestion: true } });
    let proof = null;
    if (isNeeded) {
      proof = (again && (await askPasskey(again))) || (await askCode(back));
      if (!proof) return null;
    }
    const answer = await api(url, { method: 'POST', body: { ...body, ...(proof ? { proof } : {}) } });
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
            button(say('notNow'), 'tk-less-btn', act(`/${ask.id}/refuse`, which, after)),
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

  // --- The assistants of one workspace ---

  function lineOf(one, code) {
    if (!one.isOn) return say('turnedOff');
    const parts = [say(one.level), say(one.spaces.includes(code) ? 'can' : 'cannot')];
    if (one.expiresAt) parts.push(say('ends', { when: region().dayOfInstant(one.expiresAt) }));
    return parts.join(' · ');
  }
  /** Each only where it can be of use: a token is for one workspace, and the lines for many are for the first one. */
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
      const main = hasIt
        ? button(say('take'), 'tk-less-btn', act(`/${one.id}/take`, { code }, again))
        : button(say('give'), 'tk-less-btn', () => drawGive(one, code, again));
      main.setAttribute('aria-label', `${main.textContent}: ${name}`);
      line.append(
        words,
        main,
        win.moreButton(say('change', { name }), () => drawOne(one.id, again)),
      );
      list.append(line);
    }
    const isEmpty = !now.assistants.some((one) => one.isOn && one.spaces.includes(code));
    show(
      say('accessOf', { name: nameOf(space) }),
      back,
      ...cards(again, code),
      isEmpty ? hint(say('none')) : null,
      list,
      row(button(say('new'), 'tk-less-btn is-main', () => void attempt(() => drawNew(code, again)))),
    );
    win.focusFirst();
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
    go.focus();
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

  function drawOne(id, back) {
    const one = now.assistants.find((each) => each.id === id);
    if (!one) return back();
    const again = () => drawOne(id, back);
    const parts = [];
    // One on this Mac has no topics of its own, so it is trusted, or it is off.
    if (one.kind === 'token') {
      const trust = trustPick(one.level);
      trust.box.onchange = () => act(`/${id}/level`, { level: trust.value() }, again)();
      parts.push(trust.box);
    }
    const jobs = mk(doc, 'fieldset', 'tk-space-pick');
    jobs.append(mk(doc, 'legend', '', say('jobs')));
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
      select.disabled = most === 'no';
      select.onchange = () => act(`/${id}/job`, { job, answer: select.value }, again)();
      label.append(mk(doc, 'span', '', say(job)), select);
      jobs.append(label);
    }
    parts.push(jobs);
    if (one.kind === 'outside') parts.push(...oldList(again));
    const turn = one.isOn ? 'off' : 'on';
    const more = row(button(say(turn), 'tk-less-btn', act(`/${id}/${turn}`, {}, again)));
    if (!FOR_MANY.includes(one.kind))
      more.append(button(say('remove'), 'tk-less-btn', () => drawRemove(one, back, again)));
    show(nameOfOne(one), back, ...parts, more);
    win.focusBack();
    return undefined;
  }

  function drawRemove(one, after, back) {
    const go = button(say('remove'), 'tk-less-btn is-main', act(`/${one.id}/remove`, {}, after));
    show(
      say('removeTitle'),
      back,
      mk(doc, 'p', '', say('removeSure', { name: nameOfOne(one) })),
      row(go, button(say('back'), 'tk-less-btn', back)),
    );
    go.focus();
  }

  // --- A new outside assistant ---

  async function drawNew(code, back) {
    const { topics } = await api(`${ROUTE}/topics/${code}`);
    const { label, input } = field(say('name'), '');
    input.required = true;
    const trust = trustPick('untrusted');
    const isStranger = () => !now.accepts[code]?.includes(trust.value());
    const stranger = mk(doc, 'p', '', say('strangerHint', { space: nameOf(findSpace(code)) }));
    trust.box.onchange = () => (stranger.hidden = !isStranger());
    stranger.setAttribute('role', 'status');
    trust.box.onchange();
    const box = mk(doc, 'fieldset', 'tk-space-pick');
    box.append(mk(doc, 'legend', '', say('topics')));
    const boxes = topics.map(({ id, title }) => {
      const line = mk(doc, 'label', 'tk-space-look');
      const check = mk(doc, 'input');
      Object.assign(check, { type: 'checkbox', value: id, checked: false });
      line.append(check, mk(doc, 'span', 'tk-space-words', title ?? say('mainTopic')));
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
      const made = await send('', body, back);
      if (made) drawSecret(made.secret, back);
    };
    show(say('new'), back, hint(say('newHint')), form([label, trust.box, stranger, box, until], make, say('make')));
    input.focus();
  }

  /** The secret is on the screen only until the user goes on. */
  function drawSecret(secret, back) {
    const { label, input } = field(say('secret'), secret);
    input.readOnly = true;
    input.onfocus = () => input.select?.();
    const copy = button(
      say('copy'),
      'tk-less-btn is-main',
      () =>
        void attempt(async () => {
          await doc.defaultView.navigator.clipboard.writeText(secret);
          tell(say('copied'));
        }),
    );
    show(
      say('new'),
      back,
      mk(doc, 'p', '', say('addressHint')),
      label,
      row(copy, button(say('back'), 'tk-less-btn', back)),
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
