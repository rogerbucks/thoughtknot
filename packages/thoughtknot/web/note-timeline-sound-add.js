// Two ways to get a new sound for a timeline (#3345): a file from the device, and the user's own voice. Both are kept as
// an item in the note first, so the sound is also there without the timeline.

import { capture } from './note-files.js';
import { barButton, mk } from './note-screen-menus.js';
import { buildCapturePlan } from './uxin-capture-and-tabs.js';
import { clock } from './note-timeline-fx.js';
import { region } from './region.js';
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

/** What the button says while it records. */
export const lasts = (recording) => say('recording', { time: clock(recording.lasts()) });

/** Keeps files in the open note, and gives the items that were made. */
async function keepFiles(ctx, files, noteId) {
  const { local } = ctx;
  const note = local.nodes.find((n) => n.id === noteId);
  const items = files.map((file) => ({ kind: 'media', title: file.name.replace(/\.[a-z0-9]+$/i, ''), file }));
  const plan = buildCapturePlan({
    containerId: note.id,
    defaultTopic: note.topic || undefined,
    items,
    activeFocusFilter: local.focusFilter,
  });
  return (await capture(ctx, plan)) ?? [];
}

/** Lets the user choose sounds, then gives each one that was kept to `add`. */
export function addFiles(ctx, add) {
  const input = ctx.doc.createElement('input');
  Object.assign(input, { type: 'file', multiple: true, accept: 'audio/*,video/*' });
  const { timeline: tl } = ctx;
  const { noteId } = tl;
  input.onchange = async () => {
    if (input.files.length === 0) return;
    // Another note can be open by the time a large file is kept. Then it is only in the note where it was chosen.
    for (const node of await keepFiles(ctx, [...input.files], noteId)) if (tl.noteId === noteId) await add(node);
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
  const drop = barButton(doc, {
    key: 'tl-recording-drop',
    label: say('cancel'),
    iconName: 'bin',
    run: recording.cancel,
  });
  bar.append(mk(doc, 'span', 'tk-tl-recording-dot'), keep, drop);
  hostEl.append(bar);
  return { remove: () => bar.remove(), said: keep.querySelector?.('.tk-nb-text') };
}

/** Records from the microphone until the user stops it. `tl.recording` is there for as long as it runs. */
export async function recordVoice(ctx, tl, add) {
  const win = ctx.doc.defaultView ?? globalThis;
  const { MediaRecorder, navigator } = win;
  if (!MediaRecorder || !navigator?.mediaDevices?.getUserMedia) return void ctx.setStatus(say('unable'));
  if (tl.recording || tl.isAsking) return;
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
  tl.halt();
  const noteId = tl.noteId;
  const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(stream, { audioBitsPerSecond: BITS, ...(mimeType ? { mimeType } : {}) });
  const parts = [];
  const from = Date.now();
  let isKept = false;
  const redraw = () => ctx.screen.panels.current() === 'sounds' && ctx.screen.fill.sounds();
  const timer = setInterval(() => {
    const isMuch = Date.now() - from > MOST_MS || size > MOST_BYTES;
    // The microphone is never on where nothing on the screen says so.
    if (isMuch || !ctx.hostEl.getClientRects?.().length) return tl.recording.keep();
    const b = ctx.screen.body.sounds.querySelector?.('[data-k="tl-sound-record"] .tk-nm-label');
    for (const el of [b, bar.said]) if (el) el.textContent = lasts(tl.recording);
  }, 1000);
  let size = 0;
  recorder.ondataavailable = ({ data }) => {
    if (data.size > 0) parts.push(data);
    size += data.size;
  };
  recorder.onstop = async () => {
    clearInterval(timer);
    bar.remove();
    for (const track of stream.getTracks()) track.stop();
    tl.recording = null;
    redraw();
    if (!isKept || parts.length === 0) return void ctx.setStatus(say('stopped'));
    const type = (recorder.mimeType || 'audio/webm').split(';')[0];
    const file = new win.File(parts, `${say('name', { when: region().moment(new Date()) })}.${type.split('/')[1]}`, {
      type,
    });
    // The user can have gone to another note since. It belongs in the one where it was started.
    for (const node of await keepFiles(ctx, [file], noteId)) if (tl.noteId === noteId) await add(node);
  };
  const end = (keep) => {
    isKept = keep;
    if (recorder.state !== 'inactive') recorder.stop();
  };
  tl.recording = { lasts: () => Date.now() - from, keep: () => end(true), cancel: () => end(false) };
  recorder.start(1000);
  const bar = showBar(ctx, tl);
  redraw();
}
