/* ---------- a look by Claude (spec/53) ----------
   Only on request. Claude reads what each slide says, and which layouts fit it. It proposes a theme, a layout for each
   slide, how things come in, and why. It shows as a preview, and "Use this" saves it as one change with Undo.
   Claude picks only from what fits. The words, the cuts and what a person placed by hand stay as they are. */
var LOOK_PRE =
  'You help a person make their slides look good and easy to follow. For the whole deck pick one theme and what happens ' +
  'between slides. For each slide pick a layout from its own list, and how its things come in: "none", "press" or ' +
  '"auto". Pick a layout for what the slide says: cards for equal points, steps for an order, ring for a cycle, map for ' +
  'things that are linked, number for one strong figure, cover for an opening. Let neighbours differ when what they say ' +
  'differs. Keep motion for slides that are clearer one point at a time. Give each reason in under twelve plain words. ' +
  'Reply with JSON only: {"theme":"...","between":"cut|fade|glide","why":"...","slides":[{"n":1,"layout":"...",' +
  '"motion":"...","why":"..."}]}.';
function lookTry() {
  var t = SLD.tries[SLD.root];
  return t && t.looks ? t : null;
}
/* what Claude proposed for this slide while it is only a preview */
function lookOf(sl) {
  var t = lookTry(),
    p = sl.pieces[0];
  return (t && p && t.looks[p.id + '|' + sl.nth[p.id]]) || null;
}
/* each slide as Claude reads it; what it may not see is left out (50h) */
function lookTell(pg, deck) {
  var words = {};
  sldTell(pg).forEach(function (e) {
    words[e.id] = e.text;
  });
  return deck.slides
    .map(function (sl, i) {
      var ids = Object.keys(sl.nth || {}).filter(function (id) {
        return words[id];
      });
      if (!ids.length || sptPlaced(sl, deck.set.screen, sptSpots).length) return null;
      return {
        n: i + 1,
        says: ids.map(function (id) {
          return words[id].slice(0, 400);
        }),
        layouts: ['usual'].concat(
          sllChoices(deck, sl)
            .filter(Boolean)
            .map(function (l) {
              return l.k;
            }),
        ),
      };
    })
    .filter(Boolean);
}
/* the reply as choices the app knows; anything else is dropped */
function lookRead(deck, told, d) {
  var has = Object.prototype.hasOwnProperty,
    say = function (v) {
      return trunc(String(v || '').trim(), 160);
    },
    out = { lay: {}, looks: {}, why: say(d.why) };
  if (has.call(SLT.themes, d.theme)) out.theme = d.theme;
  if (has.call(MOT.gos, d.between)) out.go = d.between;
  arr(d.slides).forEach(function (s0) {
    var t = told.find(function (x) {
      return s0 && x.n === s0.n;
    });
    if (!t || t.layouts.indexOf(s0.layout) < 0) return;
    var sl = deck.slides[t.n - 1],
      p = sl.pieces[0];
    out.looks[p.id + '|' + sl.nth[p.id]] = {
      page: p.page,
      id: p.id,
      n: sl.nth[p.id],
      k: s0.layout === 'usual' ? '' : s0.layout,
      play: has.call(MOT.plays, s0.motion) ? s0.motion : '',
      why: say(s0.why),
    };
  });
  if (!out.theme && !Object.keys(out.looks).length) throw new Error('Claude gave no usable look. Try again.');
  return out;
}
function lookAsk(pg, deck) {
  delete SLD.tries[pg.id];
  var told = lookTell(pg, deck);
  if (!told.length) return toast('There is nothing here for Claude to lay out yet.');
  var run = (SLV.run = (SLV.run || 0) + 1);
  SLV.busy = pg.id;
  render();
  var ask = { screen: deck.set.screen, themes: Object.keys(SLT.themes), slides: told };
  return S.sample([{ role: 'user', content: LOOK_PRE + '\nDeck: ' + JSON.stringify(ask) }], {
    modelTier: 'default',
    cache: false,
  })
    .then(function (res) {
      if (run !== SLV.run) return;
      SLD.tries[pg.id] = lookRead(deck, told, parseJson(res && res.text) || {});
      sptPick(null);
    })
    .catch(function (e) {
      if (run === SLV.run) handleErr(e);
    })
    .then(function () {
      if (run !== SLV.run) return;
      SLV.busy = '';
      render();
    });
}
/* all of it as one change with Undo */
function lookUse(pg, deck) {
  var t = SLD.tries[pg.id],
    screen = deck.set.screen;
  return elRun(
    function () {
      var recs = {},
        ops = [];
      Object.keys(t.looks).forEach(function (key) {
        var l = t.looks[key],
          at = l.page + '/' + l.id,
          old = layoutOf(l.page, 'slides', l.id) || {},
          r = (recs[at] = recs[at] || { page: l.page, id: l.id, data: { lays: old.lays || [], plays: old.plays || [] } });
        [
          ['lays', l.k],
          ['plays', l.play],
        ].forEach(function (x) {
          r.data[x[0]] = r.data[x[0]]
            .filter(function (q) {
              return !(q.s === screen && q.n === l.n);
            })
            .concat(x[1] ? [{ s: screen, n: l.n, k: x[1] }] : []);
        });
      });
      Object.keys(recs).forEach(function (at) {
        ops = ops.concat(slidePutOps(recs[at].page, recs[at].id, Object.assign({ by: 'claude' }, recs[at].data)));
      });
      var set = {};
      if (t.theme) set.theme = t.theme;
      if (t.go) set.go = t.go;
      return Object.keys(set).length ? ops.concat(sldDeckOps(pg.all ? deck.slides[0].pg : pg, set)) : ops;
    },
    'Use Claude\u2019s look',
    'The slides have the look Claude suggested.',
  )
    .then(function () {
      delete SLD.tries[pg.id];
      render();
    })
    .catch(handleErr);
}
/* the note over the slide while a look is only a preview: what it is, and why */
function lookNote(pg, deck) {
  var t = SLD.tries[pg.id],
    sl = deck.slides[Math.min(slideAt(pg.id), deck.slides.length - 1)],
    l = sl.pieces.length ? lookOf(sl) : null,
    why = function (name, text) {
      return h('p', null, h('b', { text: name }), text ? ' ' + text : '');
    };
  return h(
    'div',
    { class: 'row sld-try', role: 'status' },
    h(
      'div',
      { class: 'sld-why' },
      h('p', { text: 'Claude\u2019s look, not saved yet. Your words and cuts stay as they are.' }),
      t.theme ? why('Theme: ' + SLT.themes[t.theme] + '.', t.why) : null,
      l ? why('This slide: ' + (sl.look ? SLL.names[sl.look.k] : 'Usual') + '.', l.why) : null,
    ),
    slideBtn(
      'Use this',
      'use',
      function () {
        lookUse(pg, deck);
      },
      { class: 'btn small primary' },
    ),
    slideBtn('Another look', 'again', function () {
      lookAsk(pg, deck);
    }),
    slideBtn('Discard', 'drop', function () {
      delete SLD.tries[pg.id];
      render();
    }),
  );
}
