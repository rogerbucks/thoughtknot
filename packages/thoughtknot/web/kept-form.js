// Keeps what is typed in a form with a Save button (#3497): New Note, and the panels of the older screens. It is put back
// when the form is opened again. A save that got no answer is sent again. When the record was changed somewhere else, the
// form shows that version, and beside it what the user typed.

import { isOffline } from './save-state.js';
import { wordsFor } from './words.js';

const say = wordsFor('keptForm', {
  isBack: 'What you typed here is back. It is not saved yet.',
  letGo: 'Let it go',
  keepIt: 'Keep it',
  clash: '{label} was changed somewhere else. You typed: {words}',
  useMine: 'Use mine',
  useTheirs: 'Keep theirs',
  gone: 'It is not there any more. Press Save again to save it anyway.',
  elsewhere: 'It was changed somewhere else. Choose which words to keep.',
  openIt: '"{title}" is not saved yet.',
  isLost: 'This can’t be opened here',
  isLostLong: '"{title}" may have been deleted, or be in another topic. You typed: {words}',
});

const KEEP_AFTER_MS = 250;
/** How long until another look at what another window was still typing. */
const LOOK_AGAIN_MS = 60_000;
const isTick = (control) => control.type === 'checkbox';
const readFrom = (control) => (isTick(control) ? Boolean(control.checked) : String(control.value ?? ''));
const isEmpty = (extra) => !extra || Object.values(extra).every((one) => !one || one.length === 0);

/** `kept` keeps things for this window (web/own-typing.js), and `saving` is what the sign shows (web/save-state.js).
 * `confirm` asks the user something and says whether they agreed. */
