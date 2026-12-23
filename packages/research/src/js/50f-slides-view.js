/* ---------- the Slides view (spec/53) ----------
   One slide large, the whole deck small below it. A press on something on the slide picks it. The bar under the slide
   then starts a slide there, joins it to the slide before, or leaves it off. These change only Slides, for everyone
   who opens the page, each with Undo. The words are the page's own, so Edit changes them in every view. */
var SLV = { at: {}, sel: '', show: '' };
function slideAt(pid, n) {
  if (n !== undefined) SLV.at[pid] = n;
  return SLV.at[pid] || 0;
}
/* what one element does on the slides: one record, one Undo */
function slidePutOps(pid, id, data) {
  var pg = pageById(pid),
    old = layoutOf(pid, 'slides', id),
    c = itemById(id) ? 'items' : 'boardels';
  if (old) return [opUpd('layouts', old, data)];
  var rec = Object.assign({ topic: pg.topic, page: pid, view: 'slides', el: { c: c, id: id }, by: 'you' }, data);
  return [opNew('layouts', pg.topic, lytId(pid, 'slides', id), rec)];
}
function slidePut(pid, id, data, msg) {
  return elRun(
    function () {
      return slidePutOps(pid, id, data);
    },
    msg,
    msg + '.',
  )
    .then(render)
    .catch(handleErr);
}
function slideBtn(text, key, fn, more) {
  return h(
    'button',
    Object.assign({ type: 'button', class: 'btn small', 'data-mv': 'sl:' + key, onclick: fn, text: text }, more || {}),
  );
}
function slideFace(sl, set, attrs) {
  var face = h('div', Object.assign({ class: sllClass(sl, set.screen) }, attrs || {}), sldFace(sl, set.screen));
  if (sl.look) sllDress(face, sl, set.screen, sl.look);
  if (face.sllDraw)
    requestAnimationFrame(function () {
      if (face.isConnected) face.sllDraw();
    });
  return sptApply(face, sl, set.screen);
}
/* the slide keeps its own size and is drawn smaller or larger to fit its frame */
var SLIDE_RO =
  typeof ResizeObserver === 'function' &&
  new ResizeObserver(function (list) {
    list.forEach(function (x) {
      var t = x.target,
        r = x.contentRect;
      t.style.setProperty('--s', Math.min(r.width / t.getAttribute('data-w'), r.height / t.getAttribute('data-h')));
    });
  });
