// Moving around a canvas or a note with a mouse (#3936): drag with the right or the middle button, or hold Space and
// drag. Two fingers scroll it without any of this. Nothing here selects words.

const { hypot } = Math;
const SLIP = 4;
/** What keeps the right button, the middle button and Space for itself, so that its menu opens too. */
const OWN =
  'input, textarea, select, button, a, img, video, audio, summary, [contenteditable]:not([contenteditable="false"])';

const isOwn = (target) => Boolean(target?.closest?.(OWN));

/** Whether the right button is on words that are selected, which have Copy in their menu. */
function isOnSelection(doc, { clientX, clientY }) {
  const chosen = doc.getSelection?.();
  if (!chosen || chosen.isCollapsed) return false;
  return Array.from({ length: chosen.rangeCount }, (_, i) => chosen.getRangeAt(i)).some((range) =>
    [...range.getClientRects()].some(
      (box) => clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom,
    ),
  );
}

export function bindViewPan(view, { doc = view?.ownerDocument, mark = view } = {}) {
  if (!view?.addEventListener || !doc?.addEventListener) return () => {};
  let from = null;
  let isSpace = false;
  let isMoved = false;
  let isClickDue = false;
  const bound = [];
  const on = (at, name, fn, capture) => {
    at.addEventListener?.(name, fn, capture);
    bound.push(() => at.removeEventListener?.(name, fn, capture));
  };
  const end = () => {
    from = null;
    mark.classList?.remove('is-panning');
  };
  const drop = () => {
    isSpace = false;
    mark.classList?.remove('is-pan-ready');
  };

  on(
    view,
    'pointerdown',
    (ev) => {
      isMoved = false;
      isClickDue = false;
      const isOther = ev.button === 1 || ev.button === 2;
      if (ev.pointerType !== 'mouse' || !(isOther || (ev.button === 0 && isSpace)) || isOwn(ev.target)) return;
      if (ev.button === 2 && isOnSelection(doc, ev)) return;
      const box = view.getBoundingClientRect();
      // The scrollbars are a part of it too.
      if (ev.clientX > box.left + view.clientWidth || ev.clientY > box.top + view.clientHeight) return;
      // Nothing under the pointer is drawn on, dragged or selected.
      ev.preventDefault();
      ev.stopPropagation();
      from = {
        id: ev.pointerId,
        button: ev.button,
        x: ev.clientX,
        y: ev.clientY,
        left: view.scrollLeft,
        top: view.scrollTop,
      };
    },
    true,
  );
  on(doc, 'pointermove', (ev) => {
    if (!from || from.id !== ev.pointerId) return;
    const [dx, dy] = [ev.clientX - from.x, ev.clientY - from.y];
    if (!isMoved && hypot(dx, dy) < SLIP) return;
    isMoved = true;
    // Only the left button ends in a click, which is then not a press on anything.
    isClickDue = from.button === 0;
    mark.classList?.add('is-panning');
    Object.assign(view, { scrollLeft: from.left - dx, scrollTop: from.top - dy });
  });
  on(doc, 'pointerup', (ev) => {
    if (from?.id !== ev.pointerId) return;
    end();
    // The click comes at once, if it comes here at all.
    setTimeout(() => (isClickDue = false));
  });
  on(doc, 'pointercancel', end);
  // A Mac opens the menu as the button goes down, which would end the drag before it starts. A menu from the keyboard
  // or from a long press is not from button 2.
  on(
    view,
    'contextmenu',
    (ev) => ev.button === 2 && !isOwn(ev.target) && !isOnSelection(doc, ev) && ev.preventDefault(),
    true,
  );
  // Letting go after Space and drag is not a press on what is under it.
  on(
    view,
    'click',
    (ev) => {
      if (!isClickDue) return;
      isClickDue = false;
      ev.preventDefault();
      ev.stopPropagation();
    },
    true,
  );
  on(doc, 'keydown', (ev) => {
    if (ev.key !== ' ' || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || isOwn(ev.target)) return;
    if (!view.getClientRects?.().length) return;
    isSpace = true;
    mark.classList?.add('is-pan-ready');
    // Space would scroll the page down, also with an item in the view in focus.
    const isHere = ev.target === doc.body || ev.target === view || view.contains?.(ev.target);
    if (!isHere || ev.defaultPrevented) return;
    ev.preventDefault();
    // That is all that was done with it. Whoever else uses Space, such as the timeline, still does.
    ev.onlyStopsScroll = true;
  });
  on(doc, 'keyup', (ev) => ev.key === ' ' && drop());
  on(doc.defaultView ?? doc, 'blur', drop);
  return () => {
    end();
    drop();
    for (const off of bound.splice(0)) off();
  };
}
