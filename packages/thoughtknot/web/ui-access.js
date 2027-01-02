// Text size, corners, lettering, icons and Accessibility view, for the whole app (#3475, #3595). The rules are in docs/design/ui-standard.md.
// Kept with the other display settings, on this device only. Accessibility view is off until the user turns it on.
(function () {
  const say = window.__TK_WORDS__.wordsFor('uiAccess', {
    corners: 'Corners',
    cornersHint: 'How round buttons, cards and windows are.',
    square: 'Square',
    slight: 'Slightly rounded',
    round: 'Round',
    letters: 'Lettering',
    lettersHint: 'Arbux comes with the app. Device is the lettering that your phone or computer uses.',
    arbux: 'Arbux',
    system: 'Device',
    words: 'How bold words are',
    wordsHint: 'For easier reading. The size is under Text size.',
    heads: 'How bold headings are',
    headsHint: 'Names of notes and groups, and headings in your words.',
    light: 'Light',
    usual: 'Usual',
    firm: 'Firmer',
    bold: 'Bold',
    signs: 'Icons',
    signsHint:
      'Emoji help you tell the menus apart. Plain icons are lines in the colour of the words. Emoji in your notes stay as you wrote them.',
    plain: 'Plain',
    menus: 'Emoji in menus',
    colour: 'Emoji everywhere',
    text: 'Text size',
    textHint: 'Changes words only. {size} is the usual size. UI Zoom, further down, changes everything.',
    textDevice: 'Changes words only. Your device asks for {size}, so words are never smaller than that.',
    access: 'Accessibility view',
    accessHint: 'Stronger colours, a thicker focus ring, bigger buttons, and words beside icons.',
    on: 'On',
    off: 'Off',
    offer: 'Your device asks for more contrast. Accessibility view has stronger colours and bigger buttons.',
    turnOn: 'Turn it on',
    notNow: 'Not now',
  });

  const PREFS_KEY = 'tk-studio:ui-prefs';
  const SIZES = Object.freeze([0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2]);
  const BASE_SIZE = 0.9; // The base look, until the user picks another size.
  // The names of these choices are words in the list above.
  // How round corners are: a share of the size in the style file, the share for a button, and the size for a pill.
  const CORNERS = Object.freeze({
    square: { corner: 0.2, button: 0.2, pill: '2px' },
    slight: { corner: 0.6, button: 1, pill: '6px' },
    round: { corner: 1, button: 1.3, pill: '999px' },
  });
  const BASE_CORNERS = 'slight';
  // Each has a mark on the page while it is not the base look. The styles for it are in web/mission-theme.css.
  const LETTERS = Object.freeze({ arbux: {}, system: {} });
  // How bold, by the choice. The usual one leaves it to the style files.
  const WORDS = Object.freeze({ light: 300, usual: null, firm: 500, bold: 600 });
  const HEADS = Object.freeze({ light: 500, usual: null, bold: 800 });
  const SIGNS = Object.freeze({ menus: {}, plain: {}, colour: {} });
  const NORMAL = 16; // What a browser calls a normal text size, in px.
  const NORMAL_IOS = 17; // What an iPhone or iPad calls one.
  const root = document.documentElement;
  let marker = null;
  let offer = null;

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  };

  /** How much bigger than normal the user has set text on the device or in the browser. Never less than 1. */
  function deviceScale() {
    const probe = mk('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;visibility:hidden;font-size:medium';
    const size = () => parseFloat(window.getComputedStyle?.(probe)?.fontSize);
    root.appendChild(probe);
    let scale = size() / NORMAL;
    // Only iPhone and iPad change this font with the text size in Settings. On a Mac it is always 13px.
    if (window.CSS?.supports?.('-webkit-touch-callout', 'none')) {
      probe.style.font = '-apple-system-body';
      scale = Math.max(scale, size() / NORMAL_IOS);
    }
    probe.remove();
    return Number.isFinite(scale) ? Math.max(1, scale) : 1;
  }

  const toggle = (name, on) => (on ? root.setAttribute(name, '') : root.removeAttribute(name));
  const baseSize = (prefs) => (prefs.access === true ? 1 : BASE_SIZE);
  const chosenSize = (prefs) => (SIZES.includes(prefs.textSize) ? prefs.textSize : baseSize(prefs));
  const oneOf = (all, id, base) => (Object.hasOwn(all, id) ? id : base);
  const chosenCorners = (prefs) => oneOf(CORNERS, prefs.corners, BASE_CORNERS);
  const chosenLetters = (prefs) => oneOf(LETTERS, prefs.letters, 'arbux');
  const chosenWords = (prefs) => oneOf(WORDS, prefs.words, 'usual');
  const chosenHeads = (prefs) => oneOf(HEADS, prefs.heads, 'usual');
  const chosenSigns = (prefs) => oneOf(SIGNS, prefs.signs, 'menus');

  /** Shows a picture and no words. A handle to drag, or a colour to pick, shows neither, and has no room for a name. */
  const showsOnlyPicture = (b) =>
    !/\p{L}{2}|\p{N}/u.test(b.textContent) && Boolean(b.textContent.trim() || b.querySelector('svg, img'));

  /** A button that shows only a picture gets its name beside it. The style sheet draws it, so no code sees new text. */
  function markIconButtons() {
    for (const b of document.querySelectorAll('button, [role="button"], a.mm-icon-btn')) {
      const name = b.getAttribute('aria-label') || b.getAttribute('title');
      const short = String(name || '').replace(/\s*\([^)]*\)\s*$/, '');
      if (short && short.length <= 32 && !b.closest('svg, [data-tk-no-words]') && showsOnlyPicture(b)) {
        if (b.getAttribute('data-tk-words') !== short) b.setAttribute('data-tk-words', short);
      } else if (b.hasAttribute('data-tk-words')) b.removeAttribute('data-tk-words');
    }
  }

  function watchButtons(on) {
    if (on && !marker) {
      let waiting = 0;
      marker = new MutationObserver(() => {
        if (waiting) return;
        waiting = requestAnimationFrame(() => {
          waiting = 0;
          if (marker) markIconButtons();
        });
      });
      marker.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributeFilter: ['aria-label', 'title'],
      });
      markIconButtons();
    } else if (!on && marker) {
      marker.disconnect();
      marker = null;
      for (const b of document.querySelectorAll('[data-tk-words]')) b.removeAttribute('data-tk-words');
    }
  }

  function apply(prefs) {
    const device = deviceScale();
    // Only a device that asks for bigger words has a say. A usual one leaves smaller words as they are.
    const scale = Math.min(2, device > 1 ? Math.max(chosenSize(prefs), device) : chosenSize(prefs));
    const { corner, button, pill } = CORNERS[chosenCorners(prefs)];
    root.style.setProperty('--tk-corner', String(corner));
    root.style.setProperty('--tk-button-corner', String(button));
    root.style.setProperty('--tk-pill', pill);
    const bold = (name, weight) => root.style.setProperty(name, weight === null ? '' : String(weight));
    bold('--tk-words-bold', WORDS[chosenWords(prefs)]);
    bold('--tk-heads-bold', HEADS[chosenHeads(prefs)]);
    // The fields of a note are out of sight until the user asks for them (#3991). web/note-fields-shown.js has the choice.
    toggle('data-tk-fields', prefs.fields === true);
    toggle('data-tk-device-letters', chosenLetters(prefs) === 'system');
    toggle('data-tk-plain-signs', chosenSigns(prefs) === 'plain');
    toggle('data-tk-colour-signs', chosenSigns(prefs) === 'colour');
    root.style.setProperty('--tk-text-scale', String(Math.round(scale * 100) / 100));
    toggle('data-tk-big-text', scale >= 1.3);
    const on = prefs.access === true;
    toggle('data-tk-access', on);
    watchButtons(on);
    if (offer && (prefs.access !== undefined || prefs.accessOffered)) closeOffer();
  }

  function readSaved() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) || '{}');
      return saved && typeof saved === 'object' ? saved : {};
    } catch {
      return {};
    }
  }

  /** The choices to show now. Where the browser keeps nothing, only the page still has them. */
  function current() {
    const live = window.__TK_UI_PREFS__;
    return live?.isKeptHere?.() === false ? live.getPrefs() : readSaved();
  }

  function closeOffer() {
    offer?.remove();
    offer = null;
  }

  /** Offers the view once when the device asks for more contrast. It never turns itself on. */
  function maybeOffer() {
    const prefs = window.__TK_UI_PREFS__?.getPrefs?.();
    if (!prefs || prefs.access !== undefined || prefs.accessOffered || offer) return;
    if (!window.matchMedia?.('(prefers-contrast: more)').matches) return;
    offer = mk('div', 'tk-access-offer');
    offer.setAttribute('role', 'region');
    offer.setAttribute('aria-label', say('access'));
    const answer = (label, key, cls) => {
      const b = mk('button', cls, label);
      b.type = 'button';
      b.onclick = () => {
        window.__TK_UI_PREFS__.setPref(key, true);
        closeOffer();
      };
      return b;
    };
    offer.append(
      mk('p', '', say('offer')),
      answer(say('turnOn'), 'access', 'mm-icon-btn active'),
      answer(say('notNow'), 'accessOffered', 'mm-icon-btn'),
    );
    document.body.prepend(offer);
  }

  function chip(label, pressed, onPick) {
    const b = mk('button', 'tk-settings-chip' + (pressed ? ' active' : ''), label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(pressed));
    b.onclick = onPick;
    return b;
  }

  /** The cards in Settings. `redraw` draws the tab again, and the button that was pressed keeps the focus. */
  function settingsCards(uiPrefs, redraw) {
    const prefs = uiPrefs.getPrefs();
    const pick = (key, value, label) => () => {
      uiPrefs.setPref(key, value);
      redraw();
      [...document.querySelectorAll('.tk-access-card button')].find((b) => b.textContent === label)?.focus();
    };
    const card = (title, choices, hint) => {
      const c = mk('div', 'tk-settings-card tk-access-card');
      const row = mk('div', 'tk-settings-chips');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', title);
      row.append(...choices);
      c.append(mk('h3', 'tk-settings-card-title', title), row, mk('span', 'tk-settings-hint', hint));
      return c;
    };
    const device = Math.round(deviceScale() * 100);
    const now = chosenSize(prefs);
    const percent = (n) => `${Math.round(n * 100)}%`;
    const choices = (all, key, now) => Object.keys(all).map((id) => chip(say(id), id === now, pick(key, id, say(id))));
    return {
      corners: card(say('corners'), choices(CORNERS, 'corners', chosenCorners(prefs)), say('cornersHint')),
      letters: card(say('letters'), choices(LETTERS, 'letters', chosenLetters(prefs)), say('lettersHint')),
      words: card(say('words'), choices(WORDS, 'words', chosenWords(prefs)), say('wordsHint')),
      heads: card(say('heads'), choices(HEADS, 'heads', chosenHeads(prefs)), say('headsHint')),
      signs: card(say('signs'), choices(SIGNS, 'signs', chosenSigns(prefs)), say('signsHint')),
      text: card(
        say('text'),
        SIZES.map((n) => chip(percent(n), n === now, pick('textSize', n, percent(n)))),
        device > 100
          ? say('textDevice', { size: `${Math.min(200, device)}%` })
          : say('textHint', { size: percent(baseSize(prefs)) }),
      ),
      access: card(
        say('access'),
        [
          chip(say('off'), prefs.access !== true, pick('access', false, say('off'))),
          chip(say('on'), prefs.access === true, pick('access', true, say('on'))),
        ],
        say('accessHint'),
      ),
    };
  }

  /**
   * Keeps the display settings in this browser. In a window that may keep nothing, web/kept-look.js keeps them in the
   * vault instead, with these `parts`, which are part of `window.__TK_UI_PREFS__`.
   */
  function keeper(prefs, applyAll) {
    let isHere = false;
    let isInVault = null;
    const save = () => {
      try {
        window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
        isHere = true;
      } catch {
        isHere = false;
      }
    };
    save();
    const parts = {
      isKeptHere: () => isHere,
      /** False when these choices go when the window closes. */
      isKept: () => isHere || isInVault === true,
      /** False while the vault may still have other choices for this window. */
      isSettled: () => isHere || isInVault !== null,
      keptInVault: (isKept) => {
        isInVault = isKept;
        for (const el of document.querySelectorAll('.tk-look-lost')) el.hidden = parts.isKept();
      },
      usePrefs: (kept) => {
        Object.assign(prefs, kept);
        applyAll();
      },
    };
    return { save, parts };
  }

  window.__TK_ACCESS__ = { apply, keeper, settingsCards, deviceScale };
  apply(readSaved());
  const ready = () => {
    apply(current());
    maybeOffer();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(ready));
  else setTimeout(ready);
  window.matchMedia?.('(prefers-contrast: more)').addEventListener?.('change', maybeOffer);
  // The text size on the device can change while the app is open.
  document.addEventListener('visibilitychange', () => document.hidden || apply(current()));
})();
