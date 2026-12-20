/* ---------- navigator ---------- */
function navMatch(q, t) {
  return (
    !q ||
    String(t || '')
      .toLowerCase()
      .indexOf(q) >= 0
  );
}
function pageText(p) {
  return [p.name]
    .concat(
      (p.containers || []).map(function (cid) {
        var c = cById(cid);
        if (!c) return '';
        var E = elemsOf(c);
        return (
          c.name +
          ' ' +
          E.items
            .map(function (i) {
              return i.name + ' ' + (i.code || '');
            })
            .join(' ') +
          ' ' +
          E.notes
            .map(function (n) {
              return n.text;
            })
            .join(' ')
        );
      }),
    )
    .join(' ');
}
function openPage(id) {
  S.page = id;
  go('pages');
}
function openEl(id) {
  var n = EL.find(function (e) {
    return e.id === id;
  });
  var cid = n ? n.container || 'main' : 'main';
  S.sel = id;
  if (cid === 'main') {
    go('map');
    return;
  }
  var ps = pagesShowing(cid);
  if (ps.length) openPage(ps[0].id);
  else go('containers');
}
function navResults(q) {
  q = (q || '').trim().toLowerCase();
  var out = h('div', { class: 'stack' });
  var pgs = PG.filter(function (p) {
    return navMatch(q, pageText(p));
  });
  var pub = pgs.filter(function (p) {
    return !/^\./.test(p.name);
  });
  var cs = allCs().filter(function (c) {
    return (
      navMatch(q, c.name) ||
      (q &&
        elemsOf(c).notes.some(function (n) {
          return navMatch(q, n.text);
        }))
    );
  });
  var els = I.filter(function (i) {
    return navMatch(q, i.name + ' ' + (i.code || '') + ' ' + (i.note || ''));
  })
    .map(function (i) {
      return { id: i.id, label: nameCode(i), kind: 'item', st: i.status };
    })
    .concat(
      EL.filter(function (e) {
        return e.type === 'note' && navMatch(q, e.text);
      }).map(function (n) {
        return { id: n.id, label: trunc(n.text, 80), kind: 'note in ' + cName(n.container || 'main') };
      }),
    );
  var link = function (text, fn) {
    return h('a', {
      href: '#',
      onclick: function (e) {
        e.preventDefault();
        fn();
      },
      text: text,
    });
  };
  out.append(
    forYouSec() || '',
    sec(
      'Workspaces (' + S.topics.length + ')',
      h(
        'ul',
        { class: 'navl' },
        S.topics
          .filter(function (t) {
            return navMatch(q, t.name) || !q || t.id === S.topicId;
          })
          .map(function (t) {
            return h(
              'li',
              null,
              t.id === S.topicId
                ? h('b', { text: '\u25cf ' + t.name })
                : link(t.name, function () {
                    S.topicId = t.id;
                    save();
                    render();
                  }),
            );
          }),
      ),
    ),
    sec(
      'Pages (' + pgs.length + ')',
      pgs.length
        ? h(
            'ul',
            { class: 'navl' },
            pgs.map(function (p) {
              var depth = 0,
                x = p;
              while (x && x.parent && depth < 6) {
                x = PG.find(function (y) {
                  return y.id === x.parent;
                });
                depth++;
              }
              return h(
                'li',
                { style: 'padding-left:' + depth * 14 + 'px' },
                link(p.name, function () {
                  openPage(p.id);
                }),
                /^\./.test(p.name) ? h('span', { class: 'mute small', text: '  internal' }) : null,
              );
            }),
          )
        : h('p', { class: 'empty', text: 'No pages match.' }),
    ),
    sec(
      'Publishable pages (' + pub.length + ')',
      pub.length
        ? h(
            'ul',
            { class: 'navl' },
            pub.map(function (p) {
              return h(
                'li',
                null,
                link(p.name, function () {
                  openPage(p.id);
                }),
              );
            }),
          )
        : h('p', { class: 'empty', text: 'None.' }),
    ),
    sec(
      'Containers (' + cs.length + ')',
      cs.length
        ? h(
            'ul',
            { class: 'navl' },
            cs.map(function (c) {
              var ps = pagesShowing(c.id);
              return h(
                'li',
                null,
                link(c.name, function () {
                  if (c.id === 'main') go('map');
                  else if (ps.length) openPage(ps[0].id);
                  else go('containers');
                }),
                h('span', {
                  class: 'mute small',
                  text:
                    '  ' +
                    (VIEWKINDS[c.kind] || c.kind) +
                    (ps.length
                      ? ' \u00b7 on ' +
                        ps
                          .map(function (p) {
                            return p.name;
                          })
                          .join(', ')
                      : ''),
                }),
              );
            }),
          )
        : h('p', { class: 'empty', text: 'None match.' }),
    ),
    sec(
      'Elements (' + els.length + ')',
      els.length
        ? h(
            'ul',
            { class: 'navl' },
            els.slice(0, 200).map(function (e) {
              return h(
                'li',
                null,
                link(e.label, function () {
                  openEl(e.id);
                }),
                ' ',
                e.st ? pill(e.st) : h('span', { class: 'mute small', text: e.kind }),
              );
            }),
          )
        : h('p', { class: 'empty', text: 'None match.' }),
    ),
    q ? otherWs(q, link) : '',
  );
  return out;
}
VIEWS.nav = function () {
  if (!T) return noTopic();
  var res = h('div', null, navResults(S.navq));
  var inp = h('input', {
    id: 'navq',
    type: 'search',
    placeholder: 'Filter: type a word to focus on matching pages, containers and elements',
    value: S.navq || '',
    'aria-label': 'Filter',
  });
  inp.addEventListener('input', function () {
    S.navq = inp.value;
    res.replaceChildren(navResults(S.navq));
  });
  return h(
    'div',
    { class: 'stack' },
    sec(
      'Navigator',
      h('p', {
        class: 'sowhat',
        text: 'Everything in one place: workspaces, pages, publishable pages, containers and elements. Type to focus on a set, for example every page that mentions a word.',
      }),
      inp,
    ),
    res,
  );
};
function forYouSec() {
  var fy = forYou();
  if (!fy.length) return null;
  return sec(
    'For you (' + fy.length + ')',
    h(
      'ul',
      { class: 'navl' },
      fy.map(function (x) {
        return h(
          'li',
          null,
          h('a', {
            href: '#',
            onclick: function (e) {
              e.preventDefault();
              openTarget(x.target);
            },
            text: whoName(x.uid) + ' on ' + cmLabel(x.target),
          }),
          h('div', { class: 'small mute', text: trunc(x.text, 120) }),
        );
      }),
    ),
  );
}
function openTarget(id) {
  if (itemById(id)) {
    S.sel = id;
    go('map');
    return;
  }
  openEl(id);
}
function tName(id) {
  var t = S.topics.find(function (x) {
    return x.id === id;
  });
  return t ? t.name : '?';
}
function otherWs(q, link) {
  var oth = function (a) {
    return a.filter(function (o) {
      return o.topic && o.topic !== S.topicId;
    });
  };
  var hits = oth(S.items)
    .filter(function (i) {
      return navMatch(q, i.name + ' ' + (i.code || '') + ' ' + (i.note || ''));
    })
    .map(function (i) {
      return { t: i.topic, label: i.name + (i.code ? ' (' + i.code + ')' : ''), kind: 'item', id: i.id };
    })
    .concat(
      oth(S.els)
        .filter(function (e) {
          return e.type === 'note' && navMatch(q, e.text);
        })
        .map(function (n) {
          return { t: n.topic, label: trunc(n.text, 80), kind: 'note', id: n.id };
        }),
    )
    .concat(
      oth(S.pgs)
        .filter(function (p) {
          return navMatch(q, p.name);
        })
        .map(function (p) {
          return { t: p.topic, label: p.name, kind: 'page', id: p.id };
        }),
    )
    .concat(
      oth(S.qs)
        .filter(function (x) {
          return navMatch(q, x.text);
        })
        .map(function (x) {
          return { t: x.topic, label: trunc(x.text, 80), kind: 'question', id: x.id };
        }),
    );
  return sec(
    'Other workspaces (' + hits.length + ')',
    hits.length
      ? h(
          'ul',
          { class: 'navl' },
          hits.slice(0, 200).map(function (x) {
            return h(
              'li',
              null,
              link(x.label, function () {
                S.topicId = x.t;
                save();
                pick();
                if (x.kind === 'page') openPage(x.id);
                else if (x.kind === 'question') go('research');
                else openTarget(x.id);
              }),
              h('span', { class: 'mute small', text: '  ' + x.kind + ' in ' + tName(x.t) }),
            );
          }),
        )
      : h('p', { class: 'empty', text: 'No matches in other workspaces.' }),
  );
}
function focusDim(o) {
  var q = ((S.focusOn && S.navq) || '').trim().toLowerCase();
  if (!q || !o) return false;
  return !navMatch(q, (o.name || '') + ' ' + (o.code || '') + ' ' + (o.text || '') + ' ' + (o.label || ''));
}
