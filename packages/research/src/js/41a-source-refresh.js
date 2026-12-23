/* ---------- refreshing a data source (spec/07) ----------
 Refresh runs a source again and brings in what is new or changed, always as not checked. Each person can also turn on an
 automatic refresh for a source. It is off until then, and it runs only while that person has the workspace open.
 An automatic refresh is careful, because nobody is watching it:
 - It adds what is new. It never changes a record that a person confirmed or edited, and the row says that it waits.
 - It never brings back a record that a person deleted or undid.
 - Claude words the same page a little differently each time. So for a web page or an app it only adds.
 - With nothing new it writes nothing at all. */
var FEEDA = { every: 60000, busy: {}, desk: null, ticking: false };
var FEEDA_WAYS = [
  ['0', 'Off'],
  ['15', 'Every 15 minutes'],
  ['60', 'Every hour'],
  ['1440', 'Every day'],
];
/* what this device last saw of a source: {at, say, got}. A refresh with no news is kept only here. */
function feedaKey(id) {
  return 'rb.feedAuto.' + id;
}
function feedaSeen(id) {
  try {
    return JSON.parse(localStorage.getItem(feedaKey(id)) || '{}') || {};
  } catch (e) {
    return {};
  }
}
function feedaSave(id, f) {
  try {
    localStorage.setItem(feedaKey(id), JSON.stringify(Object.assign(feedaSeen(id), f)));
  } catch (e) {
    /* with no storage it checks again later, which does no harm */
  }
}
/* the person's own choice for one source, in minutes. 0 is off. */
function feedaMins(fd) {
  return +(userSet('feedAuto') || {})[fd.id] || 0;
}
function feedaSet(fd, mins) {
  var all = Object.assign({}, userSet('feedAuto') || {});
  if (mins) all[fd.id] = mins;
  else delete all[fd.id];
  return saveUser({ feedAuto: all });
}

/* ---------- what an automatic refresh leaves alone (41 asks these) ---------- */
function feedaMayChange(fd, old) {
  return fd.type === 'obsidian' && old.status === 'not checked' && !!old.ext.rev && old.ext.rev === old.rev;
}
function feedaGone(fd, ref) {
  var k = hashOf(ref);
  return (fd.got || []).concat(feedaSeen(fd.id).got || []).indexOf(k) >= 0;
}
/* every address that ever came in from this source */
function feedaGot(fd, recs) {
  var out = (fd.got || []).slice();
  recs.forEach(function (r) {
    var k = hashOf(r.ref);
    if (out.indexOf(k) < 0) out.push(k);
  });
  return out;
}

/* ---------- a vault on this device ----------
 The desktop app can read the vault folder set for sync (81a) with no picker. It must be the same vault. */
function feedaVault(fd) {
  var base = vfPath(),
    v = (fd.config || {}).vault;
  return base && v && base.split('/').pop() === v ? base : '';
}
function feedaDesk() {
  return vfDesk().then(
    function (D) {
      var P = D && D.fs && D.permissions;
      return P && P.state
        ? Promise.resolve(P.state('full-access')).then(function (st) {
            return st === 'granted' ? D : null;
          })
        : null;
    },
    function () {
      return null;
    },
  );
}
/* its notes, shaped as the folder picker gives them */
function feedaFiles(D, fd) {
  var base = feedaVault(fd),
    vault = base.split('/').pop(),
    only = ((fd.filters || {}).folders || [])
      .map(function (f) {
        return f.replace(/^\/|\/$/g, '');
      })
      .filter(function (f) {
        return f && f.split('/').indexOf('..') < 0;
      }),
    walk = function (dirs) {
      return Promise.all(
        dirs.map(function (d) {
          return vfWalk(D.fs, base, d);
        }),
      );
    },
    all = only.length
      ? walk(only)
      : D.fs.readdir(base).then(function (es) {
          var here = es.filter(function (e) {
            return e.isFile && /\.md$/i.test(e.name);
          });
          return Promise.all([
            Promise.all(
              here.map(function (e) {
                return D.fs.readFile(base + '/' + e.name, 'utf8').then(function (t) {
                  return { rel: e.name, text: t };
                });
              }),
            ),
            walk(
              es
                .filter(function (e) {
                  return e.isDirectory && !e.isSymbolicLink && e.name[0] !== '.';
                })
                .map(function (e) {
                  return e.name;
                }),
            ).then(function (ls) {
              return [].concat.apply([], ls);
            }),
          ]);
        });
  return all.then(function (ls) {
    return [].concat.apply([], ls).map(function (f) {
      return {
        name: f.rel.split('/').pop(),
        webkitRelativePath: vault + '/' + f.rel,
        text: function () {
          return Promise.resolve(f.text);
        },
      };
    });
  });
}