function slideFrame(face, set, cls) {
  var size = SLD.sizes[set.screen],
    f = h('div', { class: 'sld-frame ' + cls, 'data-w': size[0], 'data-h': size[1] }, face);
  f.style.setProperty('--r', size[0] / size[1]);
  if (SLIDE_RO) SLIDE_RO.observe(f);
  return f;
}
function slideSeg(label, now_, opts, set) {
  return h(
    'div',
    { class: 'row sld-seg', role: 'group', 'aria-label': label },
    h('span', { class: 'small mute', text: label }),
    opts.map(function (o) {
      return slideBtn(
        o[1],
        'set:' + o[0],
        function () {
          if (now_ !== o[0]) set(o[0]);
        },
        { 'aria-pressed': now_ === o[0] ? 'true' : 'false', class: 'btn small' + (now_ === o[0] ? ' primary' : '') },
      );
    }),
  );
}
/* the bar under the slide: what can be done with the picked thing, or how to pick one */
function slideActs(deck, sl, i) {
  var first = sl.pieces[0],
    pick = sl.pieces.find(function (p) {
      return p.id === SLV.sel && (itemById(p.id) || cvRec(p.id));
    }),
    row = h('div', { class: 'row sld-acts', role: 'group', 'aria-label': 'This slide' });
  if (!canChange(T) || !first || SLD.tries[deck.root]) return row;
  if (!pick) {
    row.append(
      h('span', { class: 'small mute', text: 'Press something on the slide to move it, cut there, leave it off or edit it.' }),
    );
  } else {
    var lay = sldLay(pick.page, pick.id),
      put = function (data, msg) {
        return function () {
          slidePut(pick.page, pick.id, data, msg);
        };
      },
      rec = itemById(pick.id),
      note = rec ? null : cvRec(pick.id);
    if (lay.cut === 'start') row.append(slideBtn('Remove this cut', 'cut', put({ cut: '' }, 'Cut removed')));
    else if (pick.id !== first.id)
      row.append(slideBtn('Start a slide here', 'cut', put({ cut: 'start' }, 'A slide starts here')));
    else if (i && (sl.why === 'section' || sl.why === 'kept'))
      row.append(slideBtn('Join to the slide before', 'cut', put({ cut: 'join' }, 'Joined to the slide before')));
    else if (i && sl.why === 'full') row.append(h('span', { class: 'small mute', text: 'The slide before is full.' }));
    row.append(slideBtn('Leave off the slides', 'off', put({ off: true }, 'Left off the slides')));
    if (rec || (note && note.type === 'note'))
      row.append(
        slideBtn('Edit', 'edit', function () {
          if (rec) itemForm(rec.kind, rec);
          else noteForm(note, 0, 0, null);
        }),
      );
  }
  row.append(
    slideBtn('Rename slide', 'name', function () {
      openForm('Rename this slide', [{ id: 'title', label: 'Title', value: sl.title }], 'Save', function (v) {
        return slidePut(first.page, first.id, { title: String(v.title || '').trim() }, 'Slide renamed');
      });
    }),
  );
  return row;
}
function slideOff(deck) {
  if (!deck.off.length) return null;
  return h(
    'details',
    { class: 'sld-off' },
    h('summary', { text: 'Left off the slides: ' + deck.off.length }),
    h(
      'ul',
      null,
      deck.off.map(function (o) {
        var rec = itemById(o.id) || cvRec(o.id) || {};
        return h(
          'li',
          { class: 'row' },
          h('span', { text: rec.kind ? nameCode(rec) : isImg(rec) ? imgLabel(rec) : noteText(rec) }),
          canChange(T)
            ? slideBtn('Put back', 'back:' + o.id, function () {
                slidePut(o.pg.id, o.id, { off: false }, 'Back on the slides');
              })
            : null,
        );
      }),
    ),
  );
}
function slideStrip(pg, deck, at) {
  return h(
    'div',
    { class: 'sld-strip', role: 'group', 'aria-label': 'All slides' },
    deck.slides.map(function (sl, i) {
      return h(
        'div',
        { class: 'sld-thumb' + (i === at ? ' on' : '') },
        slideFrame(slideFace(sl, deck.set, { 'aria-hidden': 'true', inert: true }), deck.set, 'small'),
        h('button', {
          type: 'button',
          class: 'sld-open',
          'data-mv': 'sl:at:' + i,
          'aria-current': i === at ? 'true' : null,
          'aria-label': 'Slide ' + (i + 1) + ': ' + sl.title + (sl.cont ? ' (continued)' : ''),
          onclick: function () {
            slideGo(pg.id, i);
          },
          text: i + 1,
        }),
      );
    }),
  );
}
function slideGo(pid, n, focus) {
  sptFlush();
  slideAt(pid, n);
  sptPick(null);
  render();
  if (!focus) return;
  var at = document.querySelector('.slides[data-page="' + pid + '"] .slide[tabindex]');
  if (at) at.focus({ preventScroll: true });
}
function slideKeys(pid, at, n) {
  return function (e) {
    var to = {
      ArrowRight: at + 1,
      PageDown: at + 1,
      ' ': at + 1,
      ArrowLeft: at - 1,
      PageUp: at - 1,
      Home: 0,
      End: n - 1,
    }[e.key];
    if (SLV.show === pid && (to === at + 1 || to === at - 1 || e.key === 'Enter')) {
      e.preventDefault();
      return to < at ? shwBack(pid) : shwNext(pid);
    }
    if (SLV.show !== pid && sptKeys(e.currentTarget, e)) return;
    if (to == null) return;
    e.preventDefault();
    if (to < 0 || to >= n) return;
    if (SLV.show === pid) shwTo(pid, to);
    else slideGo(pid, to, true);
  };
}
/* the whole screen: the browser's own full screen where it is allowed, else the slide covers the app */
function slideShow(pid) {
  sptFlush();
  shwStart();
  SLV.show = pid;
  sptPick(null);
  var root = document.documentElement;
  if (pid && root.requestFullscreen) root.requestFullscreen().catch(function () {});
  if (!pid && document.fullscreenElement) document.exitFullscreen().catch(function () {});
  if (pid) {
    shwDraw();
    return shwEnter();
  }
  render();
  var at = document.querySelector('.slide[tabindex]');
  if (at) at.focus({ preventScroll: true });
}
document.addEventListener(
  'keydown',
  function (e) {
    if (e.key !== 'Escape' || !SLV.show) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    slideShow('');
  },
  true,
);
document.addEventListener('fullscreenchange', function () {
  if (!document.fullscreenElement && SLV.show) slideShow('');
});
/* the large slide: a press picks what it holds; while presenting, a press moves on */
function slideBig(pg, deck, at) {
  var sl = deck.slides[at],
    n = deck.slides.length,
    show = SLV.show === pg.id;
  var face = slideFace(sl, deck.set, {
    'data-page': pg.id,
    'data-mv': 'sl:face:' + pg.id,
    tabindex: '0',
    role: 'group',
    'aria-roledescription': 'slide',
    'aria-label': at + 1 + ' of ' + n + ': ' + sl.title + (sl.cont ? ' (continued)' : ''),
    onkeydown: slideKeys(pg.id, at, n),
    onclick: function (e) {
      if (show) {
        var b = face.getBoundingClientRect();
        return e.clientX < b.left + b.width / 3 ? shwBack(pg.id) : shwNext(pg.id);
      }
      sptPress(face, e);
    },
  });
  if (show) {
    SHW.end = n;
    SHW.go = motGoes(pg.all ? sl.pg.id : pg.id);
    shwHold(face, sl);
  }
  else {
    sptBind(face, deck);
    motBadges(face, sl);
  }
  return slideFrame(face, deck.set, 'big');
}
/* the deck's shape and split, Claude's suggestion, and full screen */
function slideBar(pg, set, ask) {
  var save_ = function (k) {
      return function (v) {
        var o = {};
        o[k] = v;
        slideAt(pg.id, 0);
        setViewRecipe('page:' + pg.id, 'slides', o);
      };
    },
    can = canChange(T);
  return h(
    'div',
    { class: 'row sld-bar' },
    can
      ? slideSeg(
          'Screen',
          set.screen,
          [
            ['wide', 'Wide'],
            ['phone', 'Phone'],
          ],
          save_('screen'),
        )
      : null,
    can
      ? slideSeg(
          'Split',
          set.split,
          [
            ['fit', 'To fit'],
            ['section', 'One per section'],
          ],
          save_('split'),
        )
      : null,
    h('span', { class: 'sp' }),
    ask.button,
    slideBtn('Present', 'full', function () {
      slideShow(pg.id);
    }),
  );
}
function slidesView(pg) {
  var deck = sldDeck(pg),
    ask = slideAsk(pg, deck),
    n = deck.slides.length,
    at = Math.min(slideAt(pg.id), n - 1),
    show = SLV.show === pg.id;
  var stage = slideBig(pg, deck, at),
    root = h('section', { class: 'card slides' + (show ? ' show' : ''), 'data-page': pg.id, 'aria-label': 'Slides' });
  if (show) {
    root.append(
      stage,
      shwControls(),
      h('div', { class: 'sr-only', 'aria-live': 'polite' }),
    );
    return root;
  }
  var bar = slideBar(pg, deck.set, ask);
  /* on a phone the set-up goes below, so the slide comes first */
  if (!uiPhone()) root.append(bar);
  if (ask.note) root.append(ask.note);
  /* on a phone the buttons for what is picked come right under the slide */
  var place = sptBar(deck, deck.slides[at], stage.firstChild) || '',
    phone = uiPhone();
  root.append(
    stage,
    phone ? place : '',
    h(
      'div',
      { class: 'row slnav' },
      slideBtn(
        '\u2190 Previous',
        'prev',
        function () {
          slideGo(pg.id, at - 1);
        },
        { disabled: at === 0 },
      ),
      h('span', { class: 'small', 'aria-live': 'polite', text: 'Slide ' + (at + 1) + ' of ' + n }),
      slideBtn(
        'Next \u2192',
        'next',
        function () {
          slideGo(pg.id, at + 1);
        },
        { disabled: at === n - 1 },
      ),
      sltButtons(deck, deck.slides[at]),
      slideActs(deck, deck.slides[at], at),
    ),
    phone ? '' : place,
    sltTray(pg, deck, deck.slides[at]) || '',
    slideStrip(pg, deck, at),
  );
  if (uiPhone()) root.append(bar);
  var off = slideOff(deck);
  if (off) root.append(off);
  var ink = slidePages(pg).reduce(function (n, x) {
    return ordSections(x.pg).reduce(function (m, c) {
      return m + (c.kind === 'board' ? docInkLeft({ cid: c.id }) : 0);
    }, n);
  }, 0);
  if (ink) root.append(docInkLine(ink));
  return root;
}
