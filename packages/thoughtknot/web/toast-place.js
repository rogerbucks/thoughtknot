// Where a message with Undo stands in the notes (#3990): in the middle of the foot, and above whatever has buttons there. It
// covers no button and moves nothing.

const BARS =
  '.tk-note-item, .tk-mark-bar, .tk-note-phone, .tk-views, .tk-note-floats > *, .tk-note-zoom, .tk-find, .tk-minimap-host, .tk-ink-foot, .tk-pen-bar, .tk-timeline-host, .tk-nm';
const EDGE = 16;
const GAP = 10;
let now = null;

const meets = (a, b) =>
  a.left < b.right + GAP && a.right > b.left - GAP && a.top < b.bottom + GAP && a.bottom > b.top - GAP;

/** Puts the message that shows now in its place again, for when a bar was moved. Without one it costs nothing. */
export function placeToast() {
  if (!now) return;
  const { doc, hostEl, toast } = now;
  if (!toast.isConnected) return void (now = null);
  const host = hostEl.getBoundingClientRect?.();
  const own = toast.getBoundingClientRect?.();
  if (!host?.height || !own?.height) return;
  const bars = [...(hostEl.querySelectorAll?.(BARS) ?? []), ...(doc.querySelectorAll?.('.status-strip') ?? [])]
    .flatMap((el) => el.getBoundingClientRect?.() ?? [])
    .filter((r) => r.width > 0 && r.height > 0)
    .sort((a, b) => b.top - a.top);
  let bottom = EDGE;
  for (const r of bars) {
    const at = {
      left: own.left,
      right: own.right,
      top: host.bottom - bottom - own.height,
      bottom: host.bottom - bottom,
    };
    if (meets(at, r)) bottom = host.bottom - r.top + GAP;
  }
  // Where the bars leave no room at all, it is better over one of them than over the words.
  (toast.style ?? {}).bottom = `${bottom + own.height < host.height * 0.7 ? bottom : EDGE}px`;
}

/** Follows this message until it goes. */
export function keepToastClear(doc, hostEl, toast) {
  if (!hostEl.classList?.contains?.('tk-note-screen')) return;
  now = { doc, hostEl, toast };
  placeToast();
  // What the change drew again, such as the bar of an item, is in its place a little later.
  setTimeout(placeToast, 60);
  setTimeout(placeToast, 400);
}
