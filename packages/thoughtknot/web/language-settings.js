// Settings › Language & Region: how dates, numbers and money are shown, and whether AI is told (#3467, #3469). A change
// is saved at once, on this computer, and both apps share it. Rules: docs/design/language-and-region.md.
import {
  CURRENCIES,
  REGIONS,
  REGION_CHOICES,
  languageSteps,
  makeRegion,
  region,
  timeZones,
  useRegion,
} from './region.js';
import { fillPage } from './page-text.js';
import { holdNames, holdWords, shownDirection, shownLanguage, wordsFor } from './words.js';

const say = wordsFor('language', {
  languageRegionFormat: 'language region format locale',
  examplePreview: 'example preview',
  aiAssistantClaude: 'ai assistant claude gemini local model culture time zone privacy',
  formats: 'Language and formats',
  about: 'Automatic follows this device. A change alters what you see, and never what is stored.',
  automatic: '{value} (automatic)',
  none: 'None',
  language: 'Language',
  region: 'Region',
  dateOrder: 'Dates',
  clock: 'Clock',
  firstDay: 'Week starts',
  numbers: 'Numbers',
  digits: 'Digits',
  calendar: 'Calendar',
  units: 'Units',
  currency: 'Money for new fields',
  financeCurrency: 'Primary finance currency',
  financeCurrencyAuto: 'First finance record',
  financeCurrencyHint: 'Used for finance rollups, projections, and mixed-currency warnings.',
  timeZone: 'Time zone',
  dmy: 'Day first',
  mdy: 'Month first',
  ymd: 'Year first',
  h12: '12 hours',
  h24: '24 hours',
  metric: 'Metric',
  us: 'US',
  uk: 'UK',
  english: 'Menus are in English for now. Dates, numbers and sorting follow the language you picked.',
  draft:
    'A draft by AI. No fluent speaker has checked these words yet, and some may still be in English. If something is unclear, pick English.',
  unitsHint: 'So far, only AI uses this.',
  reset: 'Put all back to automatic',
  sample: 'How it looks',
  sampleDate: 'Date',
  sampleTime: 'Time',
  sampleNumber: 'Number',
  sampleMoney: 'Money',
  sampleWeek: 'Week',
  ai: 'Tell AI how I write',
  aiOn: 'Tell AI my language and formats',
  aiZone: 'Also tell AI my time zone',
  sent: 'AI is told exactly this:',
  notSent: 'Nothing is sent. This is what would be:',
  never: 'Never sent: your name, your address or your notes.',
  saved: 'Saved.',
  failed: 'That was not saved, so it is back to how it was. Try again.',
  unreached: 'These settings can’t be changed until you are signed in and connected.',
  retry: 'Try again',
});

const LANGUAGES =
  // eslint-disable-next-line thoughtknot/words-in-a-list -- codes of languages
  'ar bn cs da de el en es fa fi fr he hi hu id it ja ko ms nb nl pl pt ro ru sv ta th tr uk ur vi zh-Hans zh-Hant'.split(
    ' ',
  );
const KEPT = 'tk-studio:region';
const KEPT_WORDS = 'tk-studio:words';
const NOTHING = Object.freeze({ region: {}, ai: { on: false, zone: false }, note: '' });

let link = null;
let loading = null;
let isLoaded = false;
/** What the computer has saved, and what is on the screen while a change is on its way there. */
let confirmed = NOTHING;
let now = NOTHING;
let latest = 0;
let queue = Promise.resolve();
let place = null;

/** Kept in the browser as well, so that the first screen is already written the user's way. */
function remembered(what = KEPT) {
  try {
    return JSON.parse(window.localStorage.getItem(what)) ?? {};
  } catch {
    return {};
  }
}

function remember(set, what = KEPT) {
  try {
    window.localStorage.setItem(what, JSON.stringify(set));
  } catch {
    // The computer still has it.
  }
}

