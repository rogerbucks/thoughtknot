/* The Discussions view (spec/45): one list, its filters, and the ways in. */
var DS = { closed: false, page: '', who: '', tag: '', age: '' };
var DS_AGES = [
  ['', 'Any time'],
  ['new', 'Active in the last 7 days'],
  ['week', 'Quiet for a week'],
  ['month', 'Quiet for a month'],
];
var DS_DAY = 86400000;

function dsAgeOk(t) {
  var days = (now() - (t.last.createdAt || 0)) / DS_DAY;
  return DS.age === 'new' ? days < 7 : DS.age === 'week' ? days >= 7 : DS.age === 'month' ? days >= 30 : true;
}
/* everything the list shows and filters on, read once for each drawing */
function dsRows() {
  var where = brWhere();
  return dsThreads().map(function (t) {
    var at = dsAt(t, where);
    return {
      t: t,
      at: at,
      tags: dsTags(t),
      who: t.list.map(cmWho).filter(function (n, i, a) {
        return a.indexOf(n) === i;
      }),
      me: t.open.some(function (x) {
        return S.me && x.uid !== S.me && (x.mentions || []).indexOf(S.me) >= 0;
      }),
    };
  });
}
function dsFits(r) {
  return (
    !r.t.open.length === DS.closed &&
    (!DS.page || (DS.page === '-' ? !r.at.pages.length : r.at.pages.indexOf(DS.page) >= 0)) &&
    (!DS.who || (DS.who === '@' ? r.me : r.who.indexOf(DS.who.slice(2)) >= 0)) &&
    (!DS.tag || r.tags.indexOf(DS.tag) >= 0) &&
    dsAgeOk(r.t)
  );
}
function dsSelect(k, label, options) {
  /* a choice that no thread has any more is dropped, so it never hides the list */
  if (
    !options.some(function (o) {
      return o[0] === DS[k];
    })
  )
    DS[k] = '';
  var sel = h(
    'select',
    { id: 'dsF' + k, 'aria-label': label },
    options.map(function (o) {
      return h('option', { value: o[0], text: o[1] });
    }),
  );
  sel.value = DS[k];
  sel.addEventListener('change', function () {
    DS[k] = sel.value;
    draw();
    var next = document.getElementById('dsF' + k);
    if (next) next.focus();
  });
  return sel;
}
function dsFilters(rows) {
  var uniq = function (get) {
    return rows
      .reduce(function (a, r) {
        return a.concat(get(r));
      }, [])
      .filter(function (x, i, a) {
        return a.indexOf(x) === i;
      });
  };
  var pages = uniq(function (r) {
    return r.at.pages;
  });
  return h(
    'div',
    { class: 'ds-filters', role: 'group', 'aria-label': 'Filter the discussions' },
    dsSelect(
      'page',
      'Page',
      [['', 'All pages']].concat(
        pageOrder()
          .filter(function (p) {
            return pages.indexOf(p.id) >= 0;
          })
          .map(function (p) {
            return [p.id, p.name];
          }),
        [['-', 'Not on a page']],
      ),
    ),
    dsSelect(
      'who',
      'Person',
      [
        ['', 'Anyone'],
        ['@', 'Mentions me'],
      ].concat(
        uniq(function (r) {
          return r.who;
        })
          .sort()
          .map(function (n) {
            return ['n:' + n, n];
          }),
      ),
    ),
    dsSelect(
      'tag',
      'Tag',
      [['', 'Any tag']].concat(
        uniq(function (r) {
          return r.tags;
        })
          .sort()
          .map(function (g) {
            return [g, '#' + g];
          }),
      ),
    ),
    dsSelect('age', 'Last comment', DS_AGES),
  );
}
function dsRow(r) {
  var t = r.t,
    n = t.list.length,
    out = t.list.filter(function (x) {
      return x.outcome;
    });
  return h(
    'li',
    { class: 'ds-row', 'data-ds': t.key },
    h(
      'button',
      {
        type: 'button',
        class: 'ds-go',
        onclick: function () {
          dsGo(t);
        },
      },
      h('b', { text: cmTitle(t.root) }),
      h('span', { class: 'ds-mute', text: dsWhere(t, r.at) }),
      h('span', { text: cmWho(t.last) + ': ' + trunc(mdPlain(t.last.text), 160) }),
      h('span', {
        class: 'ds-mute',
        text: [n === 1 ? '1 comment' : n + ' comments', uiWhen(t.last.createdAt || 0)]
          .concat(
            r.me ? 'mentions you' : [],
            r.tags.map(function (g) {
              return '#' + g;
            }),
          )
          .join(' \u00b7 '),
      }),
    ),
    out.length ? dsOutcome(out[out.length - 1]) : null,
    /* a talk opens as a thread either way, so it needs no second button */
    t.talk
      ? null
      : tbtn('Read it here', 'quiet', function () {
          dsRead(t);
        }),
  );
}
function dsView() {
  if (!T) return noTopic();
  var rows = dsRows(),
    filters = dsFilters(rows),
    shown = rows.filter(dsFits),
    open = rows.filter(function (r) {
      return r.t.open.length;
    }).length,
    on = DS.page || DS.who || DS.tag || DS.age;
  var seg = function (label, closed) {
    return h('button', {
      type: 'button',
      class: 'btn small',
      'aria-pressed': DS.closed === closed ? 'true' : 'false',
      text: label,
      onclick: function () {
        DS.closed = closed;
        draw();
      },
    });
  };
  return h(
    'div',
    { class: 'stack ds' },
    sec(
      'Discussions',
      h(
        'div',
        { class: 'row', role: 'group', 'aria-label': 'Open or closed' },
        seg('Open (' + open + ')', false),
        seg('Closed (' + (rows.length - open) + ')', true),
      ),
      rows.length ? filters : null,
      on
        ? h(
            'p',
            { class: 'row small', role: 'status' },
            'Showing ' + shown.length + ' of ' + (DS.closed ? rows.length - open : open),
            btn('Clear filters', function () {
              Object.assign(DS, { page: '', who: '', tag: '', age: '' });
              draw();
            }),
          )
        : null,
      shown.length
        ? h('ul', { class: 'ds-list' }, shown.map(dsRow))
        : h('p', {
            class: 'empty',
            text: on
              ? 'Nothing matches these filters.'
              : DS.closed
                ? 'Nothing closed yet.'
                : 'No open discussions. Comment on a note, an item or a page to start one, or press Discuss on a choice.',
          }),
    ),
  );
}
regView('discussions', {
  label: 'Discussions',
  badge: function () {
    return T ? forYou().length : 0;
  },
});
VIEWS.discussions = dsView;

