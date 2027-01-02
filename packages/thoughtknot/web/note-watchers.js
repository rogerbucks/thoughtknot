// "Set up watchers" on the Watchers screen (#3930): what the app looks at by itself, how often, and what is worth telling. Each
// change is saved by itself on what is stored now, so a setting that this screen doesn't know stays as it is.

import { watcherName } from './known-names.js';
import { topicToAdd } from './stage2-slash-actions.js';
import { liveOf } from './live-search.js';
import { barButton, findKey, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { objectOf } from './record-facts.js';
import { draftsAt } from './research-drafts.js';
import { areaLabel } from './research-scope.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteWatchers', {
  about: 'A watcher reads a page or a mailbox by itself, and tells you what matters to you.',
  none: 'There is no watcher yet.',
  yours: 'Your watchers',
  start: 'Add one',
  on: 'On',
  off: 'Off',
  turnOn: 'Turn it on',
  turnOff: 'Turn it off',
  runNow: 'Run it now',
  running: 'It is running',
  ran: 'It ran. What it found is on this screen.',
  failed: 'That did not work. {reason}',
  moved: 'Other notes are open now.',
  lastRun: 'Last run {when}',
  neverRun: 'It has not run yet',
  lastError: 'The last run failed: {reason}',
  saved: 'Saved',
  add: 'Add it',
  fillIn: 'Look this over, then add it. It starts turned off.',
  begun: 'Not added yet',
  goesIn: 'It goes in the topic {name}.',
  custom: 'At its own times',
  back: 'Back to all watchers',
  name: 'Name',
  url: 'Address of the feed',
  hosts: 'Sites that it may read, with commas between',
  mailbox: 'Mailbox',
  keywords: 'Words to look for, with commas between',
  cadence: 'How often',
  severity: 'Tell me from',
  alertFrom: 'Send a message from',
  email: 'Send it to this address',
  macos: 'Also show it on this Mac',
  assets: 'Compare it with what I own',
  trust: 'What it brings in is',
  days: 'Days before that runs out',
  mode: 'How it reads',
  more: 'More settings',
  hourly: 'Every hour',
  '6h': 'Every 6 hours',
  daily: 'Every day',
  weekly: 'Every week',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
  unchecked: 'Not checked',
  working: 'Good enough to work with',
  deterministic: 'By fixed rules',
  omlx: 'With the AI on this Mac',
});

const LEVELS = ['low', 'medium', 'high', 'critical'].map((one) => [one, one]);
const list = (text) => text.split(',').map((one) => one.trim()).filter(Boolean); // prettier-ignore
const text = (part, key) => ({ of: (w) => w[part]?.[key] ?? '', put: (value) => ({ [part]: { [key]: value } }) });
const words = (part, key) => ({
  of: (w) => (w[part]?.[key] ?? []).join(', '),
  put: (value) => ({ [part]: { [key]: list(value) } }),
});
const isMail = (w) => w.source?.adapter === 'fastmail';

/** The user who types an address also says that its site may be read. The server still refuses one that is not safe. */
function urlIn(url, watcher) {
  const host = URL.canParse(url) ? new URL(url).hostname : '';
  const hosts = watcher.source?.allowed_hosts ?? [];
  return { source: { url, allowed_hosts: host && !hosts.includes(host) ? [...hosts, host] : hosts } };
}