function markLanguage() {
  if (!document.documentElement) return;
  document.documentElement.lang = shownLanguage();
  document.documentElement.dir = shownDirection();
  fillPage(document);
}

function use(next) {
  now = next;
  const before = JSON.stringify(region().set);
  const { set } = useRegion(next.region);
  if (JSON.stringify(set) === before) return;
  remember(set);
  markLanguage();
  link?.redraw?.();
}

/** The words that are on the screen, when they are not English, and the language that was last asked for. */
let words = null;
let askedFor = '';

function takeWords(next) {
  words = next;
  holdWords(next.language, next.words);
}

/** Gets the words of the user's language from this computer. Until they are here, the ones from last time are shown. */
async function bringWords() {
  const { language } = region();
  if (askedFor === language) return;
  askedFor = language;
  try {
    const { words: next, names } = await ask({ words: language.split('-')[0] === 'en' ? 'en' : language });
    if (names) holdNames(names);
    if (!next || JSON.stringify(next) === JSON.stringify(words)) return;
    takeWords(next);
    remember(next, KEPT_WORDS);
    if (!languageSteps(region().language).includes(next.language)) return;
    markLanguage();
    link.redraw?.();
    draw();
  } catch {
    // The app stays in English, or in the words from last time. They are asked for again with the next reading.
    askedFor = '';
  }
}

const thisDevice = () => {
  const own = makeRegion();
  return { language: own.language, timeZone: own.timeZone };
};

/** An answer with no settings in it is a refusal: the Antigravity app may hand one over without throwing. */
function ask(change) {
  const answer = queue.then(async () => {
    const next = await link.call(change);
    if (!next?.region || !next.ai) throw new Error('The language settings did not answer.');
    return next;
  });
  queue = answer.catch(() => {});
  return answer;
}

/** Reads what the computer has, which the other app may have changed. */
async function load(change = {}) {
  const asked = latest;
  const first = !isLoaded;
  try {
    const answer = await ask(change);
    if (asked !== latest) return;
    confirmed = answer;
    isLoaded = true;
    const isNew = JSON.stringify(answer) !== JSON.stringify(now);
    use(answer);
    if (first || isNew) draw();
    void bringWords();
  } catch {
    // Still what this browser remembers. The settings screen offers to try again.
  }
}

/** Reads this device into the settings as well. Only Settings does, so opening the app on a phone moves nothing. */
const loadHere = () => load({ device: thisDevice() });

/** Asks for the settings once the user is signed in. Safe to call again. */
export async function connect(to) {
  link = to;
  if (isLoaded) return;
  loading ??= load().finally(() => (loading = null));
  await loading;
}

/** Saves only what the user changed. `region` has null for a setting that goes back to automatic. */
async function save(change) {
  const mine = ++latest;
  const set = Object.entries({ ...now.region, ...change.region }).filter(([, value]) => value !== null);
  use({ ...now, region: Object.fromEntries(set), ai: { ...now.ai, ...change.ai } });
  draw();
  try {
    confirmed = await ask({ ...change, device: thisDevice() });
    if (mine !== latest) return;
    finish('saved');
    void bringWords();
  } catch {
    if (mine === latest) finish('failed');
  }
}

function finish(message) {
  use(confirmed);
  draw(message);
}

