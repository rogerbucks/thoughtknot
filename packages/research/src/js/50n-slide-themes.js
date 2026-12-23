/* ---------- the look of the slides (spec/53) ----------
   A theme sets the colours and the letters of a deck. It is kept with the page, in its recipe for Slides, so everyone
   who opens the page sees it. A sub-page takes the theme of the page it is shown under, unless it has its own. The
   styles are in 97f, and use letters that computers and phones already have. */
var SLT = {
  open: '',
  themes: {
    plain: 'Plain',
    night: 'Night',
    poster: 'Poster',
    journal: 'Journal',
    forest: 'Forest',
    clear: 'Easy to read',
  },
};
function sltOwnTheme(pid) {
  var t = viewRecipe('page:' + pid, 'slides').theme;
  return Object.prototype.hasOwnProperty.call(SLT.themes, t) ? t : '';
}
function sltTheme(pid) {
  var t = lookTry(),
    tried = t && t.theme;
  if (tried && (pid === SLD.root || !sltOwnTheme(pid))) return tried;
  return sltOwnTheme(pid) || (SLD.root ? sltOwnTheme(SLD.root) : '') || 'plain';
}
/* The page a new theme is kept on: the one the deck is of. It is the slide's own page when that has its own theme, or
   when the deck stands in for many pages. */
function sltThemePage(root, sl) {
  return sl.pg.id === root.id || root.all || sltOwnTheme(sl.pg.id) ? sl.pg : root;
}
/* a setting of the whole deck, as one change with Undo */
function sldDeckOps(pg, data) {
  var old = rcpOf(pg.id, 'slides'),
    set = Object.assign({}, viewRecipe('page:' + pg.id, 'slides'), data),
    rec = { topic: pg.topic, page: pg.id, view: 'slides', settings: set, by: 'you' };
  return [old ? opUpd('recipes', old, { settings: set }) : opNew('recipes', pg.topic, rcpId(pg.id, 'slides'), rec)];
}
function sldSetDeck(pg, data, msg) {
  return elRun(
    function () {
      return sldDeckOps(pg, data);
    },
    'New look for the slides',
    msg,
  )
    .then(render)
    .catch(handleErr);
}

/* ---------- the trays under the slide ---------- */
function sltButtons(deck, sl) {
  if (!sptCan(deck) || !sl.pieces.length) return [];
  return [
    ['layout', 'Layout'],
    ['theme', 'Theme'],
    ['motion', 'Motion'],
  ].map(function (x) {
    return slideBtn(
      x[1],
      'tray:' + x[0],
      function () {
        SLT.open = SLT.open === x[0] ? '' : x[0];
        render();
      },
      { 'aria-expanded': SLT.open === x[0] ? 'true' : 'false' },
    );
  });
}
/* one choice, drawn as the slide would look */
function sltThumb(deck, sl, name, key, on, fn) {
  var face = slideFace(sl, deck.set, { 'aria-hidden': 'true', inert: true });
  return h(
    'div',
    { class: 'sld-thumb' + (on ? ' on' : '') },
    slideFrame(face, deck.set, 'small'),
    h('button', {
      type: 'button',
      class: 'sld-open',
      'data-mv': 'sl:' + key,
      'aria-pressed': on ? 'true' : 'false',
      onclick: function () {
        if (!on) fn();
      },
      text: name,
    }),
  );
}
function sltTray(root, deck, sl) {
  if (!SLT.open || !sptCan(deck) || !sl.pieces.length) return null;
  if (SLT.open === 'motion') return motTray(root, deck, sl);
  var layout = SLT.open === 'layout',
    tray = h('div', {
      class: 'sld-tray',
      role: 'group',
      'aria-label': layout ? 'Layout of this slide' : 'Theme of the slides',
    });
  if (layout) {
    var now_ = sl.look ? sl.look.k : '';
    if (sl.missed)
      tray.append(
        h('p', {
          class: 'small mute',
          text: '\u201c' + SLL.names[sl.missed] + '\u201d no longer fits what is on this slide, so the usual layout shows.',
        }),
      );
    sllChoices(deck, sl).forEach(function (look) {
      var k = look ? look.k : '';
      tray.append(
        sltThumb(
          deck,
          Object.assign({}, sl, { look: look, fresh: true }),
          k ? SLL.names[k] : 'Usual',
          'lay:' + (k || 'usual'),
          k === now_,
          function () {
            sllSave(deck, sl, k);
          },
        ),
      );
    });
    return tray;
  }
  Object.keys(SLT.themes).forEach(function (k) {
    tray.append(
      sltThumb(deck, Object.assign({}, sl, { theme: k }), SLT.themes[k], 'theme:' + k, k === sl.theme, function () {
        sldSetDeck(sltThemePage(root, sl), { theme: k }, 'The slides now look like \u201c' + SLT.themes[k] + '\u201d.');
      }),
    );
  });
  return tray;
}