export function createFormKeeper({ doc, saving, kept, getZone, confirm = null }) {
  /** What is typed and not saved, by vault and name. */
  const forms = new Map();
  /** The forms on the screen. */
  const shown = new Map();
  const loaded = new Map();
  /** The saves on their way: what each one sent, and whether something else was typed since. */
  const going = new Map();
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
    void kept.drop(zone, `form/${name}`).then((isMoreLeft) => {
      // Another window left something here as well. It is the turn of that one now.
      if (!isMoreLeft) return;
      loaded.delete(zone);
      if (getZone() === zone) void load(zone);
    });
  };

  /** Gets what an earlier window left behind. Another one that is still open keeps its own. */
  const load = (zone = getZone()) => {
    if (!loaded.has(zone)) {
      const run = (async () => {
        if (!(await kept.ready(zone))) return void loaded.delete(zone);
        saving.setKept(true);
        const { found, isElsewhere } = await kept.claim(zone, (name) => name.startsWith('form/'));
        for (const { data } of found) {
          const at = `${zone}/${data.name}`;
          forms.set(at, data);
          saving.unsaved(signKey(at));
          shown.get(at)?.putBack();
        }
        if (isElsewhere) {
          const look = () => loaded.get(zone) === run && (loaded.delete(zone), getZone() === zone && void load(zone));
          setTimeout(look, LOOK_AGAIN_MS)?.unref?.();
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
   * control, and gives false when something was lost, so that the user has to see it before it is saved. `latest` gets the values that are stored now. `save` saves, and is given the keys that the user changed, and
   * `hasMore`, which says whether anything was typed since it began. Then the form has to stay as it is.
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
    /** What is being saved now, or was sent without an answer, and whether something else was typed since. */
    let sent = {};
    let isMore = false;
    /** What the boxes said when the user last asked to save it, until it is saved. */
    let asked = null;
    shown.get(at)?.close();
    /** Whether the user was told that the record is gone, and may save it all the same. */
    let isToldGone = false;
    const notice = mk('div', 'tk-kept-form');
    notice.setAttribute('role', 'status');
    notice.hidden = true;
    host.insertBefore(notice, host.firstChild);

    const changed = () => fields.filter((f) => readFrom(f.control) !== start[f.key]).map((f) => f.key);
    /** Those that the user has not settled yet. Words that were changed since are the user's answer. */
    const unsettled = () =>
      Object.keys(clashes).filter((key) => {
        const field = fields.find((f) => f.key === key);
        return !field || readFrom(field.control) === start[key];
      });
    const read = () => {
      const values = { ...clashes };
      for (const f of fields) {
        const now = readFrom(f.control);
        if (now === start[f.key]) continue;
        values[f.key] = { was: start[f.key], now };
        if (f.key in sent) values[f.key].sent = sent[f.key];
        if (clashes[f.key]) values[f.key].mine = clashes[f.key].now;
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
        forget(zone, name);
        notice.hidden = true;
        return;
      }
      const { isAsked = false, again = null } = forms.get(at) ?? {};
      // The user did not ask to save what came after.
      const entry = {
        name,
        title,
        values,
        extra: more,
        ...(isMore ? { isAsked: false, again: null } : { isAsked, again }),
      };
      forms.set(at, entry);
      void store(zone, name, entry);
    };
    const readAll = () => Object.fromEntries(fields.map((f) => [f.key, readFrom(f.control)]));
    /** Something came after the user asked to save. It is not saved by itself, also not when a connection is back. */
    const hasMoved = () => {
      isMore = true;
      const entry = forms.get(at);
      if (entry) Object.assign(entry, { isAsked: false, again: null });
    };
    const typed = () => {
      kept.hold(zone, `form/${name}`);
      saving.unsaved(signKey(at));
      clearTimeout(timer);
      timer = setTimeout(keepNow, KEEP_AFTER_MS);
    };

    const write = (field, value) => {
      if (isTick(field.control)) field.control.checked = value;
      else field.control.value = value;
      // The preview under it, and anything else that follows the typing.
      if (!globalThis.Event) return;
      for (const kind of ['input', 'change']) field.control.dispatchEvent?.(new globalThis.Event(kind));
    };
    const drawNotice = () => {
      notice.textContent = '';
      notice.hidden = false;
      if (unsettled().length === 0) notice.append(mk('span', '', say('isBack')));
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
        const theirs = mk('button', 'mm-icon-btn', say('useTheirs'));
        theirs.type = 'button';
        theirs.onclick = () => {
          delete clashes[key];
          keepNow();
          if (forms.has(at)) drawNotice();
        };
        row.append(mk('span', '', say('clash', { label: field.label, words: String(now) })), mine, theirs);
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
      // A save draws the panel again before it is done. What it sent may be stored a little differently, as "a, b" for
      // "a,b", and is no clash. Only what came after it is put back.
      const onItsWay = going.get(at);
      for (const f of fields) {
        const one = entry.values[f.key];
        if (!one || one.now === start[f.key]) continue;
        if (onItsWay && !(isNew && onItsWay.hasMore())) {
          if (one.now !== onItsWay.sent[f.key]) write(f, one.now);
          continue;
        }
        const isSame = one.was === start[f.key] || ('sent' in one && one.sent === start[f.key]);
        if (isSame && 'mine' in one) clashes[f.key] = { was: one.was, now: one.mine };
        if (isNew || isSame) write(f, one.now);
        else clashes[f.key] = one;
      }
      const isWhole = !entry.extra || extra?.write(entry.extra) !== false;
      clearTimeout(timer);
      if (Object.keys(read()).length === 0 && isEmpty(entry.extra)) {
        // While it is on its way, it is not known yet that it was saved.
        if (!onItsWay) forget(zone, name);
        return;
      }
      saving.unsaved(signKey(at));
      if (unsettled().length > 0) saving.refused(signKey(at), say('elsewhere'));
      drawNotice();
      if (!entry.isAsked || !isWhole || unsettled().length > 0) return;
      [asked, isMore] = [readAll(), false];
      const again = () => run().catch(() => {});
      if (saving.state() === 'offline') entry.again = again;
      else void again();
    };

    /** The fields that someone else changed since the user started. They get the newer value, beside what was typed. */
    const findClashes = async (isByUser) => {
      const stored = latest ? await latest() : {};
      if (!stored && !isNew && !(isByUser && isToldGone)) {
        isToldGone = true;
        throw new Error(say('gone'));
      }
      const now = stored ?? {};
      const mine = read();
      for (const f of fields) {
        if (!(f.key in now) || now[f.key] === start[f.key]) continue;
        start = { ...start, [f.key]: now[f.key] };
        // It was saved after all, and only the answer was lost.
        if (f.key in sent && sent[f.key] === now[f.key]) continue;
        if (mine[f.key] && mine[f.key].now !== now[f.key]) clashes[f.key] = mine[f.key];
        write(f, now[f.key]);
      }
      return unsettled().length > 0;
    };

    async function run({ isByUser = false } = {}) {
      if (saved) return saved;
      // Another vault is open now. It is sent when this one is opened again.
      if (getZone() !== zone) return null;
      [asked, isMore] = [readAll(), false];
      keepNow();
      const entry = forms.get(at);
      if (entry) entry.isAsked = true;
      saving.typed(signKey(at), { isSlow: true });
      saved = (async () => {
        try {
          if (await findClashes(isByUser)) throw new Error(say('elsewhere'));
          if (getZone() !== zone) throw Object.assign(new Error(say('elsewhere')), { isOffline: true });
          sent = readAll();
          [asked, isMore] = [sent, false];
          going.set(at, { sent, hasMore: () => isMore });
          const out = await save({ changed: changed(), hasMore: () => isMore });
          going.delete(at);
          asked = null;
          isToldGone = false;
          clashes = {};
          start = sent;
          if (isMore) {
            // As it is stored: spaces at the end, for one, may be gone.
            start = { ...sent, ...(await latest?.().catch(() => null)) };
            sent = {};
          } else {
            sent = {};
            forget(zone, name);
          }
          // A panel that was drawn again meanwhile has the words that came after.
          const now = shown.get(at);
          if (now !== handle) now?.keep();
          else if (isMore) keepNow();
          notice.hidden = true;
          return out;
        } catch (err) {
          going.delete(at);
          const isAway = isOffline(err);
          if (entry) {
            entry.values = read();
            entry.isAsked = isAway && !isMore;
            entry.again = entry.isAsked ? () => run().catch(() => {}) : null;
            entry.extra = extra?.read() ?? null;
            forms.set(at, entry);
            void store(zone, name, entry);
          }
          if (Object.keys(clashes).length > 0) {
            drawNotice();
            notice.scrollIntoView?.({ block: 'nearest' });
          }
          // Nothing was typed, so nothing waits. Whoever pressed Save is told why.
          if (!entry && !isMore) saving.saved(signKey(at));
          else if (isAway) saving.unsaved(signKey(at));
          else saving.refused(signKey(at), err.message);
          if (shown.get(at) !== handle) shown.get(at)?.putBack();
          throw err;
        } finally {
          saved = null;
        }
      })();
      return saved;
    }

    // A browser also says "change" when the box is only left, and then nothing new was typed.
    const changedIn = (field) => {
      const now = readFrom(field.control);
      // A panel that was drawn again meanwhile did not ask itself. What is to be saved is with what is kept.
      const entry = forms.get(at);
      const toSave =
        asked ?? (entry?.isAsked && { ...start, [field.key]: entry.values[field.key]?.now ?? start[field.key] });
      if (toSave && now !== toSave[field.key]) hasMoved();
      typed();
    };
    const listen = (field) => {
      field.control.addEventListener?.('input', () => changedIn(field));
      field.control.addEventListener?.('change', () => changedIn(field));
    };
    for (const f of fields) listen(f);
    const handle = {
      isShown,
      save: () => run({ isByUser: true }),
      /** Something changed that is not in a control. */
      typed: () => {
        if (asked || forms.get(at)?.isAsked) hasMoved();
        typed();
      },
      putBack,
      keep: keepNow,
      /** The form was emptied for the next one. */
      restart: () => {
        start = readAll();
        [sent, asked, isMore] = [start, start, false];
        clashes = {};
        notice.hidden = true;
      },
      /** Forgets what was typed, because the user chose to. */
      forget: () => (clearTimeout(timer), (timer = null), forget(zone, name)),
      close: () => {
        if (timer) keepNow();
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

  /** What was typed for something that can't be opened, such as a deleted note. The user reads it, and lets it go or not. */
  const askAbout = async ({ name, title, values }) => {
    const zone = getZone();
    const words = Object.values(values ?? {}).map(({ now }) => String(now));
    const isLetGo = await confirm({
      title: say('isLost'),
      message: say('isLostLong', { title: title || name, words: words.filter(Boolean).join(' / ') }),
      confirmLabel: say('letGo'),
      cancelLabel: say('keepIt'),
    });
    if (isLetGo) forget(zone, name);
  };

  return {
    open,
    load,
    /** For something that was deleted: there is nothing to save it in. */
    forget(name, zone = getZone()) {
      const at = `${zone}/${name}`;
      if (shown.has(at)) shown.get(at).forget();
      else if (forms.has(at)) forget(zone, name);
    },
    /** What opens the form of this name, when the user presses the sign or a save has to be sent again. */
    onReopen: (fn) => (reopen = fn),
    /** Opens the first form that waits for the user. False when there is none, or it is on the screen already. */
    showWaiting() {
      const zone = getZone();
      const first = [...forms].find(([at]) => at.startsWith(`${zone}/`) && !shown.get(at)?.isShown());
      if (!first || !reopen) return false;
      if (reopen(first[1].name) !== false) return true;
      if (!confirm) return false;
      void askAbout(first[1]);
      return true;
    },
    /** Whether a form is being saved now. It says by itself how that ended. */
    isSaving: () => going.size > 0,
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
