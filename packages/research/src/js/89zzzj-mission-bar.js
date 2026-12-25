/* Missions (spec/65), part 5: the bar at the bottom, keys and pinch, Discuss, the card on Home, and the view itself. */
ICONS.zoomout = 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21M7.5 10.5h6';
ICONS.zoomin = ICONS.zoomout + 'M10.5 7.5v6';
ICONS.park = 'M9 5v14M15 5v14';

function miMost() {
  return MI.q ? 3 : MI.part ? 1 : 0;
}
function miZoom(n) {
  n = Math.max(0, Math.min(miMost(), n));
  if (n !== MI.lv || MI.show || MI.big) miAt({ lv: n }, n < MI.lv ? 'out' : 'in');
}
function miAct(name, label, fn, off, id) {
  return h(
    'button',
    { type: 'button', class: 'tk-btn tk-quiet', id: id, disabled: off || null, onclick: fn },
    icon(name),
    label,
  );
}
function miBar(at) {
  var m = at.m,
    q = MI.lv > 1 ? at.q : null,
    zoom = function (to, name, label, key) {
      var b = ibtn({
        icon: name,
        label: label,
        key: key,
        onclick: function () {
          miZoom(MI.lv + to);
        },
      });
      b.disabled = MI.lv + to < 0 || MI.lv + to > miMost();
      return b;
    };
  return h(
    'div',
    { class: 'tk-mibar', role: 'toolbar', 'aria-label': 'Mission' },
    h(
      'div',
      { class: 'tk-mizoom', role: 'group', 'aria-label': 'Zoom' },
      zoom(-1, 'zoomout', 'Zoom out', '-'),
      h(
        'ol',
        null,
        MI_LEVELS.map(function (n, i) {
          return h(
            'li',
            null,
            h('button', {
              type: 'button',
              class: 'tk-btn tk-quiet',
              'data-lv': i,
              'aria-current': i === MI.lv ? 'step' : null,
              disabled: i > miMost() || null,
              text: n,
              onclick: function () {
                miZoom(i);
              },
            }),
          );
        }),
      ),
      zoom(1, 'zoomin', 'Zoom in', '+'),
    ),
    h(
      'div',
      { class: 'tk-miacts' },
      uiPhone()
        ? ibtn({
            icon: 'menu',
            label: 'Menu',
            id: 'tkMiMenu',
            onclick: function () {
              uiMenu();
            },
          })
        : null,
      miAct(
        'undo',
        'Undo',
        guard(function () {
          return miUndo();
        }),
        !MI.undo.length,
        'tkMiUndo',
      ),
      miAct(
        'park',
        'Park',
        guard(function () {
          return miPark(m, q);
        }),
        !q || !miOpen(q) || !!MI.sc,
        'tkMiPark',
      ),
      miAct('comment', 'Discuss', miDiscuss, !q, 'tkMiTalk'),
    ),
  );
}

/* ---------- Discuss ---------- */
/* Claude sees the question and its choices. What is attached is asked about first, and Claude is told what stays out. */
function miTalk(m, q, text) {
  return miGather(m, q, '').then(function (got) {
    miTalkWith(m, q, text, got);
  });
}
function miTalkWith(m, q, text, got) {
  talkOver({
    key: 'mission' + q.id,
    mission: m.id,
    may: got.may,
    title: q.text,
    about: 'A question in the mission "' + m.name + '".' + (m.goal ? ' Its goal: ' + m.goal : ''),
    details: [q.why ? 'Why now: ' + q.why : '', miScSays(m)]
      .concat(
        arr(q.known),
        arr(q.opts).map(function (o) {
          return [o.name + ':', o.says, o.good ? 'Gain: ' + o.good : '', o.risk ? 'Risk: ' + o.risk : '']
            .filter(Boolean)
            .join(' ');
        }),
        got.attached,
        got.left ? 'Pictures, voice, files or notes are attached. You cannot see them. Say so if they matter.' : '',
      )
      .filter(Boolean),
    choices: arr(q.opts).map(function (o) {
      return {
        label: o.name,
        run: guard(function () {
          return miChoose(m, q, o);
        }),
      };
    }),
  });
  if (text) talkSend(text);
}
function miDiscuss() {
  var at = miNow(),
    q = at && at.q;
  if (!q) return;
  var box = h('textarea', { id: 'tkMiOwn', rows: 4 }),
    err = h('p', { class: 'ferr', role: 'alert' }),
    has = miHolds(miNote(q, 'answer'));
  if (q.state === 'answered' && !q.pick) box.value = q.own || '';
  modal(
    'Your answer',
    h(
      'form',
      {
        class: 'frm tk-misay',
        onsubmit: function (e) {
          e.preventDefault();
          var text = box.value.trim();
          if (!text && !has) {
            err.textContent = 'Write your answer first, or add something to it.';
            box.focus();
            return;
          }
          dlg.close();
          guard(function () {
            return miSay(at.m, q, text);
          })();
        },
      },
      h(
        'div',
        { class: 'fld' },
        h('label', { for: 'tkMiOwn', text: 'Answer in your own words, or ask something' }),
        box,
      ),
      err,
      h(
        'div',
        { class: 'tk-mitools' },
        h('button', { type: 'submit', class: 'tk-btn tk-primary', text: 'Use as my answer' }),
        S.sample
          ? tbtn(
              'Ask Claude',
              'secondary',
              function () {
                var text = box.value.trim();
                dlg.close();
                guard(miTalk)(at.m, q, text);
              },
              'tkMiAsk',
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            class: 'tk-btn tk-quiet',
            id: 'tkMiAttach',
            onclick: function () {
              dlg.close();
              miNoteOpen(q, 'answer');
            },
          },
          icon('image', 18),
          has ? 'Change what you added' : 'Add a picture, voice, file or drawing',
        ),
      ),
    ),
  );
  box.focus();
}