/** Each setting: what it is in a watcher, and how it is put back. `options` has pairs of what is stored and its word. */
const SETTINGS = {
  name: { of: (w) => w.name, put: (name) => ({ name }) },
  url: { of: text('source', 'url').of, put: urlIn, fits: (w) => !isMail(w) },
  mailbox: { ...text('source', 'mailbox'), fits: isMail },
  cadence: {
    // How often in minutes would win from this, so it goes.
    ...{
      of: (w) => w.schedule?.cadence ?? 'daily',
      put: (cadence) => ({ schedule: { cadence, interval_minutes: null } }),
    },
    options: ['hourly', '6h', 'daily', 'weekly'].map((one) => [one, one]),
  },
  keywords: words('applicability', 'keywords'),
  severity: { ...text('applicability', 'min_severity'), options: LEVELS },
  hosts: { ...words('source', 'allowed_hosts'), isMore: true, fits: (w) => !isMail(w) },
  assets: { ...text('applicability', 'use_assets'), isTick: true, isMore: true },
  email: { ...text('notifications', 'email_to'), isMore: true },
  alertFrom: { ...text('notifications', 'min_priority'), options: LEVELS, isMore: true },
  macos: { ...text('notifications', 'macos_notify'), isTick: true, isMore: true },
  trust: {
    ...{ of: (w) => w.trust_level ?? 'not checked', put: (value) => ({ trust_level: value }), isMore: true },
    options: [['not checked', 'unchecked'], ['working', 'working']], // prettier-ignore
  },
  days: {
    ...{ of: (w) => w.working_ttl_days ?? 30, put: (value) => ({ working_ttl_days: Number(value) }), isMore: true },
    fits: (w) => w.trust_level === 'working',
  },
  mode: {
    ...{ ...text('analysis', 'mode'), isMore: true },
    options: [['deterministic', 'deterministic'], ['omlx', 'omlx']], // prettier-ignore
  },
};

const isPlain = (one) => Boolean(one) && typeof one === 'object' && !Array.isArray(one);
/** What is stored, with the change in it. Null takes a part away. */
export function withChange(watcher, change) {
  const next = { ...watcher };
  for (const [key, value] of Object.entries(change)) {
    if (value === null) delete next[key];
    else next[key] = isPlain(value) ? withChange(isPlain(next[key]) ? next[key] : {}, value) : value;
  }
  return next;
}

/** `base` is the address of the vault that the panel was opened in. It is never asked for again, so nothing changes vault. */
const at = (base, rest = '') => `/api/zones/${base.split('/').at(-1)}/watchers${rest}`;
const isHere = (ctx, base) => ctx.coreBase() === base;
const readAll = (ctx, base) => ctx.userApi()(at(base));
async function send(ctx, base, rest, more) {
  if (!isHere(ctx, base)) throw new Error(say('moved'));
  return ctx.userApi()(at(base, rest), more);
}
const keep = async (ctx, base, watcher) =>
  (await send(ctx, base, `/${encodeURIComponent(watcher.id)}`, { method: 'PUT', body: watcher })).watcher;

async function change(ctx, base, id, patch) {
  const { watchers } = await readAll(ctx, base);
  const now = watchers.find((one) => one.id === id);
  return now ? keep(ctx, base, withChange(now, patch)) : null;
}

/**
 * One after the other, in the order they were pressed, because each reads what is stored and writes all of it back. Going to the
 * other vault waits for them.
 */
function inTurn(ctx, job) {
  const next = Promise.resolve(ctx.local.watcherSaved).then(job);
  ctx.local.watcherSaved = next;
  return next;
}

/** One setting, which is saved when the user leaves it. */
function settingRow(ctx, watcher, [key, how], save, onType = null) {
  const { doc } = ctx;
  const label = mk(doc, 'label', 'tk-nm-note', `${say(key)} `);
  const box = mk(doc, how.options ? 'select' : 'input', how.isTick ? '' : 'tk-nm-input');
  const given = how.options ?? [];
  const isOdd = how.options && !given.some(([value]) => value === how.of(watcher));
  for (const [value, word] of isOdd ? [...given, [how.of(watcher), 'custom']] : given) {
    const option = mk(doc, 'option', '', say(word));
    option.value = value;
    box.append(option);
  }
  box.dataset.k = `watcher-${key}`;
  if (how.isTick) Object.assign(box, { type: 'checkbox', checked: how.of(watcher) === true });
  else box.value = String(how.of(watcher));
  const typed = () => (how.isTick ? box.checked : box.value.trim());
  box.onchange = () => void (onType ? onType(key, typed()) : save(how.put(typed(), watcher)));
  // One that is not added yet is stored nowhere else, so each letter is kept.
  if (onType) box.oninput = () => onType(key, typed());
  label.append(box);
  return label;
}

