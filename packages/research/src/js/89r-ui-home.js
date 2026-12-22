/* ---------- interface home (spec/30): the first screen ---------- */
/* Home shows the last board, then every workspace. With no workspace yet it is a short welcome. A link to something
   that is gone, or not shared with this person, lands here too and says so. The boards a person opened are kept on
   this device only: localStorage rb.boards, { workspace id: { p: page id, at: time } }. */
function uiSeenBoards() {
  try {
    var v = JSON.parse(localStorage.getItem('rb.boards') || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch (e) {
    return {};
  }
}
function uiSeeBoard(pg) {
  var all = uiSeenBoards(),
    was = all[T.id];
  /* written when the board changes, then at most once a minute */
  if (UI.seen === pg.id && was && now() - was.at < 60000) return;
  UI.seen = pg.id;
  all[T.id] = { p: pg.id, at: now() };
  try {
    localStorage.setItem('rb.boards', JSON.stringify(all));
  } catch (e) {}
}
/* the last board opened here that still exists; else the first board of the current workspace */
function uiLastBoard() {
  var seen = uiSeenBoards(),
    best = null;
  Object.keys(seen).forEach(function (tid) {
    var t = topicOf(tid),
      p = (S.pgs || []).find(function (x) {
        return x.id === seen[tid].p && x.topic === tid;
      });
    if (t && p && (!best || seen[tid].at > best.at)) best = { t: t, p: p, at: seen[tid].at };
  });
  if (!best && T && kidsOf('')[0]) best = { t: T, p: kidsOf('')[0], at: 0 };
  return best;
}
function topicOf(id) {
  return (S.topics || []).find(function (t) {
    return t.id === id;
  });
}
function uiWhen(at) {
  var mins = Math.floor((now() - at) / 60000),
    day = function (t) {
      return new Date(t).setHours(0, 0, 0, 0);
    },
    days = Math.round((day(now()) - day(at)) / 86400000);
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + (mins === 1 ? ' minute ago' : ' minutes ago');
  if (days < 1) return 'today';
  if (days < 2) return 'yesterday';
  if (days < 7) return new Date(at).toLocaleDateString(undefined, { weekday: 'long' });
  var year = new Date(at).getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: year });
}
/* open a workspace at one board, or at the board last open in it; one with no board opens its report */
function uiOpenWorkspace(tid, pid) {
  var last = uiSeenBoards()[tid];
  S.topicId = tid;
  S.wantTopic = S.sel = S.focus = S.fc = S.page = '';
  S.multi = [];
  save();
  pick();
  var pg = pageById(pid) || pageById(last && last.p) || kidsOf('')[0];
  if (pg) openPage(pg.id);
  else go('overview');
}
/* ---------- links that lead nowhere ---------- */
/* the app's own way to the last board: if that is gone, Home opens without a word about a link */
function uiAim(tid, pid) {
  S.wantTopic = UI.linkTopic = tid;
  S.page = UI.linkPage = pid;
  UI.aimed = true;
}
function uiLostTopic() {
  var w = S.wantTopic;
  return uiNew() && !!w && w === UI.linkTopic && !!S.loaded.topics && !topicOf(w) && !vocabById(w) && !isScratch(w);
}
function uiLostPage() {
  return !!UI.linkPage && !!T && S.view === 'pages' && !!S.loaded.pgs && !pageById(UI.linkPage);
}
/* ---------- the screen ---------- */
/* what is on a board: its notes, items and cards. Another workspace's board shows its notes only. */
function uiPicBoxes(last) {
  var home = last.t === T ? pcHome(last.p) : null;
  if (home) {
    var c = { cid: home.id, filter: {} };
    return allBoxes(null, c).concat(PCBUSY ? [] : pcLayout({ pg: last.p, cid: home.id }, c));
  }
  return (S.els || [])
    .filter(function (e) {
      return e.type === 'note' && (last.p.containers || []).indexOf(e.container) >= 0;
    })
    .map(function (e) {
      return { x: e.x || 0, y: e.y || 0, w: noteW(e), h: noteBoxH(e), kind: 'note', o: e };
    });
}
function uiPicBox(b) {
  var o = b.o,
    note = b.kind === 'note',
    words = note ? mdPlain(o.text) : b.kind === 'card' ? pcName({ k: o.k, id: o.ref }) : o.name,
    st = note
      ? o.hl
        ? ' tk-hl'
        : ''
      : b.kind === 'item'
        ? ' ' + ({ official: 'ok', 'my link': 'link' }[o.status] || 'todo')
        : '',
    rows = Math.max(1, Math.floor((b.h - 14) / 17));
  var g = s(
    'g',
    { class: 'tk-pic' + st, transform: 'translate(' + b.x + ' ' + b.y + ')' },
    s('rect', { width: b.w, height: b.h, rx: 10 }),
    cutLines(wrapPx(words, b.w - 24, 13, !note), rows).map(function (l, i) {
      return s('text', { x: 12, y: 22 + i * 17, 'font-size': 13, 'font-weight': note ? 400 : 600 }, l);
    }),
  );
  return note ? uiTint(g, o) : g;
}
/* the top left of the board, at a size its words can be read */
function uiPreview(last) {
  var boxes = uiPicBoxes(last);
  if (!boxes.length) return null;
  var far = function (fn, k, plus) {
    return fn.apply(
      null,
      boxes.map(function (b) {
        return b[k] + (plus ? b[plus] : 0);
      }),
    );
  };
  var x = far(Math.min, 'x') - 16,
    y = far(Math.min, 'y') - 16,
    w = Math.min(480, far(Math.max, 'x', 'w') + 16 - x),
    t = Math.min(190, far(Math.max, 'y', 'h') + 16 - y);
  boxes = boxes
    .filter(function (b) {
      return b.x < x + w * 2 && b.y < y + t * 2;
    })
    .slice(0, 60);
  return h(
    'div',
    { class: 'tk-homepic', 'aria-hidden': 'true' },
    s('svg', { viewBox: [x, y, w, t].join(' '), preserveAspectRatio: 'xMinYMin meet' }, boxes.map(uiPicBox)),
  );
}
function uiHomeLast() {
  var last = uiLastBoard();
  if (!last) return null;
  return h(
    'section',
    { class: 'tk-homelast' },
    h('h2', { text: 'Carry on' }),
    h(
      'div',
      { class: 'tk-homecard' },
      uiPreview(last),
      h(
        'div',
        { class: 'tk-homerow' },
        h(
          'span',
          { class: 'tk-homename' },
          h('b', { text: last.p.name }),
          h('span', { text: last.t.name + (last.at ? ', ' + uiWhen(last.at) : '') }),
        ),
        h('button', {
          type: 'button',
          class: 'tk-btn tk-primary',
          id: 'tkHomeOpen',
          'aria-label': 'Open ' + last.p.name,
          text: 'Open',
          onclick: function () {
            uiOpenWorkspace(last.t.id, last.p.id);
          },
        }),
      ),
    ),
  );
}
/* for each workspace, how many boards it has and when anything on them last changed */
function uiHomeCounts() {
  var out = {};
  S.topics.forEach(function (t) {
    out[t.id] = { t: t, boards: 0, at: t.updatedAt || t.createdAt || 0 };
  });
  [S.pgs, S.els, S.items, S.cns].forEach(function (list) {
    (list || []).forEach(function (o) {
      var w = out[o.topic];
      if (!w) return;
      if (list === S.pgs) w.boards++;
      w.at = Math.max(w.at, o.updatedAt || 0);
    });
  });
  return Object.keys(out)
    .map(function (k) {
      return out[k];
    })
    .sort(function (a, b) {
      return b.at - a.at || (a.t.name < b.t.name ? -1 : 1);
    });
}
function uiHomeList() {
  var row = function (w) {
    var n = w.boards === 1 ? '1 canvas' : w.boards ? w.boards + ' canvases' : 'No canvases yet';
    return h(
      'li',
      null,
      h(
        'button',
        {
          type: 'button',
          class: 'tk-homecard tk-homerow',
          'data-ws': w.t.id,
          onclick: function () {
            uiOpenWorkspace(w.t.id);
          },
        },
        h(
          'span',
          { class: 'tk-homename' },
          h('b', { text: w.t.name }),
          h('span', { text: n + (w.at ? ', changed ' + uiWhen(w.at) : '') }),
        ),
        icon('chevron', 18),
      ),
    );
  };
  return h(
    'section',
    null,
    h('h2', { text: 'Workspaces' }),
    h('ul', { class: 'tk-homelist' }, uiHomeCounts().map(row)),
    h(
      'button',
      { type: 'button', class: 'tk-btn tk-quiet tk-homenew', onclick: newTopic },
      icon('plus', 18),
      'New workspace',
    ),
  );
}
function uiWelcome() {
  return h(
    'section',
    { class: 'tk-homecard tk-welcome' },
    h('h2', { text: 'Welcome to ThoughtKnot' }),
    h('p', { text: 'Collect notes on canvases, link them, and check what is true before you share it.' }),
    h('button', { type: 'button', class: 'tk-btn tk-primary', onclick: newTopic, text: 'Start a workspace' }),
    h('button', {
      type: 'button',
      class: 'tk-btn tk-secondary',
      onclick: guard(exampleTopic),
      text: 'Look at an example',
    }),
  );
}
function uiHomeView() {
  var root = h('div', { class: 'tk-home' });
  if (!S.loaded.topics) {
    /* the message above the page already says why there is nothing to open */
    if (!S.dbNull) root.append(h('p', { class: 'tk-homewait', role: 'status', text: 'Opening your workspaces\u2026' }));
    return root;
  }
  if (!UI.aimed && (uiLostTopic() || UI.lostPage))
    root.append(
      h('p', {
        class: 'tk-homelost',
        role: 'status',
        text: 'This link points to a canvas you can\u2019t open. It was deleted, or it isn\u2019t shared with you.',
      }),
    );
  if (S.topics.length) add(root, [uiHomeLast(), uiHomeList()]);
  else root.append(uiWelcome());
  return root;
}
/* the gesture guide once on a touch screen, when the first board opens */
function uiFirstGuide() {
  if (UI.guided || !uiBoard() || dlg.open || window.__noGuide) return;
  UI.guided = true;
  var seen = '1';
  try {
    seen = localStorage.getItem('rb.guide');
  } catch (e) {}
  if (!seen && matchMedia('(pointer:coarse)').matches) requestAnimationFrame(uiGuide);
}
(function () {
  regView('home', { label: 'Home', scope: 'app', place: 'home', rank: 1 });
  VIEWS.home = uiHomeView;
  /* with no workspace open, every view is the welcome, or says the link leads nowhere */
  var none = noTopic;
  noTopic = function () {
    return uiNew() ? uiHomeView() : none.apply(this, arguments);
  };
  var report = VIEWS.overview;
  VIEWS.overview = function () {
    return uiNew() && !T ? uiHomeView() : report.apply(this, arguments);
  };
  var read = readHash;
  readHash = function () {
    S.wantTopic = '';
    var r = read.apply(this, arguments);
    UI.linkTopic = S.wantTopic;
    UI.linkPage = S.view === 'pages' && /-p[A-Za-z0-9]/.test(location.hash) ? S.page : '';
    UI.lostPage = UI.aimed = false;
    if (S.wantTopic && S.loaded.topics) S.topicId = null;
    return r;
  };
  /* a link to a workspace that is not here opens no other workspace in its place */
  var picked = pick;
  pick = function () {
    var chose = !!S.topicId,
      r = picked.apply(this, arguments);
    if (!uiLostTopic()) return r;
    if (chose) {
      S.wantTopic = '';
      return r;
    }
    var all = S.topics;
    S.topics = [];
    S.topicId = null;
    picked.apply(this, arguments);
    S.topics = all;
    return r;
  };
  var sync = syncHash;
  syncHash = function () {
    /* the address stays as it came, so a workspace that arrives a moment later still opens */
    if (!uiLostTopic()) return sync.apply(this, arguments);
  };
  var went = go;
  go = function () {
    S.wantTopic = UI.linkPage = '';
    UI.lostPage = false;
    return went.apply(this, arguments);
  };
  var drawn = draw;
  draw = function () {
    if (S.view !== 'pages') UI.seen = '';
    if (uiNew() && !S.dragging) {
      pick();
      if (uiLostPage()) {
        UI.linkPage = '';
        UI.lostPage = true;
        S.view = 'home';
        S.page = '';
      }
    } else if (S.view === 'home') S.view = 'overview';
    var r = drawn.apply(this, arguments);
    if (uiNew()) {
      if (uiPage()) {
        UI.linkPage = '';
        uiSeeBoard(uiPage());
      }
      uiFirstGuide();
    }
    return r;
  };
})();
