/* ---------- Claude's suggestion for the slides (spec/53) ----------
   Only on request. Claude reads the page's words and proposes where each slide starts, a title that states its point,
   and what to leave off. It shows as a preview. Nothing is saved until a person presses Use this, and then it is one
   change with Undo. The page's own words never change. Content from an Obsidian vault stays out (spec/19). */
var SLD_PRE =
  'You help a person turn a page of notes into slides. Keep the order. Group what makes one point on one slide. Give ' +
  'each slide a short title that states its point, using only what the page says. Suggest leaving off only what the ' +
  'audience does not need on a slide. Reply with JSON only: {"slides":[{"first":"<id of the first note on this ' +
  'slide>","title":"..."}],"leaveOff":["<id>"]}. Use only ids from the page.';
/* the page's elements in reading order, each with its words; what Claude may not see is left out */
function sldMayTell(r) {
  return !(r.vault || r.obsidian || r.fromFeed) && sldMayLeave(r);
}
function sldTell(pg) {
  var out = [],
    secs;
  SLD.may = sldMayTell;
  try {
    secs = sldSections(pg);
  } finally {
    SLD.may = null;
  }
  secs.forEach(function (x) {
    x.units.forEach(function (u) {
      (u.group || [u]).forEach(function (e) {
        var rec = itemById(e.id) || cvRec(e.id);
        if (!rec || !sldMayTell(rec)) return;
        var words = e.pieces
          .map(function (p) {
            return p.pic ? p.say : p.node.textContent;
          })
          .join('\n');
        out.push({
          id: e.id,
          page: x.pg.id,
          section: x.title,
          group: e.g || '',
          opens: !out.length || out[out.length - 1].section !== x.title,
          text: words.slice(0, 1200),
        });
      });
    });
  });
  return out;
}
/* the reply as settings for each element; ids Claude made up are dropped */
function sldRead(told, d) {
  var lay = {},
    starts = {},
    off = {};
  arr(d.slides).forEach(function (s0) {
    if (s0 && s0.first) starts[s0.first] = trunc(String(s0.title || '').trim(), 120);
  });
  arr(d.leaveOff).forEach(function (id) {
    off[id] = 1;
  });
  var known = told.filter(function (e) {
    return e.id in starts;
  });
  if (!known.length) throw new Error('Claude gave no usable suggestion. Try again.');
  var carry = null;
  told.forEach(function (e) {
    var on = e.id in starts || carry != null,
      title = e.id in starts ? starts[e.id] : carry || '';
    lay[e.id] = { page: e.page, cut: on ? 'start' : e.opens ? 'join' : '', title: on ? title : '', off: !!off[e.id] };
    /* a slide whose first element is left off starts at the next one */
    carry = on && off[e.id] ? title : null;
  });
  return lay;
}
function sldSuggest(pg) {
  var told = sldTell(pg);
  if (!told.length) return toast('There is nothing on this page to put on slides yet.');
  var run = (SLV.run = (SLV.run || 0) + 1);
  SLV.busy = pg.id;
  render();
  var sent = told.map(function (e) {
    return { id: e.id, section: e.section, group: e.group, text: e.text };
  });
  return S.sample(
    [{ role: 'user', content: SLD_PRE + '\nPage: ' + JSON.stringify({ title: pg.name, elements: sent }) }],
    { modelTier: 'default', cache: false },
  )
    .then(function (res) {
      if (run !== SLV.run) return;
      SLD.tries[pg.id] = { lay: sldRead(told, parseJson(res && res.text) || {}) };
      SLV.sel = '';
      slideAt(pg.id, 0);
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
function sldUse(pg) {
  var t = SLD.tries[pg.id];
  return elRun(
    function () {
      var ops = [];
      Object.keys(t.lay).forEach(function (id) {
        var l = t.lay[id],
          old = layoutOf(l.page, 'slides', id);
        if (!old && !l.cut && !l.off) return;
        ops = ops.concat(slidePutOps(l.page, id, { cut: l.cut, title: l.title, off: l.off, by: 'claude' }));
      });
      return ops;
    },
    'Use Claude\u2019s slides',
    'Slides set as Claude suggested.',
  )
    .then(function () {
      delete SLD.tries[pg.id];
      render();
    })
    .catch(handleErr);
}
/* the button in the bar, and the note over the slide while a suggestion is only a preview */
function slideAsk(pg, deck) {
  var t = SLD.tries[pg.id],
    busy = SLV.busy === pg.id;
  if (!canChange(T) || (!S.sample && !t)) return { button: null, note: null };
  var button = t
    ? null
    : slideBtn(
        busy ? 'Claude is reading the page\u2026' : 'Suggest with Claude',
        'ask',
        function () {
          sldSuggest(pg);
        },
        { disabled: busy },
      );
  if (t && t.looks) return { button: null, note: lookNote(pg, deck) };
  if (button)
    button = [
      button,
      slideBtn(
        'Ask Claude for a look',
        'look',
        function () {
          lookAsk(pg, deck);
        },
        { disabled: busy },
      ),
    ];
  var note =
    t &&
    h(
      'div',
      { class: 'row sld-try', role: 'status' },
      h('span', {
        text:
          'Claude\u2019s suggestion, not saved yet: ' +
          nOf(deck.slides.length, 'slide', 'slides') +
          (deck.off.length ? ', ' + deck.off.length + ' left off' : '') +
          '. Your own words stay as they are.',
      }),
      slideBtn(
        'Use this',
        'use',
        function () {
          sldUse(pg);
        },
        { class: 'btn small primary' },
      ),
      slideBtn('Discard', 'drop', function () {
        delete SLD.tries[pg.id];
        render();
      }),
    );
  return { button: button, note: note || null };
}