function lastOf(watcher) {
  const { last_run_at: when } = watcher.schedule ?? {};
  if (watcher.last_summary?.error) return say('lastError', { reason: watcher.last_summary.error });
  return when ? say('lastRun', { when: region().dayOfInstant(when) }) : say('neverRun');
}

/** What was typed for new ones and is not added yet, by the kind of watcher. It stays in its own vault, also when the app is closed. */
const draftsOf = (ctx, base) => draftsAt(ctx, `${base}/watcher/`);

/** A new one as the app has it, with what was typed in it. */
const withTyped = (fresh, typed) =>
  Object.entries(typed).reduce((now, [key, value]) => withChange(now, SETTINGS[key]?.put(value, now) ?? {}), fresh);

/** Puts the focus back in the panel after it was drawn: on the same control, or else on `key` or the first one. */
function focusAgain(body, had, key = null) {
  if (!had) return;
  (findKey(body, had.key) ?? findKey(body, key) ?? body.querySelector('button'))?.focus?.();
}
const focusIn = ({ doc }, body) => {
  const active = doc.activeElement;
  return active && active !== body && body.contains?.(active) ? { key: active.dataset?.k } : null;
};

/** `fresh` is for a new one: the kind it is of, and how the app has it. */
function drawOne(ctx, base, watcher, { isOpen = false, fresh = null, words: told = '' } = {}) {
  const { doc, screen } = ctx;
  const body = screen.body.watchers;
  const had = focusIn(ctx, body);
  const isNew = Boolean(fresh);
  const drafts = draftsOf(ctx, base);
  const onType = (key, value) => {
    // What was typed last comes last, because an address brings the sites that may be read.
    const { [key]: _was, ...others } = drafts.get(fresh.kind)?.typed ?? {};
    const typed = { ...others, [key]: value };
    const now = withTyped(fresh.watcher, typed);
    for (const part of Object.keys(watcher)) delete watcher[part];
    Object.assign(watcher, now);
    // `text` is what the list of words that are not saved shows.
    drafts.set(fresh.kind, {
      typed,
      topic: watcher.topic,
      text: [now.name, now.source?.url].filter(Boolean).join('. '),
    });
  };
  const status = mk(doc, 'p', 'tk-nm-note', told || (isNew ? say('fillIn') : lastOf(watcher)));
  status.setAttribute('role', 'status');
  // What can't be saved stays as it was typed, with why.
  const fail = (err) => (status.textContent = say('failed', { reason: err.message }));
  const keepChange = async (patch) => {
    try {
      const next = await change(ctx, base, watcher.id, patch);
      if (!isHere(ctx, base)) return;
      if (!next) return void (await drawAll(ctx));
      const isOther = next.enabled !== watcher.enabled || next.trust_level !== watcher.trust_level;
      Object.assign(watcher, next);
      if (isOther) drawOne(ctx, base, watcher, { isOpen: more.open === true, words: say('saved') });
      else status.textContent = say('saved');
    } catch (err) {
      fail(err);
    }
  };
  const save = (patch) => inTurn(ctx, () => keepChange(patch));
  const add = async () => {
    try {
      const made = await keep(ctx, base, watcher);
      drafts.delete(fresh.kind);
      if (isHere(ctx, base)) drawOne(ctx, base, made, { words: say('saved') });
    } catch (err) {
      fail(err);
    }
  };
  const run = async () => {
    status.textContent = say('running');
    try {
      await send(ctx, base, `/${encodeURIComponent(watcher.id)}/run`, { method: 'POST', body: {} });
      if (!isHere(ctx, base)) return;
      await ctx.loadStage();
      status.textContent = say('ran');
    } catch (err) {
      fail(err);
    }
  };
  const rows = (isMore) =>
    Object.entries(SETTINGS)
      .filter(([, how]) => Boolean(how.isMore) === isMore && (how.fits?.(watcher) ?? true))
      .map((one) => settingRow(ctx, watcher, one, save, isNew ? onType : null));
  const more = mk(doc, 'details', 'tk-nm-note');
  more.open = isOpen;
  more.append(mk(doc, 'summary', '', say('more')), ...rows(true));
  const isOn = watcher.enabled === true;
  const button = (key, label, fn, cls = '') => barButton(doc, { key, label, text: label, cls, run: () => void fn() });
  const buttons = [
    button('watcher-turn', say(isOn ? 'turnOff' : 'turnOn'), () => save({ enabled: !isOn }), isOn ? '' : 'is-main'),
    button('watcher-run', say('runNow'), () => inTurn(ctx, run)),
  ];
  const bar = mk(doc, 'div', 'tk-nm-list');
  bar.append(...buttons);
  body.textContent = '';
  body.append(
    menuHeading(doc, watcherName(watcher.name)),
    status,
    ...(isNew
      ? [
          mk(
            doc,
            'p',
            'tk-nm-note',
            say('goesIn', { name: areaLabel({ id: watcher.topic, title: topicNode(ctx, watcher.topic)?.title }) }),
          ),
        ]
      : [bar]),
    ...rows(false),
    more,
    ...(isNew ? [button('watcher-add', say('add'), () => inTurn(ctx, add), 'is-main')] : []),
    menuRow(doc, {
      ...{ key: 'watcher-back', label: say('back') },
      run: () => void drawAll(ctx, isNew ? `watcher-new-${fresh.kind}` : `watcher-${watcher.id}`),
    }),
  );
  focusAgain(body, had, isNew ? 'watcher-name' : 'watcher-turn');
}