/* ---------- the ways in: the rail, the phone menu, "For you" and Search ---------- */
(function () {
  var rail0 = uiRail;
  uiRail = function () {
    var r = rail0.apply(this, arguments),
      rail = document.getElementById('tkRail');
    if (!rail || !T) return r;
    var b = ibtn({
      icon: 'comment',
      label: 'Discussions',
      cls: 'tk-railbtn',
      badge: forYou().length,
      data: { ds: '1' },
      onclick: function () {
        go('discussions');
      },
    });
    if (S.view === 'discussions') b.setAttribute('aria-current', 'page');
    rail.lastElementChild.before(b);
    return r;
  };
  var menu0 = uiMenu;
  uiMenu = function () {
    var r = menu0.apply(this, arguments),
      d = document.getElementById('tkSheet'),
      browse = T && document.getElementById('tkMenuBrowse');
    if (browse)
      browse.after(
        h(
          'button',
          {
            type: 'button',
            class: 'tk-sheetitem',
            id: 'tkMenuDiscuss',
            'aria-current': S.view === 'discussions' ? 'page' : null,
            onclick: function () {
              d.close();
              go('discussions');
            },
          },
          icon('comment', 20),
          h('span', { text: 'Discussions' }),
          forYou().length ? h('span', { class: 'tk-badge', text: String(forYou().length) }) : null,
        ),
      );
    return r;
  };
  var open0 = sqOpen;
  sqOpen = function (r) {
    if (r.kind !== 'comment' || r.topic !== S.topicId) return open0.apply(this, arguments);
    dsGoTo(r.id);
  };
})();