const el = (tag, className = '', text = '') => {
  const node = place.doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

const search = (node, section, label, keywords = '') =>
  place.tagSearchable(node, { tabId: 'language', section, label, keywords });

function row(key, choices, automatic, hint = '') {
  const id = `tk-language-${key}`;
  const line = el('div', `tk-language-row${now.region[key] ? ' is-changed' : ''}`);
  const label = el('label', 'tk-settings-label', say(key));
  label.setAttribute('for', id);
  const select = el('select');
  select.id = id;
  select.disabled = !isLoaded;
  const saved = now.region[key] ?? '';
  const known = saved && !choices.some(([value]) => value === saved) ? [[saved, saved], ...choices] : choices;
  for (const [value, text] of [['', say('automatic', { value: automatic })], ...known]) {
    const option = el('option', '', text);
    option.value = value;
    option.selected = value === saved;
    select.append(option);
  }
  select.value = saved;
  select.onchange = () => void save({ region: { [key]: select.value || null } });
  line.append(label, select);
  // A closed box can't wrap its words, so large text shows a long choice below it as well.
  const root = place.doc.documentElement;
  const scale = (root && Number(window.getComputedStyle?.(root).getPropertyValue('--tk-text-scale'))) || 1;
  const chosen = saved ? known.find(([value]) => value === saved)[1] : say('automatic', { value: automatic });
  if (scale > 1.2 && scale * chosen.length > 36) {
    const whole = el('p', 'tk-settings-hint', chosen);
    whole.setAttribute('aria-hidden', 'true');
    line.append(whole);
  }
  if (hint) {
    const about = el('p', 'tk-settings-hint', hint);
    about.id = `${id}-hint`;
    select.setAttribute('aria-describedby', about.id);
    line.append(about);
  }
  return search(line, say('formats'), say(key), say('languageRegionFormat'));
}

function languageHint(inUse) {
  if (region().language.split('-')[0] !== inUse.split('-')[0]) return say('english');
  return words?.isDraft && words.language === inUse ? say('draft') : '';
}

/** Each choice is shown as the user would see it, so nobody has to know what `dmy` or `latn` means. */
function rows(at) {
  const inUse = shownLanguage();
  const name = (type, code) => region().nameOf(type, code, inUse);
  const own = (code) => region().nameOf('language', code, code);
  const but = (key, value) => {
    const { [key]: _was, ...rest } = now.region;
    return makeRegion(value ? { ...rest, [key]: value } : rest);
  };
  const line = (key, show, hint) =>
    row(
      key,
      REGION_CHOICES[key].map((value) => [value, show(but(key, value), value)]),
      show(but(key)),
      hint,
    );
  const day = (r, value) => `${value ? `${say(value)}, ` : ''}${r.dayOfInstant(at, 'figures')}`;
  const byName = (type, codes) =>
    codes.map((code) => [code, name(type, code)]).sort((a, b) => region().compare(a[1], b[1]));
  const zone = (id) => id.replaceAll('_', ' ');
  return [
    row(
      'language',
      LANGUAGES.map((code) => [code, own(code)]),
      own(but('language').language),
      languageHint(inUse),
    ),
    row('region', byName('region', REGIONS), name('region', but('region').region)),
    line('dateOrder', day),
    line('clock', (r, value) => `${value ? `${say(`h${value}`)}, ` : ''}${r.time(at)}`),
    line('firstDay', (r) => r.weekdays()[0]),
    line('numbers', (r) => r.number(1234.5)),
    line('digits', (r) => r.number(123)),
    line('calendar', (r) => name('calendar', r.calendar)),
    line('units', (r) => say(r.units), say('unitsHint')),
    row(
      'currency',
      CURRENCIES.map((code) => [code, `${code}, ${name('currency', code)}`]),
      but('currency').currency || say('none'),
    ),
    row(
      'financeCurrency',
      CURRENCIES.map((code) => [code, `${code}, ${name('currency', code)}`]),
      say('financeCurrencyAuto'),
      say('financeCurrencyHint'),
    ),
    row(
      'timeZone',
      timeZones().map((id) => [id, zone(id)]),
      zone(but('timeZone').timeZone),
    ),
  ];
}

const card = (title) => {
  const node = el('div', 'tk-settings-card');
  node.append(el('h3', 'tk-settings-card-title', title));
  return node;
};

function formatsCard(at) {
  const node = card(say('formats'));
  const grid = el('div', 'tk-language-rows');
  grid.append(...rows(at));
  const reset = el('button', 'tk-settings-btn', say('reset'));
  reset.type = 'button';
  reset.id = 'tk-language-reset';
  reset.disabled = !isLoaded || !Object.keys(now.region).length;
  reset.onclick = () => void save({ region: Object.fromEntries(Object.keys(now.region).map((key) => [key, null])) });
  node.append(el('p', 'tk-settings-hint', say('about')), grid, reset);
  return node;
}

function sampleCard(at) {
  const r = region();
  const node = card(say('sample'));
  const list = el('dl', 'tk-language-sample');
  for (const [key, text] of [
    ['sampleDate', r.dayOfInstant(at, 'full')],
    ['sampleTime', r.time(at)],
    ['sampleNumber', r.number(1234567.5)],
    ['sampleMoney', r.money(1234.5, r.currency || 'USD')],
    ['sampleWeek', r.weekdays('short').join(' · ')],
  ]) {
    const value = el('dd', '', text);
    value.setAttribute('dir', 'auto');
    list.append(el('dt', '', say(key)), value);
  }
  node.append(list);
  return search(node, say('sample'), say('sample'), say('examplePreview'));
}

function aiCard() {
  const node = card(say('ai'));
  const toggle = (id, label, isOn, isOff, change) => {
    const line = el('label', 'tk-settings-checkbox');
    const box = el('input');
    box.type = 'checkbox';
    box.id = id;
    box.setAttribute('role', 'switch');
    box.checked = isOn;
    box.disabled = isOff;
    box.onchange = () => void save({ ai: change(box.checked) });
    line.append(box, el('span', '', label));
    return line;
  };
  const { on, zone } = now.ai;
  node.append(
    toggle('tk-language-ai', say('aiOn'), on, !isLoaded, (value) =>
      value ? { on: true } : { on: false, zone: false },
    ),
    toggle('tk-language-ai-zone', say('aiZone'), zone, !isLoaded || !on, (value) => ({ zone: value })),
  );
  if (now.note) {
    const quote = el('blockquote', `tk-language-note${on ? '' : ' is-off'}`, now.note);
    node.append(el('p', 'tk-settings-hint', say(on ? 'sent' : 'notSent')), quote);
  }
  node.append(el('p', 'tk-settings-hint', say('never')));
  return search(node, say('ai'), say('aiOn'), say('aiAssistantClaude'));
}

function draw(message = '') {
  if (!place) return;
  const { host, doc } = place;
  const focus = doc.activeElement?.id;
  const had = Boolean(focus?.startsWith('tk-language-'));
  const at = new Date();
  const top = [];
  if (!isLoaded) {
    const retry = el('button', 'tk-settings-btn', say('retry'));
    retry.type = 'button';
    retry.disabled = !link;
    retry.onclick = () => void loadHere();
    top.push(el('p', 'tk-settings-hint', say('unreached')), retry);
  }
  host.replaceChildren(...top, formatsCard(at), sampleCard(at), aiCard());
  if (message) place.tell(say(message), message === 'failed' ? 'err' : 'ok');
  place.drawn();
  if (!had) return;
  const same = doc.getElementById(focus);
  // The button that puts everything back is off once it has, and focus can't stay on it.
  (same && !same.disabled ? same : doc.getElementById('tk-language-language'))?.focus();
}

/** Draws the settings in the tab that the settings window gives them. `tell` writes in the window's own message line. */
export function renderSettings(host, { doc, tagSearchable, tell, drawn }) {
  place = { host, doc, tagSearchable, tell, drawn };
  draw();
  if (link) void loadHere();
}

useRegion(remembered());
const lastWords = remembered(KEPT_WORDS);
if (lastWords.language && lastWords.words) takeWords(lastWords);
markLanguage();
window.__TK_LANGUAGE__ = { connect, renderSettings, isRead: () => isLoaded, refresh: () => (isLoaded ? load() : null) };