/** The note that stands for a topic, or nothing where there is none. */
const topicNode = ({ local }, topic) =>
  local.nodes.find(
    (node) => topic && node.topic === topic && objectOf(node.properties_json)._legacy_collection === 'topics',
  );

/** A new one starts off, so nothing is read before the user has seen what it does. */
function addFrom(ctx, { template_id: kind, ...template }, watchers) {
  const ids = new Set(watchers.map((one) => one.id));
  let id = `watch-${kind}`;
  for (let n = 2; ids.has(id); n += 1) id = `watch-${kind}-${n}`;
  return { ...template, id, topic: topicToAdd(ctx.local, liveOf(['feeds'])), enabled: false };
}

async function drawAll(ctx, key = null) {
  const { doc, screen } = ctx;
  const body = screen.body.watchers;
  const base = ctx.coreBase();
  const note = (words) => mk(doc, 'p', 'tk-nm-note', words);
  try {
    const { watchers, templates } = await readAll(ctx, base);
    // Another vault can be open by now.
    if (!isHere(ctx, base)) return;
    const mine = watchers.map((one) => ({
      ...{ key: `watcher-${one.id}`, label: watcherName(one.name), hint: say(one.enabled ? 'on' : 'off') },
      run: () => drawOne(ctx, base, one),
    }));
    const drafts = draftsOf(ctx, base);
    const fresh = templates.map((one) => {
      const { template_id: kind } = one;
      const { typed: begun, topic } = drafts.get(kind) ?? {};
      const made = addFrom(ctx, one, watchers);
      // It goes where it was begun, and not in a topic that was opened since.
      const watcher = topic === 'workspace-main' || topicNode(ctx, topic) ? { ...made, topic } : made;
      return {
        ...{ key: `watcher-new-${kind}`, label: watcherName(one.name), hint: begun ? say('begun') : null },
        run: () => drawOne(ctx, base, { ...withTyped(watcher, begun ?? {}) }, { fresh: { kind, watcher } }),
      };
    });
    const had = focusIn(ctx, body);
    body.textContent = '';
    body.append(note(say('about')));
    body.append(
      ...(mine.length > 0
        ? [menuHeading(doc, say('yours')), ...mine.map((row) => menuRow(doc, row))]
        : [note(say('none'))]),
    );
    body.append(menuHeading(doc, say('start')), ...fresh.map((row) => menuRow(doc, row)));
    focusAgain(body, had, key);
  } catch (err) {
    if (!isHere(ctx, base)) return;
    body.textContent = '';
    body.append(note(say('failed', { reason: err.message })));
  }
}

export async function openWatchers(ctx, button) {
  await drawAll(ctx);
  ctx.screen.panels.open('watchers', button);
}
