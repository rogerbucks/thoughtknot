// The sounds of a timeline on the screen (#3345): the panel where they are added and set, the words that are shown while
// someone speaks, and the elements that play. note-timeline-sound.js decides what is heard when.

import { untitled } from './common-words.js';
import { fileUrl } from './note-files.js';
import { isAway } from './note-show-keys.js';
import { barButton, keepFocus, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { lengthOf, newId, withSound, withoutSound } from './note-timeline-data.js';
import { clock } from './note-timeline-fx.js';
import { createSounds, heardFor } from './note-timeline-sound.js';
import { addFiles, dropWords, lasts, lengthOfFile, placeOf, recordVoice } from './note-timeline-sound-add.js';
import { wordsBox } from './note-timeline-typed.js';
import { region } from './region.js';
import { oncePerPress } from './unsent-files.js';
import { placesShown } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('timeline-sounds', {
  none: 'No sounds yet. Add music, a voice or a sound effect. It plays from where the playhead is.',
  when: 'from {from} to {to}',
  off: 'off',
  gone: 'its file was deleted',
  music: 'Music',
  speech: 'Speech',
  sound: 'Effect',
  kind: 'What it is',
  softer: 'Music gets softer while someone speaks.',
  fixed: 'Loudness is set with the buttons of this device. Its browser can’t change it for one sound.',
  isOn: 'On',
  loudness: 'Loudness',
  begins: 'Leave out at its start',
  ends: 'Play it until',
  place: 'When it starts',
  here: 'At the playhead',
  earlier: 'Start earlier',
  later: 'Start later',
  remove: 'Take off',
  removed: '"{name}" taken off the timeline. It is still in the note.',
  added: '"{name}" plays from {at}.',
  add: 'Add a sound',
  choose: 'Choose a file',
  device: 'from this device',
  record: 'Record your voice',
  only: 'only in ThoughtKnot itself',
  have: 'In this note already',
  press: 'The browser held the sound back. Press Play again.',
  showing: 'The browser held a sound back. Go back one step, then on again.',
  unread: '"{name}" is in the note, but this browser can’t play it.',
});
const STEP = 500;
const LOOK_MS = 250;
/** How often the sounds of a note inside that repeats are played at most. */
const MOST_TIMES = 500;

const nodeOf = ({ local }, id) => local.nodes.find((n) => n.id === id);

const mimeOf = (node) => {
  try {
    const held = typeof node.content_json === 'string' ? JSON.parse(node.content_json) : node.content_json;
    return String(held?.mime ?? '');
  } catch {
    return '';
  }
};

/** What can be put on the timeline: sounds and videos in the open note that have a file, and are not on it yet. */
export function inTheNote(ctx, tl) {
  const { local } = ctx;
  const on = new Set(tl.data.sounds.map((one) => one.nodeId));
  const here = new Set(placesShown(local, tl.noteId).map((p) => p.child_id));
  return local.nodes.filter(
    (n) => here.has(n.id) && !on.has(n.id) && /^(?:audio|video)\//.test(mimeOf(n)) && fileUrl(ctx, n),
  );
}

/** On an iPhone and an iPad a page can't set how loud a sound is. It goes back by itself, at once or a moment later. */
function checkLoudness(ctx, tl) {
  if (tl.isLoudFixed !== undefined) return;
  tl.isLoudFixed = false;
  const el = ctx.doc.createElement('audio');
  el.volume = 0.5;
  setTimeout(() => {
    if (el.volume === 0.5) return;
    tl.isLoudFixed = true;
    if (ctx.screen.panels.current() === 'sounds') fillSounds(ctx, tl);
  }, LOOK_MS);
}

/** Puts an item on the timeline, from the playhead on. */
export async function addSound(ctx, tl, node, kind = null) {
  const at = Math.round(tl.now());
  const place = placeOf(ctx, tl);
  const long = await lengthOfFile(ctx.doc, fileUrl(ctx, node));
  if (!place.isOpen()) return;
  const name = node.title || untitled();
  if (long === null) return void ctx.setStatus(say('unread', { name }));
  const track = { id: newId('track'), name, audio_node_id: node.id, duration_ms: long };
  const how = { at, kind: kind ?? (long > 20_000 ? 'music' : 'sound') };
  tl.openSound = track.id;
  await tl.change(
    (now) => now && { tracks: { add: [track] }, set: withSound(now, track.id, how) },
    say('added', { name, at: clock(at) }),
  );
}

/** Changes one sound. Nothing happens when it is gone by then. */
export const setSound = (tl, id, make, message = null) =>
  tl.change((now) => {
    const one = now?.sounds.find((sound) => sound.id === id);
    const patch = one && make(one);
    return patch ? { set: withSound(now, id, patch) } : null;
  }, message);

function slider(doc, { key, label, value, max, step, show, save, isOff = false }) {
  const row = mk(doc, 'label', 'tk-tl-slide');
  const said = mk(doc, 'span', 'tk-tl-label', show(value));
  const input = mk(doc, 'input');
  Object.assign(input, {
    type: 'range',
    min: '0',
    max: String(max),
    step: String(step),
    value: String(value),
    disabled: isOff,
  });
  input.dataset.k = key;
  input.setAttribute('aria-valuetext', show(value));
  input.oninput = () => {
    said.textContent = show(Number(input.value));
    input.setAttribute('aria-valuetext', said.textContent);
  };
  input.onchange = () => void save(Number(input.value));
  row.append(mk(doc, 'span', '', label), input, said);
  return row;
}

/** Everything that can be set about one sound. */
function renderSettings(ctx, tl, sound) {
  const { doc } = ctx;
  const { id } = sound;
  const box = mk(doc, 'div', 'tk-tl-sound-set');
  const set = (patch) => setSound(tl, id, () => patch);
  const kinds = mk(doc, 'div', 'tk-nm-seg');
  kinds.setAttribute('role', 'group');
  kinds.setAttribute('aria-label', say('kind'));
  for (const kind of ['music', 'speech', 'sound']) {
    const checked = sound.kind === kind;
    kinds.append(menuRow(doc, { key: `tl-kind-${kind}`, label: say(kind), checked, run: () => void set({ kind }) }));
  }
  const move = (by) => setSound(tl, id, ({ at }) => ({ at: Math.max(0, at + by) }));
  const place = mk(doc, 'div', 'tk-tl-choices');
  place.append(
    mk(doc, 'span', 'tk-tl-label', say('place')),
    barButton(doc, { key: 'tl-sound-earlier', label: say('earlier'), text: '−', run: () => void move(-STEP) }),
    mk(doc, 'span', 'tk-tl-label', clock(sound.at, { tenths: true })),
    barButton(doc, { key: 'tl-sound-later', label: say('later'), text: '+', run: () => void move(STEP) }),
    barButton(doc, {
      key: 'tl-sound-here',
      label: say('here'),
      text: say('here'),
      run: () => void set({ at: Math.round(tl.now()) }),
    }),
  );
  const time = (ms) => clock(ms, { tenths: true });
  const ends = { max: sound.long, step: 100, show: time };
  box.append(
    kinds,
    mk(doc, 'p', 'tk-tl-hint', say(tl.isLoudFixed ? 'fixed' : 'softer')),
    place,
    slider(doc, {
      key: 'tl-sound-volume',
      label: say('loudness'),
      value: Math.round(sound.volume * 100),
      max: 100,
      step: 5,
      show: (n) => region().percent(n / 100),
      save: (n) => set({ volume: n / 100 }),
      isOff: tl.isLoudFixed,
    }),
    slider(doc, {
      ...ends,
      key: 'tl-sound-from',
      label: say('begins'),
      value: sound.from,
      save: (from) => setSound(tl, id, ({ to }) => ({ from: Math.min(from, to - 100) })),
    }),
    slider(doc, {
      ...ends,
      key: 'tl-sound-to',
      label: say('ends'),
      value: sound.to,
      save: (to) => setSound(tl, id, ({ from }) => ({ to: Math.max(to, from + 100) })),
    }),
  );
  if (sound.kind === 'speech') box.append(wordsBox(ctx, tl, sound));
  return box;
}

function renderSound(ctx, tl, sound) {
  const { doc } = ctx;
  const { id, name } = sound;
  const isOpen = tl.openSound === id;
  const card = mk(doc, 'div', 'tk-tl-sound');
  const end = sound.at + heardFor(sound);
  const when = say('when', { from: clock(sound.at), to: clock(end) });
  const hint = !nodeOf(ctx, sound.nodeId) ? say('gone') : sound.isOff ? say('off') : when;
  const open = menuRow(doc, {
    key: `tl-sound-${id}`,
    label: name,
    hint,
    run: () => {
      tl.openSound = isOpen ? null : id;
      ctx.screen.fill.sounds();
    },
  });
  open.setAttribute('aria-expanded', String(isOpen));
  const remove = () => {
    tl.openSound = null;
    const off = (now) => ({ tracks: { remove: [id] }, set: withoutSound(now, id) });
    void tl.change((now) => (now?.sounds.some((one) => one.id === id) ? off(now) : null), say('removed', { name }));
  };
  const turn = () => void setSound(tl, id, ({ isOff }) => ({ isOff: !isOff }));
  const top = mk(doc, 'div', 'tk-tl-sound-top');
  top.append(
    open,
    barButton(doc, {
      key: `tl-sound-on-${id}`,
      label: `${say('isOn')}: ${name}`,
      text: say('isOn'),
      pressed: !sound.isOff,
      run: turn,
    }),
    barButton(doc, { key: `tl-sound-off-${id}`, label: `${say('remove')}: ${name}`, iconName: 'bin', run: remove }),
  );
  card.append(top);
  if (isOpen) card.append(renderSettings(ctx, tl, sound));
  return card;
}

const fillSounds = (ctx, tl) => keepFocus(ctx.doc, ctx.hostEl, () => drawSounds(ctx, tl));

function drawSounds(ctx, tl) {
  const { doc, screen } = ctx;
  const body = screen.body.sounds;
  tl.isDrawing = true;
  body.textContent = '';
  tl.isDrawing = false;
  if (!tl.data) return;
  checkLoudness(ctx, tl);
  const { sounds } = tl.data;
  if (sounds.length === 0) body.append(mk(doc, 'p', 'tk-tl-hint', say('none')));
  for (const sound of sounds) body.append(renderSound(ctx, tl, sound));
  const isUser = Boolean(ctx.userApi());
  const add = (node, kind) => addSound(ctx, tl, node, kind);
  const only = isUser ? null : say('only');
  body.append(menuHeading(doc, say('add')));
  const choose = () => addFiles(ctx, add);
  const hint = only ?? say('device');
  body.append(menuRow(doc, { key: 'tl-sound-file', label: say('choose'), hint, disabled: !isUser, run: choose }));
  const { recording } = tl;
  const label = recording ? lasts(recording) : say('record');
  const record = () => (recording ? recording.keep() : void recordVoice(ctx, tl, (node) => add(node, 'speech')));
  body.append(menuRow(doc, { key: 'tl-sound-record', label, hint: only, disabled: !isUser, run: record }));
  if (recording) {
    const drop = menuRow(doc, { key: 'tl-sound-cancel', label: dropWords(recording) });
    drop.onclick = recording.drop;
    oncePerPress(drop);
    body.append(drop);
  }
  const have = inTheNote(ctx, tl);
  if (have.length > 0) body.append(menuHeading(doc, say('have')));
  for (const node of have) {
    const run = () => void add(node);
    body.append(menuRow(doc, { key: `tl-sound-have-${node.id}`, label: node.title || untitled(), run }));
  }
}

/** What is heard: the sounds of the timeline itself, or without any those of the first note inside that runs along. */
export function heardIn(data) {
  if (!data || data.sounds.length > 0) return data?.sounds ?? [];
  const one = data.inner?.find(({ how, data: its }) => ['follow', 'loop'].includes(how) && its.sounds.length > 0);
  if (!one) return [];
  // On clicks a sound runs on by itself, so there it is not begun again at each time round.
  const isAgain = one.how === 'loop' && data.unit !== 'click' && one.data.unit !== 'click';
  const times = isAgain ? Math.max(1, Math.ceil((lengthOf(data) - one.at) / one.long)) : 1;
  // Each time round has an id of its own, and one element plays them all.
  return Array.from({ length: Math.min(times, MOST_TIMES) }, (_, i) =>
    one.data.sounds.map((sound) => {
      const more = i === 0 ? {} : { id: `${sound.id}#${i}`, of: sound.id };
      return { ...sound, ...more, at: sound.at + one.at + i * (one.long ?? 0) };
    }),
  ).flat();
}

/** Plays the sounds of one timeline: that of the open note, or of a note inside it. */
export function soundsFor(ctx, { player, halt, isOnClicks, onQuiet = () => {} }) {
  const { doc, hostEl, ui } = ctx;
  let words = null;
  const kept = new Map();
  /** A video plays where it is in the note, and a sound from an element of its own. */
  function elementOf({ id: own, of: id = own, nodeId }) {
    const node = nodeOf(ctx, nodeId);
    const url = node && fileUrl(ctx, node);
    if (!url) return null;
    if (mimeOf(node).startsWith('video/')) {
      const boxes = [...(ui.treeHost.querySelectorAll?.('[data-node-id]') ?? [])];
      const video = boxes.find((el) => el.dataset.nodeId === nodeId)?.querySelector?.('video');
      if (video) {
        const was = kept.get(id);
        if (was) {
          was.el.pause();
          was.el.removeAttribute('src');
          kept.delete(id);
        }
        return video;
      }
    }
    const was = kept.get(id);
    if (was?.url === url) return was.el;
    const el = doc.createElement('audio');
    Object.assign(el, { preload: 'auto', src: url });
    kept.set(id, { url, el });
    return el;
  }
  const sounds = createSounds({
    elementOf,
    // Between two moments of a presentation the playhead waits too, and a sound runs on.
    isOnClicks: () => isOnClicks() || Boolean(ctx.show?.isOn()),
    onWords(said) {
      if (!words) {
        words = hostEl.appendChild(mk(doc, 'p', 'tk-tl-words'));
        words.dir = 'auto';
      }
      words.textContent = said ?? '';
      words.hidden = !said;
    },
    onRefused: () => ctx.setStatus(say(ctx.show?.isOn() ? 'showing' : 'press')),
  });
  /** Nothing is heard where nothing on the screen can stop it. */
  let timer = null;
  const isGoing = () => player.playing || sounds.playing().length > 0;
  const watch = () => {
    if (timer !== null || !isGoing()) return;
    timer = setInterval(() => {
      if (isAway(hostEl)) halt();
      if (isGoing()) return;
      clearInterval(timer);
      timer = null;
      onQuiet();
    }, LOOK_MS);
  };
  return {
    ...sounds,
    follow(now) {
      sounds.follow(now);
      watch();
    },
    reach(from, to) {
      sounds.reach(from, to);
      watch();
    },
    resume(ms) {
      sounds.resume(ms);
      watch();
    },
    /** Brings the sounds up to date with the note. */
    show(data) {
      const all = heardIn(data);
      for (const [id, { el }] of kept) {
        if (all.some((one) => (one.of ?? one.id) === id)) continue;
        kept.delete(id);
        el.pause();
        el.removeAttribute('src');
      }
      sounds.set(all);
    },
  };
}

/** The sounds of the timeline of the open note, with their panel. */
export function bindSounds(ctx, tl) {
  const sounds = soundsFor(ctx, {
    player: tl.player,
    halt: () => tl.halt(),
    isOnClicks: () => tl.data?.unit === 'click',
    // The button that stops it goes with it.
    onQuiet: () => ctx.hostEl.querySelector?.('[data-k="tl-quiet"]') && tl.redraw(),
  });
  return {
    ...sounds,
    show(data) {
      sounds.show(data);
      ctx.screen.fill.sounds = () => fillSounds(ctx, tl);
      if (ctx.screen.panels.current() === 'sounds') fillSounds(ctx, tl);
    },
  };
}