/* ---------- running ---------- */
/* can it run with no question to the person? */
function feedaCan(fd) {
  return fd.type === 'obsidian' ? !!(FEEDA.desk && feedaVault(fd)) : !!S.sample;
}
var runFeedBeforeRefresh = runFeed;
runFeed = function (fd) {
  if (fd.type !== 'obsidian' || !feedaCan(fd)) return runFeedBeforeRefresh.apply(this, arguments);
  return feedaFiles(FEEDA.desk, fd).then(function (files) {
    return importNotes(fd, files);
  });
};
function feedaRun(fd) {
  if (FEEDA.busy[fd.id]) return Promise.resolve();
  FEEDA.busy[fd.id] = 1;
  render();
  return Promise.resolve()
    .then(function () {
      return runFeed(fd);
    })
    .finally(function () {
      delete FEEDA.busy[fd.id];
      render();
    });
}
function feedaAll(list) {
  return list.reduce(function (p, fd) {
    return p.then(function () {
      return feedaRun(fd);
    });
  }, Promise.resolve());
}
function feedaDue(fd) {
  var m = feedaMins(fd),
    last = Math.max(fd.lastRun || 0, feedaSeen(fd.id).at || 0);
  return !!m && !!fd.lastRun && !FEEDA.busy[fd.id] && feedaCan(fd) && now() - last >= m * 60000;
}
/* one automatic refresh. A second window of the same person leaves it to the first. */
function feedaAuto(fd) {
  var run = function () {
    var copy = Object.assign({}, fd, { auto: { say: '' } });
    return feedaRun(copy).then(
      function () {
        feedaSave(fd.id, { at: now(), say: copy.auto.say, got: copy.auto.got || feedaSeen(fd.id).got });
      },
      function (e) {
        feedaSave(fd.id, { at: now(), say: 'The automatic refresh did not work: ' + ((e && e.message) || e) });
      },
    );
  };
  if (!navigator.locks) return run();
  return navigator.locks.request(feedaKey(fd.id), { ifAvailable: true }, function (l) {
    return l && feedaDue(fd) ? run() : null;
  });
}
function feedaTick() {
  if (FEEDA.ticking || !T || !canChange(T) || document.hidden || dlg.open || S.dragging) return Promise.resolve();
  FEEDA.ticking = true;
  var tid = T.id;
  return feedaLook()
    .then(function () {
      return feedsHere()
        .filter(feedaDue)
        .reduce(function (p, fd) {
          return p.then(function () {
            return T && T.id === tid ? feedaAuto(fd) : null;
          });
        }, Promise.resolve());
    })
    .finally(function () {
      FEEDA.ticking = false;
      if (S.view === 'feeds') render();
    });
}
/* can this window read the vault folder? Asked again each time, because the answer can change. */
function feedaLook() {
  if (!vfPath()) {
    FEEDA.desk = null;
    return Promise.resolve();
  }
  return feedaDesk().then(function (D) {
    var was = !!FEEDA.desk;
    FEEDA.desk = D;
    if (was !== !!D && S.view === 'feeds') render();
  });
}
setInterval(function () {
  feedaTick().catch(function () {});
}, FEEDA.every);

/* ---------- the row of a source ---------- */
function feedaBtn(fd) {
  var busy = !!FEEDA.busy[fd.id],
    b = btn(
      busy
        ? 'Refreshing\u2026'
        : fd.type === 'obsidian' && !feedaCan(fd)
          ? 'Choose folder and import'
          : fd.lastRun
            ? 'Refresh'
            : 'Run',
      guard(function () {
        return feedaRun(fd);
      }),
      'primary',
    );
  b.disabled = busy;
  return b;
}
function feedaPick(fd) {
  if (!fd.lastRun || !canChange(T)) return null;
  if (fd.type === 'obsidian' && !feedaCan(fd))
    return h('div', {
      class: 'small mute',
      text: 'It can refresh by itself in the desktop app, when this vault is the folder set for sync below.',
    });
  var mins = feedaMins(fd),
    say = feedaSeen(fd.id),
    sel = h(
      'select',
      { 'aria-label': 'Automatic refresh of ' + fd.name },
      FEEDA_WAYS.map(function (w) {
        return h('option', { value: w[0], text: w[1], selected: +w[0] === mins || null });
      }),
    );
  sel.addEventListener('change', function () {
    feedaSet(fd, +sel.value).then(render, handleErr);
  });
  return h(
    'div',
    { class: 'feedauto' },
    h('label', { class: 'small' }, 'Automatic refresh ', sel),
    mins
      ? h('div', {
          class: 'small mute',
          text: 'While you have this workspace open.' + (fd.type === 'obsidian' ? '' : ' Each one uses Claude.'),
        })
      : null,
    mins && say.at && say.say
      ? h('div', { class: 'small mute', text: new Date(say.at).toLocaleString() + ': ' + say.say })
      : null,
  );
}
function feedaAllBtn(list) {
  var can = list.filter(function (fd) {
    return fd.lastRun && feedaCan(fd);
  });
  return can.length > 1
    ? btn(
        'Refresh all ' + can.length,
        guard(function () {
          return feedaAll(can);
        }),
      )
    : null;
}
var feedsBeforeRefresh = VIEWS.feeds;
VIEWS.feeds = function () {
  if (FEEDA.looked !== vfPath()) {
    FEEDA.looked = vfPath();
    feedaLook().catch(function () {});
  }
  return feedsBeforeRefresh.apply(this, arguments);
};
if (window.__calls && window.__store) window.__feeda = { tick: feedaTick };