/* ---------- keys, and two fingers: one level at a time ---------- */
document.addEventListener('keydown', function (e) {
  if (S.view !== 'mission' || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable]')) return;
  if (e.key === '-') miZoom(MI.lv - 1);
  else if (e.key === '+' || e.key === '=') miZoom(MI.lv + 1);
});
(function () {
  var from = 0,
    span = function (t) {
      return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    },
    on = function (e) {
      return S.view === 'mission' && e.touches.length === 2 && e.target.closest('.tk-mimain');
    },
    view = document.getElementById('view');
  view.addEventListener(
    'touchstart',
    function (e) {
      from = on(e) ? span(e.touches) : 0;
    },
    { passive: true },
  );
  view.addEventListener(
    'touchmove',
    function (e) {
      if (!from || !on(e)) return;
      if (e.cancelable) e.preventDefault();
      var r = span(e.touches) / from;
      if (r <= 1.3 && r >= 0.75) return;
      from = 0;
      miZoom(MI.lv + (r > 1 ? 1 : -1));
    },
    { passive: false },
  );
})();

/* ---------- Home ---------- */
/* the mission with a waiting question that was worked on last, from any workspace */
function miHome() {
  var list = miMissions()
    .filter(function (m) {
      return topicOf(m.topic);
    })
    .map(function (m) {
      var qs = miReal(m),
        at = m.updatedAt || 0;
      qs.forEach(function (q) {
        at = Math.max(at, q.updatedAt || 0);
      });
      return { m: m, left: qs.filter(miOpen), at: at };
    })
    .sort(function (a, b) {
      return b.at - a.at;
    });
  if (!list.length)
    return T
      ? h(
          'button',
          {
            type: 'button',
            class: 'tk-btn tk-quiet tk-homenew tk-mihomenew',
            onclick: function () {
              miMissionForm();
            },
          },
          icon('plus', 18),
          'Start a mission',
        )
      : null;
  return h(
    'section',
    { class: 'tk-mihome' },
    h('h2', { text: list.length === 1 ? 'Mission' : 'Missions' }),
    h(
      'ul',
      { class: 'tk-homelist' },
      growList('missions', list, function (x) {
        var n = x.left.length;
        return h(
          'li',
          null,
          h(
            'button',
            {
              type: 'button',
              class: 'tk-homecard tk-homerow',
              'data-mission': x.m.id,
              onclick: function () {
                miGo(x.m, n ? {} : { lv: 0 });
              },
            },
            h(
              'span',
              { class: 'tk-homename' },
              h('b', { text: x.m.name }),
              h('span', { text: n ? 'Next: ' + trunc(x.left[0].text, 90) : 'No question waits' }),
            ),
            n
              ? h('span', {
                  class: 'tk-micount',
                  'aria-label': n + (n === 1 ? ' question' : ' questions') + ' left',
                  text: n,
                })
              : null,
            icon('chevron', 18),
          ),
        );
      }),
    ),
  );
}
(function () {
  regView('mission', {
    label: 'Mission',
    rank: 12,
    badge: function () {
      return miHere().reduce(function (n, m) {
        return n + miReal(m).filter(miOpen).length;
      }, 0);
    },
    render: miView,
  });
  wrapView('home', function (root) {
    var card = S.topics.length && S.loaded.mis ? miHome() : null,
      last = root.querySelector('.tk-homelast');
    if (card && last && !miMissions().length) last.after(card);
    else if (card) root.prepend(card);
    return root;
  });
  var title = uiTitle;
  uiTitle = function () {
    var m = S.view === 'mission' && T ? miNow() : null;
    return m ? m.m.name : title.apply(this, arguments);
  };
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments);
    document.body.classList.toggle('tk-mission', S.view === 'mission' && !!document.querySelector('.tk-mibar'));
    /* a new level starts at its top, with its heading in focus for a screen reader */
    if (MI.focus && S.view === 'mission' && !dlg.open) {
      MI.focus = false;
      var head = document.querySelector('.tk-mimain h2');
      if (head) head.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    return r;
  };
})();
if (window.__calls && window.__store)
  window.__missions = {
    /* a save by Claude, which must be refused */
    asClaude: function (c, id, f) {
      return asSrc('ai', function () {
        return patch(c, id, f);
      }).then(
        function () {
          return 'saved';
        },
        function (e) {
          return e.message;
        },
      );
    },
    shared: function () {
      return topicDocs(T.id).map(function (x) {
        return x.c;
      });
    },
    zoom: miZoom,
    open: function (id) {
      openEl(id);
    },
  };
