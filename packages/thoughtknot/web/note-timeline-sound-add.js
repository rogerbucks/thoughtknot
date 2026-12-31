// Two ways to get a new sound for a timeline (#3345): a file from the device, and the user's own voice. Both are kept as
// an item in the note first, so the sound is also there without the timeline.

import { capture, isForPrivate } from './note-files.js';
import { isAway } from './note-show-keys.js';
import { barButton, mk } from './note-screen-menus.js';
import { buildCapturePlan } from './uxin-capture-and-tabs.js';
import { clock } from './note-timeline-fx.js';
import { region } from './region.js';
import { oncePerPress, pressToThrow, sureWords, unsent } from './unsent-files.js';
import { wordsFor } from './words.js';

const say = wordsFor('timeline-record', {
  refused: 'The microphone is not allowed here. Allow it in the settings of your browser, then try again.',
  none: 'No microphone was found.',
  failed: 'The recording did not start. {why}',
  unable: 'This browser can’t record.',
  name: 'My voice, {when}',
  recording: 'Stop and keep it, {time}',
  isOn: 'The microphone is on',
  keep: 'Stop and keep the recording',
  cancel: 'Stop without keeping it',
  stopped: 'Recording stopped. Nothing was kept.',
});
/** The first one that the browser can write. Safari has only the first. */
const TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
/** Clear for a voice, and an hour of it is about 30 MB. A browser can use more, so what was recorded is counted too. */
const BITS = 64_000;
const MOST_MS = 60 * 60_000;
const MOST_BYTES = 45 * 1024 * 1024;
/** How often a recording for Private asks for something there, so that it doesn't lock while the user speaks. */
const AWAKE_MS = 15_000;
/** How long the button that throws a recording away asks if that is meant. */
const ASKS_MS = 6000;

/** Some regions write a date with slashes, and the name of a file begins after its last one. */
export const voiceName = (date) => say('name', { when: region().moment(date) }).replace(/[\\/]/g, '-');

/** What the button says while it records. */
export const lasts = (recording) => say('recording', { time: clock(recording.lasts()) });

/** What the button says that throws the recording away. It asks first. */
export const dropWords = ({ asked }) => (asked.isSure ? sureWords() : say('cancel'));

/** The open note, for as long as a sound takes to get ready. The user can be anywhere by then, also in other notes. */
export function placeOf(ctx, tl) {
  const base = ctx.coreBase();
  const { noteId } = tl;
  const note = ctx.local.nodes.find((n) => n.id === noteId);
  return { base, note, isOpen: () => tl.noteId === noteId && ctx.coreBase() === base };
}

/** Keeps files in that note, and puts them on its timeline while it is still open. */
async function keepFiles(ctx, files, { base, note, isOpen }, add, isOnly = false) {
  const { local } = ctx;
  const items = files.map((file) => ({ kind: 'media', title: file.name.replace(/\.[a-z0-9]+$/i, ''), file }));
  const plan = buildCapturePlan({
    containerId: note.id,
    defaultTopic: note.topic || undefined,
    items,
    activeFocusFilter: local.focusFilter,
  });
  await capture(ctx, plan, base, { isOnly, onMade: (node) => isOpen() && add(node) });
}

/** Lets the user choose sounds, then gives each one that was kept to `add`. */
export function addFiles(ctx, add) {
  const input = ctx.doc.createElement('input');
  Object.assign(input, { type: 'file', multiple: true, accept: 'audio/*,video/*' });
  const place = placeOf(ctx, ctx.timeline);
  input.onchange = () => {
    if (input.files.length > 0) void keepFiles(ctx, [...input.files], place, add);
  };
  input.click();
}

/** Says that the microphone is on, over everything else in the note, with a way to stop it. */
function showBar({ doc, hostEl }, tl) {
  const bar = mk(doc, 'div', 'tk-tl-recording');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', say('isOn'));
  const { recording } = tl;
  const keep = barButton(doc, {
    key: 'tl-recording-keep',
    label: say('keep'),
    text: lasts(recording),
    run: recording.keep,
  });
  let drop = null;
  const drawDrop = () => {
    const hadFocus = drop && doc.activeElement === drop;
    const next = barButton(doc, {
      key: 'tl-recording-drop',
      label: dropWords(recording),
      ...(recording.asked.isSure ? { text: dropWords(recording) } : { iconName: 'bin' }),
    });
    next.onclick = recording.drop;
    oncePerPress(next);
    drop?.replaceWith(next);
    drop = next;
    if (hadFocus) next.focus();
  };
  drawDrop();
  bar.append(mk(doc, 'span', 'tk-tl-recording-dot'), keep, drop);
  hostEl.append(bar);
  return { remove: () => bar.remove(), said: keep.querySelector?.('.tk-nb-text'), drawDrop };
}

