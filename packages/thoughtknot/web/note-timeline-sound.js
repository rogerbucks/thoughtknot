// Plays the sounds of a timeline (#3345). The playhead leads and each sound follows it, so what is heard matches what is
// seen, also after a jump or at another speed. When the timeline runs on clicks, a sound starts at its time and then runs
// on by itself, because the playhead stands still while it waits for the user.

/** How far a sound can be from the playhead before it is put right, in milliseconds. Less than this can't be heard. */
const DRIFT = 90;
/** How loud music stays while someone speaks. */
const UNDER_SPEECH = 0.35;
/** The most that loudness changes in one tenth of a second, so that it glides. */
const GLIDE = 0.12;
const TICK_MS = 100;
const NEAR = 20;

/** How long a sound is heard for. */
export const heardFor = ({ from, to }) => Math.max(0, to - from);

const isHeardAt = (sound, ms) => ms >= sound.at && ms < sound.at + heardFor(sound);

/**
 * `elementOf` gives the element that plays an item, or null when it can't be played here. `onWords` gets the words that
 * are being spoken, `onRefused` is called when the browser wants a press first, and `isOnClicks` says whether the
 * playhead waits for the user between its moments.
 */
export function createSounds({
  elementOf,
  onWords = () => {},
  onRefused = () => {},
  isOnClicks = () => false,
  every = (fn, ms) => setInterval(fn, ms),
  stop = (id) => clearInterval(id),
}) {
  let sounds = [];
  let wasOnClicks = false;
  let speed = 1;
  let timer = null;
  let words = null;
  let wasPlaying = false;
  /** Where the playhead was when it began, for the sounds that start from there on. */
  let since = null;
  /** Where the playhead was last seen. On clicks, going back from there begins everything afresh. */
  let last = 0;
  /** What the user paused, and where. It goes on from there, unless the playhead was moved. */
  let held = null;
  /** On clicks: the sounds that have started, so that going on after a stop doesn't start them again. */
  const begun = new Set();
  /** The sounds that should be heard now, with their elements. */
  const on = new Map();

  const loudness = (sound) => {
    const isUnder = sound.kind === 'music' && [...on.keys()].some((id) => byId(id)?.kind === 'speech');
    return Math.min(1, Math.max(0, sound.volume)) * (isUnder ? UNDER_SPEECH : 1);
  };
  const byId = (id) => sounds.find((one) => one.id === id);

  const say = () => {
    const next = [...on.keys()].map((id) => byId(id)?.words).find(Boolean) ?? null;
    if (next !== words) onWords((words = next));
  };

  function silence(id) {
    const el = on.get(id);
    on.delete(id);
    // The next time round of a note that repeats can already be playing on the same element.
    if (![...on.values()].includes(el)) el?.pause();
  }

  function start(sound, at) {
    const el = elementOf(sound);
    if (!el) return;
    on.set(sound.id, el);
    el.muted = false;
    el.playbackRate = speed;
    el.volume = loudness(sound);
    el.currentTime = at / 1000;
    // Stopped again before it began is no fault.
    el.play()?.catch?.((err) => {
      if (err?.name !== 'NotAllowedError' || on.get(sound.id) !== el) return;
      silence(sound.id);
      onRefused();
    });
    timer ??= every(settle, TICK_MS);
  }

  /** Lets loudness glide, and ends what is over. */
  function settle() {
    for (const [id, el] of on) {
      const sound = byId(id);
      if (!sound || el.ended || el.currentTime * 1000 >= sound.to) {
        silence(id);
        continue;
      }
      const far = loudness(sound) - el.volume;
      el.volume = Math.min(1, Math.max(0, el.volume + Math.sign(far) * Math.min(GLIDE, Math.abs(far))));
    }
    say();
    if (on.size > 0 || timer === null) return;
    stop(timer);
    timer = null;
  }

  function goOn(ms) {
    const { at, ids } = held;
    held = null;
    if (Math.abs(ms - at) > NEAR * 2) {
      begun.clear();
      since = null;
      return;
    }
    for (const [id, from] of ids) if (byId(id) && !byId(id).isOff) start(byId(id), from);
  }

  function followClicks({ playing, ms }) {
    if (playing && held) goOn(ms);
    if (playing && since === null) since = ms;
    if (since !== null && (playing || wasPlaying)) begin(since, ms);
  }

  /** Starts what begins in this time and has not begun yet. */
  function begin(from, to) {
    for (const sound of sounds) {
      if (sound.isOff || begun.has(sound.id) || sound.at > to + NEAR || sound.at < from - NEAR) continue;
      begun.add(sound.id);
      start(sound, sound.from);
    }
  }

  function followTime({ playing, ms }) {
    for (const sound of sounds) {
      const el = on.get(sound.id);
      if (!playing || sound.isOff || !isHeardAt(sound, ms)) {
        if (el) silence(sound.id);
        continue;
      }
      const at = sound.from + ms - sound.at;
      // A shorter file than was thought has nothing more to play.
      if (!el) start(sound, at);
      else if (!el.ended && Math.abs(el.currentTime * 1000 - at) > DRIFT * Math.max(1, speed))
        el.currentTime = at / 1000;
    }
  }

  return {
    /** The sounds as they are now. One that was taken off is silent at once. */
    set(list) {
      sounds = list;
      for (const id of [...on.keys()]) if (!byId(id) || byId(id).isOff) silence(id);
      say();
    },
    /** Called each time the playhead moves, starts or stops. */
    follow({ playing, ms, speed: rate = 1 }) {
      if (rate !== speed) for (const el of on.values()) el.playbackRate = rate;
      speed = rate;
      if (wasOnClicks !== isOnClicks()) this.hush();
      wasOnClicks = isOnClicks();
      if (wasOnClicks && ms < last - NEAR) this.hush();
      last = ms;
      (wasOnClicks ? followClicks : followTime)({ playing, ms });
      wasPlaying = playing;
      say();
    },
    /** The playhead went from one time to another without playing, as when the user wants less movement. */
    reach(from, to) {
      if (held) goOn(from);
      since ??= from;
      begin(from, to);
      last = to;
      say();
    },
    /** The user paused, or moved the playhead. */
    hold(ms) {
      const ids = [...on].map(([id, el]) => [id, el.currentTime * 1000]);
      if (ids.length > 0 || !held) held = { at: ms, ids };
      for (const [id] of ids) silence(id);
      wasPlaying = false;
      settle();
    },
    /** Goes on with what was paused, where the playhead waits for the user. */
    resume(ms) {
      if (held) goOn(ms);
      say();
    },
    /** Silence, and the next start begins afresh from where the playhead is then. */
    hush() {
      for (const id of [...on.keys()]) silence(id);
      begun.clear();
      since = null;
      held = null;
      wasPlaying = false;
      settle();
    },
    /** Called in the press on Play. Some browsers only let a sound play later when it was started in a press once. */
    prime() {
      for (const sound of sounds) {
        const el = sound.isOff || on.has(sound.id) ? null : elementOf(sound);
        if (!el || el.isPrimed) continue;
        el.isPrimed = true;
        el.muted = true;
        const done = () => {
          if (![...on.values()].includes(el)) el.pause();
          el.muted = false;
        };
        el.play()?.then?.(done, done);
      }
    },
    playing: () => [...on.keys()],
  };
}
