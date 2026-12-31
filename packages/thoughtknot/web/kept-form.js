// Keeps what is typed in a form with a Save button (#3497): New Note, and the panels of the older screens. It is put back
// when the form is opened again. A save that got no answer is sent again. When the record was changed somewhere else, the
// form shows that version, and beside it what the user typed.

import { isOffline } from './save-state.js';
import { wordsFor } from './words.js';

const say = wordsFor('saving', {
  isBack: 'What you typed here is back. It is not saved yet.',
  letGo: 'Let it go',
  clash: '{label} was changed somewhere else. You typed: {words}',
  useMine: 'Use mine',
  elsewhere: 'It was changed somewhere else. Choose which words to keep.',
  openIt: '"{title}" is not saved yet.',
});

const KEEP_AFTER_MS = 250;
const isTick = (control) => control.type === 'checkbox';
const readFrom = (control) => (isTick(control) ? Boolean(control.checked) : String(control.value ?? ''));
const isEmpty = (extra) => !extra || Object.values(extra).every((one) => !one || one.length === 0);

/** `kept` keeps things in this window (web/kept-typing.js), and `saving` is what the sign shows (web/save-state.js). */
export function createFormKeeper({ doc, saving, kept, getZone }) {
  /** What is typed and not saved, by vault and name. */
  const forms = new Map();
  /** The forms on the screen. */
  const shown = new Map();
  const loaded = new Map();
  let reopen = null;

  const mk = (tag, cls, text) => {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };
  const signKey = (at) => `form/${at}`;
  const store = async (zone, name, entry) => {
    const wasKept = await kept.put(zone, `form/${name}`, { kind: 'form', name, ...entry, again: undefined });
    saving.setKept(wasKept);
  };
  const forget = (zone, name) => {
    const at = `${zone}/${name}`;
    forms.delete(at);
    saving.saved(signKey(at));
    void kept.drop(zone, `form/${name}`);
  };

  /** Gets what an earlier window left behind. Another one that is still open keeps its own. */
  const load = (zone = getZone()) => {
    if (!loaded.has(zone)) {
      const run = (async () => {
        if (!(await kept.ready(zone))) return void loaded.delete(zone);
        saving.setKept(true);
        for (const { id, data } of await kept.all(zone)) {
          const at = `${zone}/${data?.name}`;
          if (data?.kind !== 'form' || forms.has(at) || (await kept.isHeld(zone, id))) continue;
          forms.set(at, data);
          saving.unsaved(signKey(at));
          shown.get(at)?.putBack();
        }
        const first = [...forms].find(([at, one]) => at.startsWith(`${zone}/`) && one.isAsked && !shown.has(at));
        if (first) reopen?.(first[1].name);
      })().catch(() => void loaded.delete(zone));
      loaded.set(zone, run);
    }
    // What had to wait for this vault to be open again.
    return loaded.get(zone).then(() => sendAgain(zone));
  };
  const sendAgain = async (zone) => {
    if (saving.state() === 'offline') return;
    for (const [at, one] of [...forms]) if (at.startsWith(`${zone}/`)) await one.again?.();
  };

  /**
   * Looks after one form. `fields` is a list of `{ key, label, control }`. `extra` reads and writes what is not in a
   * control. `latest` gets the values that are stored now. `save` saves, and is given the keys that the user changed.
   * A form with `isNew` makes something, so there is nothing that it could have been changed from.
   * `isShown` says whether the user can see the form, for one that stays in the page when it is closed.
   */
  function open({
    name,
    title = '',
    host,
    fields,
    extra = null,
    latest = null,
    isNew = false,
    isShown = () => true,
    save,
  }) {
    const zone = getZone();
    const at = `${zone}/${name}`;
    let start = Object.fromEntries(fields.map((f) => [f.key, readFrom(f.control)]));
    let clashes = {};
    let timer = null;
    let saved = null;
    shown.get(at)?.close();
    // Only from the first key on, so that what an earlier window left is not taken for this one's.
    let letGoOf = null;
    const notice = mk('div', 'tk-kept-form');
    notice.setAttribute('role', 'status');
    notice.hidden = true;
    host.insertBefore(notice, host.firstChild);

    const changed = () => fields.filter((f) => readFrom(f.control) !== start[f.key]).map((f) => f.key);
    const read = () => {
      const values = { ...clashes };
      for (const f of fields) {
        const now = readFrom(f.control);
        if (now !== start[f.key]) values[f.key] = { was: start[f.key], now };
      }
      // What it was filled in with at the start, such as from a template, is not there the next time.
      if (isNew && Object.keys(values).length > 0)
        for (const f of fields) values[f.key] ??= { was: start[f.key], now: start[f.key] };
      return values;
    };
    const keepNow = () => {
      clearTimeout(timer);
      timer = null;
      const values = read();
      const more = extra?.read() ?? null;
      if (Object.keys(values).length === 0 && isEmpty(more)) {
        if (forms.has(at)) forget(zone, name);
        notice.hidden = true;
        return;
      }
      const { isAsked = false, again = null } = forms.get(at) ?? {};
      const entry = { title, values, extra: more, isAsked, again };
      forms.set(at, entry);
      void store(zone, name, entry);
    };
    const typed = () => {
      if (saved) return;
      letGoOf ??= kept.hold(zone, `form/${name}`);
      saving.unsaved(signKey(at));
      clearTimeout(timer);
      timer = setTimeout(keepNow, KEEP_AFTER_MS);
    };

    const write = (field, value) => {
      if (isTick(field.control)) field.control.checked = value;
      else field.control.value = value;
      // The preview under it, and anything else that follows the typing.
      if (globalThis.Event) field.control.dispatchEvent?.(new globalThis.Event('input'));
    };
    const drawNotice = () => {
      notice.textContent = '';
      notice.hidden = false;
      if (Object.keys(clashes).length === 0) notice.append(mk('span', '', say('isBack')));
      for (const [key, { now }] of Object.entries(clashes)) {
        const field = fields.find((f) => f.key === key);
        const row = mk('div', 'tk-kept-row');
        const mine = mk('button', 'mm-icon-btn', say('useMine'));
        mine.type = 'button';
        mine.onclick = () => {
          delete clashes[key];
          write(field, now);
          keepNow();
          drawNotice();
        };
        row.append(mk('span', '', say('clash', { label: field.label, words: String(now) })), mine);
        notice.append(row);
      }
      const go = mk('button', 'mm-icon-btn', say('letGo'));
      go.type = 'button';
      go.onclick = () => {
        clashes = {};
        for (const f of fields) if (readFrom(f.control) !== start[f.key]) write(f, start[f.key]);
        extra?.write(null);
        clearTimeout(timer);
        forget(zone, name);
        notice.hidden = true;
      };
      notice.append(go);
    };
    /** Puts back what was typed before, unless the user has started again. */
    const putBack = () => {
      const entry = forms.get(at);
      if (!entry || changed().length > 0) return;
      clashes = {};
      for (const f of fields) {
        const one = entry.values[f.key];
        if (!one || one.now === start[f.key]) continue;
        if (isNew || one.was === start[f.key]) write(f, one.now);
        else clashes[f.key] = one;
      }
      if (entry.extra) extra?.write(entry.extra);
      clearTimeout(timer);
      if (Object.keys(read()).length === 0 && isEmpty(entry.extra)) return void forget(zone, name);
      saving.unsaved(signKey(at));
      if (Object.keys(clashes).length > 0) saving.refused(signKey(at), say('elsewhere'));
      drawNotice();
      if (!entry.isAsked || Object.keys(clashes).length > 0) return;
      const again = () => run().catch(() => {});
      if (saving.state() === 'offline') entry.again = again;
      else void again();
    };

    /** The fields that someone else changed since the user started. They get the newer value, beside what was typed. */
    const findClashes = async () => {
      const now = (await latest?.()) ?? {};
      const mine = read();
      for (const f of fields) {
        if (!(f.key in now) || now[f.key] === start[f.key]) continue;
        start = { ...start, [f.key]: now[f.key] };
        if (mine[f.key] && mine[f.key].now !== now[f.key]) clashes[f.key] = mine[f.key];
        write(f, now[f.key]);
      }
      return Object.keys(clashes).length > 0;
    };

    async function run() {
      if (saved) return saved;
      // Another vault is open now. It is sent when this one is opened again.
      if (getZone() !== zone) return null;
      keepNow();
      const entry = forms.get(at);
      if (entry) entry.isAsked = true;
      saving.typed(signKey(at), { isSlow: true });
      saved = (async () => {
        try {
          if (await findClashes()) throw new Error(say('elsewhere'));
          if (getZone() !== zone) throw Object.assign(new Error(say('elsewhere')), { isOffline: true });
          const out = await save({ changed: changed() });
          forget(zone, name);
          notice.hidden = true;
          return out;
        } catch (err) {
          const isAway = isOffline(err);
          if (entry) {
            entry.values = read();
            entry.isAsked = isAway;
            entry.again = isAway ? () => run().catch(() => {}) : null;
            forms.set(at, entry);
            void store(zone, name, entry);
          }
          if (Object.keys(clashes).length > 0) {
            drawNotice();
            notice.scrollIntoView?.({ block: 'nearest' });
          }
          if (isAway) saving.unsaved(signKey(at));
          else saving.refused(signKey(at), err.message);
          throw err;
        } finally {
          saved = null;
        }
      })();
      return saved;
    }

    const listen = (control) => {
      control.addEventListener?.('input', typed);
      control.addEventListener?.('change', typed);
    };
    for (const f of fields) listen(f.control);
    const handle = {
      isShown,
      save: run,
      /** Something changed that is not in a control. */
      typed,
      putBack,
      /** The form was emptied for the next one. */
      restart: () => {
        start = Object.fromEntries(fields.map((f) => [f.key, readFrom(f.control)]));
        clashes = {};
        notice.hidden = true;
      },
      /** Forgets what was typed, because the user chose to. */
      forget: () => (clearTimeout(timer), forget(zone, name)),
      close: () => {
        if (timer) keepNow();
        letGoOf?.();
        letGoOf = null;
        notice.remove();
        if (shown.get(at) === handle) shown.delete(at);
      },
    };
    shown.set(at, handle);
    putBack();
    void load(zone);
    return handle;
  }

  saving.onBack(() => sendAgain(getZone()));

  return {
    open,
    load,
    /** What opens the form of this name, when the user presses the sign or a save has to be sent again. */
    onReopen: (fn) => (reopen = fn),
    /** Opens the first form that waits for the user. False when there is none, or it is on the screen already. */
    showWaiting() {
      const zone = getZone();
      const first = [...forms].find(([at]) => at.startsWith(`${zone}/`) && !shown.get(at)?.isShown());
      return Boolean(first && reopen && reopen(first[1].name) !== false);
    },
    /** What to say about what waits, or an empty text. */
    waiting() {
      const [first] = [...forms].filter(([at]) => at.startsWith(`${getZone()}/`)).map(([, one]) => one);
      return first ? say('openIt', { title: first.title || first.name }) : '';
    },
    /** For a vault that was locked. */
    forgetZone(zone) {
      for (const [at] of [...forms]) if (at.startsWith(`${zone}/`)) (forms.delete(at), saving.saved(signKey(at)));
      loaded.delete(zone);
    },
  };
}
