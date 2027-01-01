// What is typed between a press on words and the box that opens there (#3877). Without this the first letters would be
// shortcuts: "c" marks a note as checked, and Backspace would reach the note instead of its words.

const isOneLetter = (key) => [...(key ?? '')].length === 1;
/** AltGr makes letters on many keyboards, and some computers call it Ctrl and Alt. */
const isShortcut = (ev) => (ev.ctrlKey || ev.metaKey || ev.altKey) && !ev.getModifierState?.('AltGraph');

/** Types the keys at the cursor of a box, in the order they were pressed. */
function typeIn(box, keys) {
  let words = box.value;
  let at = box.selectionStart ?? words.length;
  const from = at;
  let first = at;
  for (const key of keys) {
    if (key !== 'Backspace') {
      words = words.slice(0, at) + key + words.slice(at);
      at += key.length;
    } else if (at > 0) {
      const size = [...words.slice(0, at)].at(-1).length;
      words = words.slice(0, at - size) + words.slice(at);
      at -= size;
      first = Math.min(first, at);
    }
  }
  const typed = words.slice(first, at);
  if (box.put) return void box.put(first, from, typed, at, at);
  box.value = words;
  box.setSelectionRange(at, at);
  box.oninput?.({ inputType: 'insertText', data: typed });
}

/** Keeps the keys from `hold` until the box is there. The first one opens it at once. */
export function createTypedAhead({ doc, local }) {
  let held = null;
  const isInBox = () => {
    const at = doc.activeElement;
    return !at?.readOnly && (/^(?:INPUT|TEXTAREA|SELECT)$/i.test(at?.tagName ?? '') || Boolean(at?.isContentEditable));
  };
  // On the window, so that it hears of a key before any shortcut does.
  (doc.defaultView ?? doc).addEventListener?.(
    'keydown',
    (ev) => {
      if (!held || ev.isComposing || isShortcut(ev) || isInBox()) return;
      const key = ev.key === 'Enter' ? '\n' : ev.key;
      if (!isOneLetter(key) && key !== 'Backspace') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      held.keys.push(key);
      held.open();
    },
    true,
  );
  return {
    /** Runs `go` after a while, or at the first key. `go` says whether a box opened, and `onLost` gets what has no place. */
    hold(go, ms, onLost) {
      const mine = { keys: [], open: () => {}, isOpening: false };
      const open = async () => {
        clearTimeout(mine.timer);
        mine.isOpening = true;
        mine.open = () => {};
        let isOpen = false;
        try {
          isOpen = await go();
        } finally {
          if (held === mine) held = null;
          const words = mine.keys.filter((key) => key !== 'Backspace').join('');
          if (mine.keys.length > 0 && isOpen === true && local.editing) typeIn(local.editing.box, mine.keys);
          else if (words.trim()) onLost(words);
        }
      };
      mine.open = () => void open();
      mine.timer = setTimeout(mine.open, ms);
      held = mine;
    },
    /** Whether a box is on its way, and keeps what is typed until then. */
    isOpening: () => Boolean(held?.isOpening),
    /** For a press that turned out to be for something else. One that is opening already goes on. */
    drop() {
      clearTimeout(held?.timer);
      held = null;
    },
  };
}