/** Records from the microphone until the user stops it. `tl.recording` is there for as long as it runs. */
export async function recordVoice(ctx, tl, add) {
  const win = ctx.doc.defaultView ?? globalThis;
  const { MediaRecorder, navigator } = win;
  if (!MediaRecorder || !navigator?.mediaDevices?.getUserMedia) return void ctx.setStatus(say('unable'));
  if (tl.recording || tl.isAsking) return;
  const place = placeOf(ctx, tl);
  tl.isAsking = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    const why = { NotAllowedError: say('refused'), NotFoundError: say('none') }[err.name];
    return void ctx.setStatus(why ?? say('failed', { why: err.message }));
  } finally {
    tl.isAsking = false;
  }
  if (!place.isOpen() || !ctx.local.timelineOpen || isAway(ctx.hostEl)) {
    // The question was open for longer than the note was.
    for (const track of stream.getTracks()) track.stop();
    return void ctx.setStatus(say('stopped'));
  }
  tl.halt();
  const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  let recorder;
  try {
    recorder = new MediaRecorder(stream, { audioBitsPerSecond: BITS, ...(mimeType ? { mimeType } : {}) });
    recorder.start(1000);
  } catch (err) {
    for (const track of stream.getTracks()) track.stop();
    return void ctx.setStatus(say('failed', { why: err.message }));
  }
  const parts = [];
  const from = Date.now();
  let isKept = true;
  let isDone = () => {};
  const isPrivate = isForPrivate(place.base);
  const wake = () =>
    void ctx
      .userApi()?.(`${place.base}/typing-key`)
      .catch(() => {});
  const awake = isPrivate ? setInterval(wake, AWAKE_MS) : null;
  if (awake) wake();
  const redraw = () => ctx.screen.panels.current() === 'sounds' && ctx.screen.fill.sounds();
  const timer = setInterval(() => {
    const isMuch = Date.now() - from > MOST_MS || size > MOST_BYTES;
    // The microphone is never on where nothing on the screen says so.
    if (isMuch || isAway(ctx.hostEl)) return tl.recording.keep();
    // The user didn't mean it, and goes on.
    if (asked.isSure && Date.now() - asked.isSure > ASKS_MS) {
      asked.isSure = 0;
      drawAsked();
    }
    const b = ctx.screen.body.sounds.querySelector?.('[data-k="tl-sound-record"] .tk-nm-label');
    for (const el of [b, bar.said]) if (el) el.textContent = lasts(tl.recording);
  }, 1000);
  let size = 0;
  recorder.ondataavailable = ({ data }) => {
    if (data.size > 0) parts.push(data);
    size += data.size;
  };
  recorder.onstop = async () => {
    for (const id of [timer, awake]) clearInterval(id);
    bar.remove();
    for (const track of stream.getTracks()) track.stop();
    tl.recording = null;
    redraw();
    if (!isKept || parts.length === 0) {
      isDone();
      return void ctx.setStatus(say('stopped'));
    }
    const type = (recorder.mimeType || 'audio/webm').split(';')[0];
    const file = new win.File(parts, `${voiceName(new Date())}.${type.split('/')[1]}`, { type });
    // It is on its way, or kept in the page, before the recording counts as over.
    await keepFiles(ctx, [file], place, add, true).finally(isDone);
  };
  // One that ends by itself, as when the microphone is taken out, is kept too.
  const end = (keep) => {
    if (recorder.state === 'inactive') return;
    isKept = keep;
    recorder.stop();
  };
  /** It is nowhere else, so one press by accident doesn't lose it. */
  const asked = { isSure: 0 };
  const drawAsked = () => {
    bar.drawDrop();
    redraw();
  };
  const drop = (ev) => {
    const means = pressToThrow(asked, ev);
    if (means === 'throw') end(false);
    if (means === 'ask') drawAsked();
  };
  tl.recording = { lasts: () => Date.now() - from, keep: () => end(true), cancel: () => end(false), asked, drop };
  isDone = unsent.begin(ctx.doc, { stop: tl.recording.keep, isPrivate });
  const bar = showBar(ctx, tl);
  redraw();
}

/** How long a file is, in milliseconds, or null when it can't be played here. */
export function lengthOfFile(doc, url) {
  const el = doc.createElement('audio');
  return new Promise((resolve) => {
    const done = (value) => {
      el.removeAttribute('src');
      el.load?.();
      resolve(value);
    };
    el.preload = 'metadata';
    el.onerror = () => done(null);
    el.ondurationchange = () => {
      // A recording doesn't say how long it is until its end was looked for.
      if (el.duration === Infinity) el.currentTime = 1e7;
      else if (el.duration > 0) done(Math.round(el.duration * 1000));
    };
    el.src = url;
  });
}
