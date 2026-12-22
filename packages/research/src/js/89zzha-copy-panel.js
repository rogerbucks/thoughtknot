/* Comparing a linked copy with its original (spec/49), word by word, and the list of every copy. */

/* the words of two texts in order, as [kind, words] runs: '' in both, '-' only before, '+' only now */
var CP_TOKEN = /\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu;
function cpWords(a, b) {
  var x = String(a || '').match(CP_TOKEN) || [],
    y = String(b || '').match(CP_TOKEN) || [],
    out = [],
    add = function (k, w) {
      var l = out[out.length - 1];
      if (l && l[0] === k) l[1] += w;
      else out.push([k, w]);
    },
    s0 = 0,
    e0 = 0;
  while (s0 < x.length && s0 < y.length && x[s0] === y[s0]) s0++;
  while (e0 < x.length - s0 && e0 < y.length - s0 && x[x.length - 1 - e0] === y[y.length - 1 - e0]) e0++;
  var p = x.slice(s0, x.length - e0),
    q = y.slice(s0, y.length - e0),
    W = q.length + 1,
    i,
    j;
  if (s0) add('', x.slice(0, s0).join(''));
  /* two long texts with little in common read better whole than as scraps */
  if (p.length * q.length > 1e6) {
    add('-', p.join(''));
    add('+', q.join(''));
  } else {
    var L = new Uint32Array((p.length + 1) * W);
    for (i = p.length - 1; i >= 0; i--)
      for (j = q.length - 1; j >= 0; j--)
        L[i * W + j] = p[i] === q[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
    for (i = j = 0; i < p.length || j < q.length;) {
      if (i < p.length && j < q.length && p[i] === q[j]) {
        add('', p[i++]);
        j++;
      } else if (i < p.length && (j >= q.length || L[(i + 1) * W + j] >= L[i * W + j + 1])) add('-', p[i++]);
      else add('+', q[j++]);
    }
  }
  if (e0) add('', x.slice(x.length - e0).join(''));
  return out;
}
/* a value in words, for the panel */
function cpText(v) {
  if (v == null) return '';
  if (Array.isArray(v))
    return v
      .map(function (b) {
        return b && typeof b === 'object' ? b.text || cpText(b.e ? (elmOf(b.e) || {}).text : b.f) : String(b);
      })
      .join('\n');
  return typeof v === 'object' ? '' : String(v);
}
function cpFieldName(k, o) {
  var g = /^(f|props)\.(.*)$/.exec(k);
  if (!g) return CP.names[k] || k;
  var fd =
    g[1] === 'f' &&
    extraFields(o.kind).find(function (x) {
      return x.id === g[2];
    });
  return fd ? fd.label : g[2];
}
function cpDiffRow(k, st) {
  var a = st.was[k],
    b = st.is[k],
    whole = k === 'pic' || (a && a.tooLong) || (b && b.tooLong),
    clash = st.mine.indexOf(k) >= 0;
  return h(
    'section',
    { class: 'cp-field', 'data-field': k },
    h('h3', { text: cpFieldName(k, st.copy) }),
    whole
      ? h('p', { text: 'The original has a new version of this.' })
      : h(
          'p',
          { class: 'cp-diff' },
          cpWords(cpText(a), cpText(b)).map(function (r) {
            return r[0]
              ? h(
                  r[0] === '-' ? 'del' : 'ins',
                  null,
                  h('span', { class: 'sr-only', text: r[0] === '-' ? ' Removed: ' : ' Added: ' }),
                  r[1],
                )
              : r[1];
          }),
        ),
    clash
      ? h('p', { class: 'small' }, h('b', { text: 'Yours: ' }), cpText(cpVals(st.copy)[k]) || 'your own version')
      : null,
  );
}
var CP_ABOUT = {
  step: 'Both say the same.',
  mine: 'You changed this copy. The original has not changed.',
  changed: 'The original changed. This copy has not.',
  both: 'Both changed. Taking the change replaces your words only where the original changed.',
  gone: 'The original was deleted. This copy is safe.',
};
function cpPanel(id) {
  var r = cpOf(id),
    st = cpState(r);
  if (!st) return toast('That copy is gone.');
  var act = function (label, run, cls) {
      return btn(
        label,
        guard(function () {
          return run().then(function () {
            dlg.close();
          });
        }),
        cls,
      );
    },
    news = st.theirs.length > 0,
    may = canChange(cpSpace(st.copy)),
    why = news ? reuseWhy(st.of.topic, st.copy.topic) : '';
  modal(
    CP_SAY[st.state],
    h(
      'div',
      { class: 'cp-panel' },
      h('p', { text: CP_ABOUT[st.state] }),
      st.of
        ? h('p', {
            class: 'small mute',
            text: 'Original: "' + trunc(cpTitle(st.of), 80) + '", ' + cpWhere(st.of) + '.',
          })
        : null,
      st.theirs.map(function (k) {
        return cpDiffRow(k, st);
      }),
      why ? h('p', { class: 'small', text: why }) : null,
      h(
        'div',
        { class: 'acts' },
        news && may && !why
          ? act(
              'Take the change',
              function () {
                return cpTake([id]);
              },
              'primary',
            )
          : null,
        news && may
          ? act('Keep mine', function () {
              return cpKeepMine(id);
            })
          : null,
        st.of
          ? btn('Open the original', function () {
              cpGo(st.of);
            })
          : null,
        may
          ? act('Make it separate', function () {
              return cpPart(id);
            })
          : null,
      ),
    ),
  );
}

/* ---------- every copy ---------- */
var CP_ORDER = ['both', 'changed', 'gone', 'mine', 'step'];
function cpList(recs, title) {
  var rows = recs
      .map(function (r) {
        return { id: r.copy.id, st: cpState(r) };
      })
      .filter(function (x) {
        return x.st;
      })
      .sort(function (a, b) {
        return CP_ORDER.indexOf(a.st.state) - CP_ORDER.indexOf(b.st.state);
      }),
    /* only copies nobody edited, so one press never replaces anyone's words */
    ready = rows.filter(function (x) {
      return x.st.state === 'changed' && !reuseWhy(x.st.of.topic, x.st.copy.topic);
    });
  modal(
    title,
    h(
      'div',
      { class: 'cp-panel' },
      ready.length > 1
        ? btn(
            'Update ' + ready.length + ' copies',
            guard(function () {
              return cpTake(
                ready.map(function (x) {
                  return x.id;
                }),
              ).then(function () {
                dlg.close();
              });
            }),
            'primary',
          )
        : null,
      rows.length
        ? h(
            'ul',
            { class: 'cp-list' },
            rows.map(function (x) {
              return h(
                'li',
                { 'data-id': x.id },
                h('b', { text: trunc(cpTitle(x.st.copy), 80) }),
                h('span', { class: 'small mute', text: CP_SAY[x.st.state] + ', ' + cpWhere(x.st.copy) }),
                h(
                  'span',
                  { class: 'acts' },
                  btn('Compare', function () {
                    cpPanel(x.id);
                  }),
                  btn('Open', function () {
                    cpGo(x.st.copy);
                  }),
                ),
              );
            }),
          )
        : h('p', {
            class: 'mute',
            text: 'None yet. Pick a note, then More actions, then "Use it somewhere else".',
          }),
    ),
  );
}
(function () {
  var cmds0 = uiCommands;
  uiCommands = function () {
    var out = cmds0.apply(this, arguments);
    if (T)
      out.push({
        label: 'Linked copies',
        hint: 'Workspace',
        icon: 'copylink',
        run: function () {
          /* copies kept here, and copies elsewhere of what is here */
          cpList(
            arr(S.cps).filter(function (r) {
              var a = cpRec(r.copy.id),
                b = cpRec(r.of.id);
              return (a && a.topic === T.id) || (a && b && b.topic === T.id);
            }),
            'Linked copies',
          );
        },
      });
    return out;
  };
})();

/* the mock runtime's scenarios reach the reads and the changes */
if (window.__calls && window.__store)
  window.__copies = {
    state: function (id) {
      var st = cpState(cpOf(id));
      return (
        st &&
        [st.state]
          .concat(st.theirs.length ? 'theirs ' + st.theirs : [], st.mine.length ? 'mine ' + st.mine : [])
          .join(', ')
      );
    },
    put: function (ids, page, how) {
      return cpPut(smPickRecs(ids, uiBoard().c), recNow('pages', page), how);
    },
    words: cpWords,
    ask: function (ids) {
      cpDialog(ids, uiBoard().c);
    },
    panel: cpPanel,
    take: cpTake,
    part: cpPart,
    list: cpList,
    shared: function () {
      return topicDocs(T.id).filter(function (x) {
        return x.c === 'copies';
      }).length;
    },
  };
