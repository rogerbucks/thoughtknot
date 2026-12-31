// The one list of what the app can do (#3425). Buttons, shortcuts and the command palette read it, so they stay in
// step. A screen gives its own actions with `appActions.set('its name', [...])`, and giving them again replaces them.
//
// An action:
//   id        its name, such as 'note.undo'
//   scope     where it works: 'app' is everywhere, 'note' the note screen, 'note.item' the item selected there
//   group     the heading it is listed under
//   label     what it does, in plain words
//   words     other words a person may type for it
//   keys      its shortcuts, such as ['mod+z']. `mod` is Command on a Mac and Ctrl elsewhere. 'g f' is G and then F
//   isHandled its screen reads its keys itself, so they are only listed here
//   isRisky   never offered first, because Enter alone would do it
//   state     says whether it can be done now: null when it is not for this window, or { off: 'why not' } or { off: '' }.
//             With { off: '', fit: 0 to 1 } it also says how well it suits what the user is doing, for the order of a list
//   run       does it. An action without one is only there to list its keys
//   press     what its key does, when that is not to open its choices
//   choices   gives what to choose from, each { value, label }, and `run` gets the value
import { wordsFor } from './words.js';

const say = wordsFor('appActions', {
  notPossibleHere: 'That is not possible here.',
  chooseOneList: 'Choose one of the list first.',
});

const isWithin = (inner, outer) => outer === 'app' || inner === outer || inner.startsWith(`${outer}.`);
const canMeet = (a, b) => isWithin(a, b) || isWithin(b, a);

/** What a computer or browser already does with a key. An action may not take one of these. */
const TAKEN = new Set([...'acvxpqtwnrl'].map((letter) => `mod+${letter}`));

const partsOf = (press) => (press.endsWith('++') ? [...press.slice(0, -2).split('+'), '+'] : press.split('+'));

/** Whether a key event is this press, such as 'mod+shift+z'. */
export function isPress(ev, press) {
  const parts = partsOf(press.toLowerCase());
  const key = parts.at(-1);
  if (parts.includes('mod') !== Boolean(ev.metaKey || ev.ctrlKey) || parts.includes('alt') !== Boolean(ev.altKey)) {
    return false;
  }
  const isLetter = /^[a-z]$/.test(key);
  // A sign such as ? needs Shift on some keyboards and not on others.
  const isSign = key.length === 1 && !isLetter && !/\d/.test(key);
  if (!isSign && parts.includes('shift') !== Boolean(ev.shiftKey)) return false;
  // On a Mac, Option changes the letter that is typed, so the place of the key is read instead.
  if (isLetter && ev.altKey) return ev.code === `Key${key.toUpperCase()}`;
  return String(ev.key).toLowerCase() === key;
}

/** Keys that two actions share where both can work, and keys that belong to the computer. Empty when all is well. */
export function findClashes(actions) {
  const uses = actions.flatMap((action) => (action.keys || []).map((keys) => ({ action, keys: keys.toLowerCase() })));
  const found = uses.filter(({ keys }) => TAKEN.has(keys)).map(({ action, keys }) => `${keys}: ${action.id}`);
  for (const [i, one] of uses.entries()) {
    for (const other of uses.slice(i + 1)) {
      // G on its own would leave no way to press G and then F.
      const isSame =
        one.keys === other.keys || one.keys.startsWith(`${other.keys} `) || other.keys.startsWith(`${one.keys} `);
      if (isSame && canMeet(one.action.scope, other.action.scope)) {
        found.push(`${one.keys}: ${one.action.id}, ${other.action.id}`);
      }
    }
  }
  return found;
}

export function createActionList() {
  const owners = new Map();
  const every = () => [...owners.values()].flat();
  const stateOf = (action) => (action.state ? action.state() : { off: '' });
  const find = (id) => every().find((action) => action.id === id) || null;
  return {
    /** Replaces all actions of one screen. Answers with a function that takes them away again. */
    set(owner, actions) {
      const others = [...owners].filter(([name]) => name !== owner).flatMap(([, list]) => list);
      const ids = [...others, ...actions].map(({ id }) => id);
      const twice = ids.find((id, i) => ids.indexOf(id) !== i);
      if (twice) throw new Error(`Two actions are called "${twice}".`);
      const list = [...actions];
      owners.set(owner, list);
      return () => void (owners.get(owner) === list && owners.delete(owner));
    },
    every,
    find,
    /** What this window can do, each with why it can't be done just now, or '', and how well it suits the moment. */
    list() {
      return every().flatMap((action) => {
        const state = action.run ? stateOf(action) : null;
        return state ? [{ action, off: state.off, fit: state.fit ?? 0 }] : [];
      });
    },
    /** Whether it can be done now. */
    can(id) {
      const action = find(id);
      return Boolean(action?.run) && stateOf(action)?.off === '';
    },
    /** Does it, when it can be done now. Answers with why not, or ''. */
    async run(id, choice) {
      const action = find(id);
      const state = action?.run ? stateOf(action) : null;
      if (!state) return say('notPossibleHere');
      if (state.off) return state.off;
      if (action.choices && !action.choices().some(({ value }) => value === choice)) return say('chooseOneList');
      await action.run(choice);
      return '';
    },
    /** The action for a key event, of those that can be done now and whose screen does not read the key itself. */
    forKey(ev) {
      if (ev.isComposing) return null;
      const isIt = (action) => action.run && !action.isHandled && action.keys?.some((keys) => isPress(ev, keys));
      return every().find((action) => isIt(action) && stateOf(action)?.off === '') || null;
    },
  };
}

export const appActions = createActionList();
