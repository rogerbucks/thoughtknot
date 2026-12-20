/* ---------- side bar: always-on tree, minimap, orientation ---------- */
/* Three screen modes, each with its own remembered state (open or mini):
   wide   landscape, 1100px and up: tree docked on the left, pushes the page
   narrow landscape under 1100px: slim rail with the current location; opens as a drawer
   port   portrait under 1100px: bar at the bottom with the current location; opens as a sheet
   The tree is never fully hidden: minimised it still shows where you are. */
var SIDE_DEF = { wide: 'open', narrow: 'mini', port: 'mini' },
  SIDE_BIG = 40;
function sideMode() {
  var w = window.innerWidth,
    hh = window.innerHeight;
  return w >= 1100 ? 'wide' : hh > w ? 'port' : 'narrow';
}
function sidePinned() {
  return typeof userSet === 'function' ? !!userSet('pinNav') : false;
}
function sidePref(m) {
  if (sidePinned()) return 'open';
  var v = null;
  try {
    v = localStorage.getItem('rb.side.' + m);
    if (!v && m === 'wide' && localStorage.getItem('rb.side') === '0') v = 'mini';
  } catch (e) {}
  return v === 'open' || v === 'mini' ? v : SIDE_DEF[m];
}
function sideOpen() {
  return document.body.classList.contains('side-on');
}
function sideApply() {
  var m = sideMode(),
    b = document.body,
    on = sidePref(m) === 'open';
  b.classList.toggle('nav-port', m === 'port');
  b.classList.toggle('nav-land', m !== 'port');
  b.classList.toggle('nav-narrow', m === 'narrow');
  b.classList.toggle('side-on', on);
  b.classList.toggle('side-pin', on && sidePinned());
  b.classList.toggle('side-mini', !on);
  S.sideMode = m;
  var tg = $('#sideToggle');
  if (tg) tg.setAttribute('aria-expanded', on ? 'true' : 'false');
  var pb = $('#sidepin');
  if (pb) {
    var pn = sidePinned();
    pb.textContent = pn ? 'Unpin' : 'Pin';
    pb.setAttribute('aria-pressed', pn ? 'true' : 'false');
    pb.title = pn
      ? 'Unpin: let the navigator close when you click away'
      : 'Pin open: keep the navigator docked beside the page';
  }
}
function initSide() {
  var side = $('#side');
  if (!side || side.dataset.ready) return;
  side.dataset.ready = '1';
  var q = h('input', {
    id: 'sideq',
    type: 'search',
    placeholder: 'Filter pages, containers, elements',
    'aria-label': 'Filter',
  });
  q.addEventListener('input', function () {
    S.navq = q.value;
    drawSide();
    if (S.focusOn || S.view === 'nav') render();
  });
  var fo = h('input', { type: 'checkbox', id: 'sidefocus' });
  fo.addEventListener('change', function () {
    S.focusOn = fo.checked;
    render();
  });
  var crumb = h('button', {
    id: 'sidecrumb',
    type: 'button',
    class: 'sidecrumb',
    'aria-label': 'You are here. Open the tree',
    onclick: function () {
      toggleSide(true);
    },
  });
  side.append(
    crumb,
    h(
      'div',
      { class: 'sidefull' },
      h(
        'div',
        { class: 'sidehead' },
        h('b', { text: 'Navigator' }),
        h(
          'span',
          null,
          h('button', {
            class: 'linkbtn small',
            type: 'button',
            id: 'sidepin',
            'aria-pressed': 'false',
            onclick: function () {
              pinSide(!sidePinned());
            },
            text: 'Pin',
          }),
          ' ',
          h('button', {
            class: 'linkbtn small',
            type: 'button',
            id: 'sidemin',
            onclick: function () {
              toggleSide(false);
            },
            text: 'Minimise',
          }),
        ),
      ),
      q,
      h('label', { class: 'small' }, fo, ' Focus: dim what does not match'),
      h('div', { id: 'sidebody' }),
    ),
  );
  var tg = $('#sideToggle');
  if (tg)
    tg.addEventListener('click', function () {
      toggleSide(!sideOpen());
    });
  var last = sideMode();
  window.addEventListener('resize', function () {
    var m = sideMode();
    if (m !== last) {
      last = m;
      sideApply();
      drawSide();
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && sideOpen() && !sidePinned() && S.sideMode !== 'wide' && !(dlg && dlg.open))
      toggleSide(false);
  });
  document.addEventListener('pointerdown', function (e) {
    if (!sideOpen() || sidePinned() || S.sideMode === 'wide' || (dlg && dlg.open)) return;
    var t = e.target;
    if (t.closest && (t.closest('#side') || t.closest('#sideToggle'))) return;
    toggleSide(false);
  });
  sideApply();
}
function toggleSide(on) {
  if (!on && sidePinned()) {
    pinSide(false);
  }
  try {
    localStorage.setItem('rb.side.' + sideMode(), on ? 'open' : 'mini');
  } catch (e) {}
  sideApply();
  drawSide();
}
/* where you are now, as a list of names: workspace, then page path or view, then the selected element */
function sideHere() {
  if (!T) return ['No workspace yet'];
  var out = [T.name],
    lab = {
      overview: 'Overview',
      nav: 'Navigator',
      map: 'Board',
      pages: 'Pages',
      containers: 'Containers',
      data: 'Master data',
      research: 'Research',
      claude: 'Ask Claude',
      review: 'Review',
      plan: '.Plan',
      rules: '.Rules',
      how: 'How it works',
      settings: 'Settings',
    };
  if (S.view === 'pages' && S.page) {
    var chain = [],
      p = PG.find(function (x) {
        return x.id === S.page;
      }),
      n = 0;
    while (p && n < 8) {
      chain.unshift(p.name);
      p = p.parent
        ? PG.find(function (x) {
            return x.id === p.parent;
          })
        : null;
      n++;
    }
    out = out.concat(chain.length ? chain : ['Pages']);
  } else out.push(lab[S.view] || S.view);
  if (S.sel && (S.view === 'map' || S.view === 'pages')) {
    var it =
      I.find(function (i) {
        return i.id === S.sel;
      }) ||
      EL.find(function (e) {
        return e.id === S.sel;
      });
    if (it) out.push(trunc(it.name || it.text || it.label || '', 40));
  }
  return out;
}
function drawCrumb() {
  var c = $('#sidecrumb');
  if (!c) return;
  var here = sideHere();
  c.title = 'You are here: ' + here.join(' \u203a ');
  c.replaceChildren(
    h('span', { class: 'sideic', 'aria-hidden': 'true', text: S.sideMode === 'port' ? '\u25b4' : '\u2630' }),
    h(
      'span',
      { class: 'crumbtxt' },
      here.map(function (x, i) {
        return h('span', { class: i === here.length - 1 ? 'here' : null, text: (i ? ' \u203a ' : '') + x });
      }),
    ),
  );
}
function drawSide() {
  initSide();
  sideApply();
  drawCrumb();
  var body = $('#sidebody');
  if (!body || !sideOpen()) return;
  var q = $('#sideq');
  if (q && document.activeElement !== q) q.value = S.navq || '';
  var fo = $('#sidefocus');
  if (fo) fo.checked = !!S.focusOn;
  if (!T) {
    body.replaceChildren(h('p', { class: 'mute small', text: 'Make a topic to start.' }));
    return;
  }
  var nq = (S.navq || '').trim().toLowerCase(),
    open = S.treeOpen || (S.treeOpen = {}),
    rows = 0,
    hereEl = null;
  var closeAfter = function () {
    if (S.sideMode !== 'wide') toggleSide(false);
  };
  var link = function (t, fn, cur) {
    var a = h('a', {
      href: '#',
      class: cur ? 'here' : null,
      'aria-current': cur ? 'location' : null,
      onclick: function (e) {
        e.preventDefault();
        fn();
        closeAfter();
      },
      text: t,
    });
    if (cur) hereEl = a;
    return a;
  };
  /* one tree row: caret (when it has children), link, note; children shown when open */
  var node = function (key, label, fn, cur, note, kids, onPath) {
    rows++;
    kids = (kids || []).filter(Boolean);
    var isOpen = nq ? true : open[key] != null ? open[key] : onPath || !S.sideBig;
    var caret = kids.length
      ? h('button', {
          type: 'button',
          class: 'caret',
          'aria-expanded': isOpen ? 'true' : 'false',
          'aria-label': (isOpen ? 'Collapse ' : 'Expand ') + label,
          onclick: function () {
            open[key] = !isOpen;
            drawSide();
          },
          text: isOpen ? '\u25be' : '\u25b8',
        })
      : h('span', { class: 'caret nc' });
    return h(
      'li',
      null,
      h(
        'div',
        { class: 'trow' },
        caret,
        link(label, fn, cur),
        note ? h('span', { class: 'small mute', text: ' ' + note }) : null,
      ),
      kids.length && isOpen ? h('ul', null, kids) : null,
    );
  };
  var pathIds = {};
  if (S.view === 'pages' && S.page) {
    var pp = PG.find(function (x) {
        return x.id === S.page;
      }),
      n = 0;
    while (pp && n < 8) {
      pathIds[pp.id] = 1;
      pp = pp.parent
        ? PG.find(function (x) {
            return x.id === pp.parent;
          })
        : null;
      n++;
    }
  }
  var cname = function (id, tid) {
    if (id === 'main') return 'Main board';
    var c = S.cns.find(function (x) {
      return x.id === id && x.topic === tid;
    });
    return c ? c.name : null;
  };
  var pageKids = function (list, tid, pid, d) {
    return list
      .filter(function (p) {
        return (p.parent || '') === (pid || '');
      })
      .sort(function (a, b) {
        return (a.at || 0) - (b.at || 0);
      })
      .map(function (p) {
        var sub = d < 6 ? pageKids(list, tid, p.id, d + 1) : [];
        var mine = tid === S.topicId;
        var cs = (p.containers || []).map(function (cid) {
          var nm = cname(cid, tid);
          if (!nm) return null;
          if (nq && !navMatch(nq, nm) && !navMatch(nq, p.name)) return null;
          rows++;
          return h(
            'li',
            null,
            h(
              'div',
              { class: 'trow' },
              h('span', { class: 'caret nc' }),
              link(nm, function () {
                if (tid !== S.topicId) {
                  S.topicId = tid;
                  save();
                  pick();
                }
                if (cid === 'main') go('map');
                else openPage(p.id);
              }),
              h('span', { class: 'small mute', text: ' container' }),
            ),
          );
        });
        var hit = mine ? navMatch(nq, pageText(p)) : navMatch(nq, p.name);
        if (!hit && !sub.length) return null;
        return node(
          'p:' + p.id,
          p.name,
          function () {
            if (tid !== S.topicId) {
              S.topicId = tid;
              save();
              pick();
            }
            openPage(p.id);
          },
          mine && S.view === 'pages' && S.page === p.id,
          /^\./.test(p.name) ? 'internal' : null,
          sub.concat(cs),
          !!pathIds[p.id],
        );
      })
      .filter(Boolean);
  };
  var ws = S.topics.slice().sort(function (a, b) {
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
  var build = function () {
    rows = 0;
    hereEl = null;
    return ws
      .map(function (t) {
        var cur = t.id === S.topicId,
          pgs = cur
            ? PG
            : S.pgs.filter(function (p) {
                return p.topic === t.id;
              });
        var pk = pageKids(pgs, t.id, '', 0);
        var kids = [];
        if (cur) {
          kids.push(
            node(
              'b:' + t.id,
              'Board',
              function () {
                go('map');
              },
              S.view === 'map',
              null,
              null,
              S.view === 'map',
            ),
          );
          if (pk.length || !nq)
            kids.push(
              node(
                'pg:' + t.id,
                'Pages',
                function () {
                  go('pages');
                },
                S.view === 'pages' && !S.page,
                pgs.length === 1 ? '1 page' : pgs.length ? pgs.length + ' pages' : 'none yet',
                pk,
                S.view === 'pages',
              ),
            );
          var loose = allCs().filter(function (c) {
            return (
              c.id !== 'main' &&
              !pagesShowing(c.id).length &&
              (navMatch(nq, c.name) ||
                (nq &&
                  c.kind !== 'kanban' &&
                  elemsOf(c).items.some(function (i) {
                    return navMatch(nq, i.name);
                  })))
            );
          });
          if (loose.length || (!nq && CN.length))
            kids.push(
              node(
                'cs:' + t.id,
                'Containers',
                function () {
                  go('containers');
                },
                S.view === 'containers',
                loose.length ? loose.length + ' not on a page' : null,
                loose.map(function (c) {
                  return node(
                    'c:' + c.id,
                    c.name,
                    function () {
                      go('containers');
                    },
                    false,
                    VIEWKINDS[c.kind] || c.kind,
                  );
                }),
                S.view === 'containers',
              ),
            );
        } else kids = pk;
        if (nq && !cur && !pk.length && !navMatch(nq, t.name)) return null;
        return node(
          'w:' + t.id,
          t.name,
          function () {
            if (!cur) {
              S.topicId = t.id;
              save();
              render();
            }
          },
          cur && !kids.length,
          cur ? 'current' : null,
          kids,
          cur,
        );
      })
      .filter(Boolean);
  };
  /* auto-minimise big trees: when everything open would pass SIDE_BIG rows, only the branch you are on stays open */
  S.sideBig = false;
  var tree = build();
  if (!nq && rows > SIDE_BIG) {
    S.sideBig = true;
    tree = build();
  }
  var nEl = nq
    ? I.filter(function (i) {
        return navMatch(nq, i.name + ' ' + (i.code || ''));
      }).length +
      EL.filter(function (e) {
        return e.type === 'note' && navMatch(nq, e.text);
      }).length
    : 0;
  var mm = null;
  try {
    var bx = boardBoxes(MAIN);
    if (bx.length) {
      var W =
          Math.max.apply(
            null,
            bx.map(function (b) {
              return b.x + b.w;
            }),
          ) + 20,
        Hh =
          Math.max.apply(
            null,
            bx.map(function (b) {
              return b.y + b.h;
            }),
          ) + 20;
      mm = s(
        'svg',
        {
          class: 'mm sidemm',
          viewBox: '0 0 ' + W + ' ' + Hh,
          width: '100%',
          height: Math.min(S.sideMode === 'port' ? 110 : 160, Math.round((232 * Hh) / W)),
          role: 'img',
          'aria-label': 'Minimap of the Board. Click to jump there.',
        },
        s('rect', { x: 0, y: 0, width: W, height: Hh, class: 'mmbg' }),
        bx.map(function (b) {
          var st = b.kind === 'note' ? 'note' : { official: 'ok', 'my link': 'link' }[b.o.status] || 'todo';
          return s('rect', {
            class: 'mmb ' + st + (focusDim(b.o) ? ' dim' : ''),
            x: b.x,
            y: b.y,
            width: b.w,
            height: b.h,
            rx: 6,
          });
        }),
      );
      mm.addEventListener('click', function (e) {
        var p = svgPt(mm, e);
        S.fit = false;
        go('map');
        closeAfter();
        setTimeout(function () {
          var w = document.querySelector('#view .boardwrap');
          if (w) w.scrollTo({ left: Math.max(0, p.x - w.clientWidth / 2), top: Math.max(0, p.y - w.clientHeight / 2) });
        }, 120);
      });
    }
  } catch (e) {}
  body.replaceChildren.apply(
    body,
    [
      h('h4', { text: 'Workspaces' }),
      tree.length
        ? h('ul', { class: 'navl tree stree' }, tree)
        : h('p', { class: 'small mute', text: 'Nothing matches.' }),
      S.sideBig && !nq
        ? h('p', {
            class: 'small mute',
            text: 'Large tree: only the branch you are on is open. Use the arrows to open more.',
          })
        : null,
      h('h4', { text: 'Board minimap' }),
      mm ? h('div', null, mm) : h('p', { class: 'small mute', text: 'Nothing on the Board yet.' }),
      nq
        ? h(
            'p',
            { class: 'small' },
            link(nEl + ' matching elements: open in Navigator', function () {
              go('nav');
            }),
          )
        : null,
    ].filter(Boolean),
  );
  if (hereEl && S.sideHereKey !== sideHere().join('|')) {
    S.sideHereKey = sideHere().join('|');
    try {
      hereEl.scrollIntoView({ block: 'nearest' });
    } catch (e) {}
  }
}
/* pinned: docked and kept open on every screen; a person setting, so it follows them (see 38-settings) */
function pinSide(on) {
  if (typeof saveUser !== 'function') return;
  saveUser({ pinNav: on }).catch(handleErr);
  try {
    localStorage.setItem('rb.side.' + sideMode(), 'open');
  } catch (e) {}
  sideApply();
  drawSide();
  toast(on ? 'Navigator pinned open.' : 'Navigator unpinned.');
}
