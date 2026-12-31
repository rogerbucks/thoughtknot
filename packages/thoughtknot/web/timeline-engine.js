// Zero-dependency Container Timeline playback & Keynote-style "Record by Step" engine (#3115 Slice 5, #3122).
// Computes non-destructive visual state overrides without mutating underlying nodes, strokes, or spans.

import { wordsFor } from './words.js';

const say = wordsFor('timelineEngine', {
  step: 'Step {number}',
});

export const ALLOWED_CUE_PROPS = Object.freeze([
  'visible',
  'opacity',
  'color',
  'fill',
  'highlight',
  'scale',
  'stroke_progress',
  'camera_viewport',
  'dx',
  'dy',
  'spot',
]);

/** What a number is while nothing has changed it. The other numbers start at 1. */
const START = Object.freeze({ highlight: 0, stroke_progress: 0, dx: 0, dy: 0, spot: 0 });
const PARTS_OF_ONE = new Set(['opacity', 'stroke_progress', 'highlight', 'spot']);

export const PLAYBACK_SPEEDS = Object.freeze([0.5, 1, 1.5, 2]);

export function parseCueProps(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Builds a stable target key for a cue targeting a node, ink stroke, or span. */
export function cueTargetKey({ target_node_id, target_stroke_id = null, target_span_id = null }) {
  if (target_stroke_id) return `stroke:${target_node_id}:${target_stroke_id}`;
  if (target_span_id) return `span:${target_node_id}:${target_span_id}`;
  return `node:${target_node_id}`;
}

/** Evaluates standard animation easing curves for t in [0, 1]. */
export function evalEasing(name, rawT) {
  const t = Math.max(0, Math.min(1, Number(rawT) || 0));
  if (name === 'step') return t >= 1 ? 1 : 0;
  if (name === 'linear') return t;
  if (name === 'ease-in') return t * t;
  if (name === 'ease-out') return 1 - (1 - t) * (1 - t);
  // Goes a little too far and comes back.
  if (name === 'bounce') return 1 + 2.9 * (t - 1) ** 3 + 1.9 * (t - 1) ** 2;
  // Default: ease-in-out
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function lerpNumber(a, b, p) {
  return a + (b - a) * p;
}

function interpolateProp(prop, prevVal, nextVal, progress) {
  if (progress === 1) return nextVal;
  if (progress === 0) return prevVal !== undefined ? prevVal : nextVal;
  if (typeof nextVal === 'number') {
    const start = typeof prevVal === 'number' ? prevVal : Number(prevVal ?? START[prop] ?? 1);
    const value = lerpNumber(start, nextVal, progress);
    return Number((PARTS_OF_ONE.has(prop) ? Math.min(1, Math.max(0, value)) : value).toFixed(4));
  }
  if (prop === 'camera_viewport' && nextVal && typeof nextVal === 'object') {
    const base = prevVal && typeof prevVal === 'object' ? prevVal : { x: 0, y: 0, zoom: 1 };
    return {
      x: Math.round(lerpNumber(Number(base.x) || 0, Number(nextVal.x) || 0, progress)),
      y: Math.round(lerpNumber(Number(base.y) || 0, Number(nextVal.y) || 0, progress)),
      zoom: Number(lerpNumber(Number(base.zoom) || 1, Number(nextVal.zoom) || 1, progress).toFixed(4)),
    };
  }
  return progress >= 0.5 ? nextVal : prevVal !== undefined ? prevVal : nextVal;
}

/** Collects sorted distinct step indices from cues for Step Tabs rendering. */
export function listTimelineSteps(cues = []) {
  const byStep = new Map();
  for (const cue of cues) {
    if (cue.step_idx === null || cue.step_idx === undefined) continue;
    const idx = Number(cue.step_idx);
    if (!byStep.has(idx) || Number(cue.at_ms) < byStep.get(idx).at_ms) {
      byStep.set(idx, { step_idx: idx, at_ms: Number(cue.at_ms) || 0, label: say('step', { number: idx + 1 }) });
    }
  }
  return [...byStep.values()].sort((a, b) => a.step_idx - b.step_idx);
}

/** Whether a cue sets something at once, with no time to change in. */
const isSet = (cue) => !(Number(cue.duration_ms) > 0);

const blankFor = (cue) => ({
  target_node_id: cue.target_node_id,
  target_stroke_id: cue.target_stroke_id ?? null,
  target_span_id: cue.target_span_id ?? null,
});

/**
 * An effect that begins with a look of its own, such as an item that is hidden and then appears, has that look from the
 * very start. Only what an effect says first for an item counts, so one that is dimmed and later appears is not hidden.
 */
function startWithFirst(overrides, ordered, timeMs) {
  const seen = new Set();
  for (const cue of ordered) {
    const props = parseCueProps(cue.props_json);
    const key = cueTargetKey(cue);
    for (const prop of ALLOWED_CUE_PROPS) {
      if (!(prop in props) || seen.has(`${key}|${prop}`)) continue;
      seen.add(`${key}|${prop}`);
      if (!props.fx || Number(cue.duration_ms) > 0 || timeMs >= (Number(cue.at_ms) || 0)) continue;
      overrides.set(key, { ...(overrides.get(key) || blankFor(cue)), [prop]: props[prop] });
    }
  }
}

/**
 * Evaluates non-destructive visual state overrides at `timeMs` (or up to `stepIdx` in step mode).
 * Returns `{ overrides: Map<targetKey, props>, cameraViewport, activeCueIds }`.
 */
export function evaluateTimelineAt(cues = [], timeMs = 0, { stepIdx = null, isCalm = false } = {}) {
  const ordered = [...cues].sort(
    (a, b) =>
      (Number(a.at_ms) || 0) - (Number(b.at_ms) || 0) ||
      (a.step_idx ?? -1) - (b.step_idx ?? -1) ||
      // How an item starts out comes before what it changes to, whatever their ids are.
      Number(isSet(b)) - Number(isSet(a)) ||
      String(a.id || '').localeCompare(String(b.id || '')),
  );
  const overrides = new Map();
  const activeCueIds = [];
  let cameraViewport = null;
  if (stepIdx === null || stepIdx === undefined) startWithFirst(overrides, ordered, timeMs);

  for (const cue of ordered) {
    const start = Number(cue.at_ms) || 0;
    const dur = Math.max(0, Number(cue.duration_ms) || 0);
    let progress;

    if (stepIdx !== null && stepIdx !== undefined) {
      if (cue.step_idx === null || cue.step_idx === undefined) continue;
      if (Number(cue.step_idx) > Number(stepIdx)) continue;
      progress = 1;
    } else {
      if (timeMs < start) continue;
      const part = dur === 0 ? 1 : Math.min(1, (timeMs - start) / dur);
      // With less motion on, a change is there at once.
      if (isCalm) progress = 1;
      else progress = part === 1 ? 1 : evalEasing(cue.easing || 'ease-in-out', part);
    }

    const key = cueTargetKey(cue);
    const prev = overrides.get(key) || blankFor(cue);
    const next = { ...prev };
    const props = parseCueProps(cue.props_json);
    for (const prop of ALLOWED_CUE_PROPS) {
      if (!(prop in props)) continue;
      next[prop] = interpolateProp(prop, prev[prop], props[prop], progress);
      if (prop === 'camera_viewport') cameraViewport = next[prop];
    }
    overrides.set(key, next);
    if (stepIdx === null && timeMs < start + dur) activeCueIds.push(cue.id);
  }

  return { overrides, cameraViewport, activeCueIds };
}

/**
 * Keynote-style "Record by Step" auto-diffing: compares two target state maps and emits minimal cue payloads
 * containing only visual properties that changed between `prevState` and `nextState`.
 */
export function computeStepDiffCues({
  trackId,
  stepIdx,
  atMs = 0,
  durationMs = 300,
  easing = 'ease-in-out',
  prevState = new Map(),
  nextState = new Map(),
}) {
  const prevMap = prevState instanceof Map ? prevState : new Map(Object.entries(prevState || {}));
  const nextMap = nextState instanceof Map ? nextState : new Map(Object.entries(nextState || {}));
  const allKeys = [...new Set([...prevMap.keys(), ...nextMap.keys()])].sort();
  const cues = [];

  for (const key of allKeys) {
    const before = prevMap.get(key) || {};
    const after = nextMap.get(key) || {};
    const diff = {};
    for (const prop of ALLOWED_CUE_PROPS) {
      if (!(prop in after)) continue;
      if (JSON.stringify(before[prop]) !== JSON.stringify(after[prop])) {
        diff[prop] = after[prop];
      }
    }
    if (Object.keys(diff).length === 0) continue;
    const targetNodeId = after.target_node_id || before.target_node_id || key.split(':')[1] || key;
    cues.push({
      track_id: trackId,
      step_idx: Number(stepIdx),
      at_ms: Math.max(0, Math.round(Number(atMs) || 0)),
      duration_ms: Math.max(0, Math.round(Number(durationMs) || 300)),
      easing,
      target_node_id: targetNodeId,
      target_stroke_id: after.target_stroke_id ?? before.target_stroke_id ?? null,
      target_span_id: after.target_span_id ?? before.target_span_id ?? null,
      props_json: diff,
    });
  }
  return cues;
}

/** Finds the currently active derived_from transcript segment for live highlighting at `currentTimeMs`. */
export function findActiveTranscriptSegment(segments = [], currentTimeMs = 0) {
  const t = Number(currentTimeMs) || 0;
  let activeIdx = -1;
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const start = Number(seg.timestamp_ms ?? 0);
    const end = seg.end_ms !== null && seg.end_ms !== undefined ? Number(seg.end_ms) : Infinity;
    if (t >= start && t < end) {
      activeIdx = i;
    } else if (t >= start && end === Infinity) {
      activeIdx = i;
    }
  }
  return { index: activeIdx, segment: activeIdx >= 0 ? segments[activeIdx] : null };
}

/** Applies evaluated timeline overrides onto rendered DOM elements without mutating model records. */
export function applyTimelineOverridesToDom(rootEl, evaluation) {
  if (!rootEl || !evaluation?.overrides) return;
  for (const [, ov] of evaluation.overrides.entries()) {
    const sel = ov.target_stroke_id
      ? `[data-stroke-id="${ov.target_stroke_id}"]`
      : ov.target_span_id
        ? `[data-span-id="${ov.target_span_id}"]`
        : `[data-node-id="${ov.target_node_id}"]`;
    const el = rootEl.querySelector?.(sel);
    if (!el) continue;
    if ('visible' in ov) el.style.visibility = ov.visible ? 'visible' : 'hidden';
    if ('opacity' in ov) el.style.opacity = String(ov.opacity);
    if ('color' in ov) el.style.color = String(ov.color);
    if ('fill' in ov) el.style.backgroundColor = String(ov.fill);
    if ('highlight' in ov) el.classList?.toggle('tk-tl-highlight', Boolean(ov.highlight));
    if ('scale' in ov) el.style.transform = `scale(${ov.scale})`;
    if ('stroke_progress' in ov) el.setAttribute?.('data-stroke-progress', String(ov.stroke_progress));
  }
}

/** Zero-dependency playback controller with optional synced HTMLAudioElement and RAF loop. */
export class TimelinePlayer {
  constructor({
    track = null,
    cues = [],
    audioEl = null,
    now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    schedule = (cb) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : setTimeout(cb, 16)),
    cancelSchedule = (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id)),
  } = {}) {
    this.track = track;
    this.cues = cues;
    this.audioEl = audioEl;
    this.now = now;
    this.schedule = schedule;
    this.cancelSchedule = cancelSchedule;
    this.playing = false;
    this.currentTimeMs = 0;
    this.speed = 1;
    this.activeStepIdx = null;
    /** How long it lasts, when that is not until its last effect. */
    this.lengthMs = null;
    /** Times to stop at and wait, such as each moment when it runs on clicks. */
    this.stops = [];
    /** A time to stop at once, for showing one effect. */
    this.until = null;
    this.isCalm = false;
    this._listeners = new Set();
    this._raf = null;
    this._lastTs = null;
  }

  get durationMs() {
    if (this.lengthMs !== null) return this.lengthMs;
    const cueEnd = this.cues.reduce((m, c) => Math.max(m, (Number(c.at_ms) || 0) + (Number(c.duration_ms) || 0)), 0);
    return Math.max(Number(this.track?.duration_ms) || 0, cueEnd);
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    const state = this.snapshot();
    for (const fn of this._listeners) fn(state);
  }

  snapshot() {
    const evaluation = evaluateTimelineAt(this.cues, this.currentTimeMs, {
      stepIdx: this.activeStepIdx,
      isCalm: this.isCalm,
    });
    return {
      playing: this.playing,
      currentTimeMs: this.currentTimeMs,
      durationMs: this.durationMs,
      speed: this.speed,
      activeStepIdx: this.activeStepIdx,
      evaluation,
    };
  }

  seek(ms) {
    this.activeStepIdx = null;
    this.currentTimeMs = Math.max(0, Math.min(this.durationMs || Infinity, Number(ms) || 0));
    if (this.audioEl && Number.isFinite(this.currentTimeMs)) {
      this.audioEl.currentTime = this.currentTimeMs / 1000;
    }
    this._emit();
  }

  goToStep(stepIdx) {
    this.pause();
    const steps = listTimelineSteps(this.cues);
    const hit = steps.find((s) => s.step_idx === Number(stepIdx));
    this.activeStepIdx = Number(stepIdx);
    if (hit) this.currentTimeMs = hit.at_ms;
    this._emit();
  }

  setSpeed(rate) {
    const next = PLAYBACK_SPEEDS.includes(Number(rate)) ? Number(rate) : 1;
    this.speed = next;
    if (this.audioEl) this.audioEl.playbackRate = next;
    this._emit();
  }

  tick(dtMs) {
    if (!this.playing) return;
    this.activeStepIdx = null;
    const from = this.currentTimeMs;
    const hasSound = this.audioEl && !this.audioEl.paused && Number.isFinite(this.audioEl.currentTime);
    const to = hasSound
      ? Math.round(this.audioEl.currentTime * 1000)
      : Math.min(this.durationMs, from + dtMs * this.speed);
    const ends = [...this.stops, this.until ?? Infinity].filter((at) => at > from && at <= to);
    this.currentTimeMs = Math.min(to, ...ends);
    if (ends.length > 0 || (this.durationMs > 0 && this.currentTimeMs >= this.durationMs)) {
      this.playing = false;
      this.until = null;
      this.audioEl?.pause?.();
      // The sound can be a little past the stop by now, and it goes on from where this stopped.
      if (hasSound && ends.length > 0) this.audioEl.currentTime = this.currentTimeMs / 1000;
    }
    this._emit();
  }

  play() {
    if (this.playing) return;
    if (this.durationMs > 0 && this.currentTimeMs >= this.durationMs) this.currentTimeMs = 0;
    this.playing = true;
    this.activeStepIdx = null;
    this._lastTs = this.now();
    if (this.audioEl) {
      this.audioEl.playbackRate = this.speed;
      this.audioEl.currentTime = this.currentTimeMs / 1000;
      this.audioEl.play?.().catch?.(() => {});
    }
    const loop = () => {
      if (!this.playing) return;
      const ts = this.now();
      const dt = Math.max(0, ts - (this._lastTs ?? ts));
      this._lastTs = ts;
      this.tick(dt);
      if (this.playing) this._raf = this.schedule(loop);
    };
    this._raf = this.schedule(loop);
    this._emit();
  }

  pause() {
    this.playing = false;
    this.until = null;
    if (this._raf !== null) {
      this.cancelSchedule(this._raf);
      this._raf = null;
    }
    this.audioEl?.pause?.();
    this._emit();
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  destroy() {
    this.pause();
    this._listeners.clear();
  }
}
