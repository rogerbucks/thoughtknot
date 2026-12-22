/* ---------- Matrix view, part 4: typing values (spec/38) ----------
   Things that lack one of the two values are listed under the picture, with the reason. One that can have
   the value opens a small form to set it. When no thing has both values, the view offers pairs that work. */
var MX_LIST = 12;
/* the things that share one dot */
function mxPileList(pile, A) {
  modal(
    nOf(pile.length, 'thing', 'things') + ' at this spot',
    h(
      'ul',
      { class: 'mx-list' },
      pile.map(function (p) {
        return h('li', null, mxName(p.r, A));
      }),
    ),
  );
}
function mxName(r, A) {
  return h('button', {
    type: 'button',
    class: 'linkbtn mx-name',
    'data-id': r.ref.id,
    text: r.title,
    onclick: function () {
      mxEdit(r, A);
    },
  });
}
/* type the two values of one thing */
function mxEdit(r, A) {
  var fds = [A.X, A.Y].filter(function (fd) {
    return mxTakes(r, fd);
  });
  openForm(
    trunc(r.title, 50),
    fds.map(function (fd, i) {
      var v = fd.get(r),
        opts = mxChoices(r, fd);
      return opts
        ? {
            id: 'v' + i,
            label: fd.label,
            type: 'select',
            options: (fd.key.indexOf('own:') ? [['', 'No value']] : []).concat(opts),
            value: mxSaid(v),
          }
        : { id: 'v' + i, label: fd.label, type: mxIsNum(fd) ? 'number' : 'text', value: mxSaid(v) };
    }),
    'Save',
    function (v) {
      var ch = fds
        .map(function (fd, i) {
          return { row: r, role: fd.key, src: fd.key, value: mxRead(fd, v['v' + i]), was: fd.get(r) };
        })
        .filter(function (c) {
          return String(c.value) !== String(c.was);
        });
      if (ch.length) return setRoles(ch, 'Values of "' + trunc(r.title, 40) + '" changed');
    },
  );
}
function mxIsNum(fd) {
  return fd.type === 'number' || fd.type === 'percent';
}
function mxChoices(r, fd) {
  if (fd.type === 'bool') return ['Yes', 'No'];
  return fd.kinds ? (fd.levels ? fd.kinds[r.rec.kind] : null) : fd.levels;
}
function mxRead(fd, t) {
  if (t === '') return '';
  if (fd.type === 'bool') return t === 'Yes';
  if (!mxIsNum(fd)) return fd.levels || fd.key.indexOf('own:') === 0 ? t : propVal(t);
  var n = Number(t);
  if (isNaN(n)) throw new Error(fd.label + ' must be a number.');
  if (fd.type === 'percent' && (n < 0 || n > 100)) throw new Error(fd.label + ' must be 0 to 100.');
  return n;
}
/* ---------- what is not on the matrix, and why ---------- */
function mxTray(rows, A, key) {
  var can = [],
    not = [];
  rows.forEach(function (r) {
    if (mxAt(r, A.X) != null && mxAt(r, A.Y) != null) return;
    (mxTakes(r, A.X) && mxTakes(r, A.Y) ? can : not).push(r);
  });
  if (!can.length && !not.length) return null;
  var kinds = {};
  not.forEach(function (r) {
    (kinds[r.kind] = kinds[r.kind] || []).push(r);
  });
  return h(
    'section',
    { class: 'mx-tray', 'aria-label': 'Not on the matrix' },
    h('h3', { text: 'Not on the matrix: ' + nOf(can.length + not.length, 'thing', 'things') }),
    can.length
      ? h(
          'div',
          { class: 'mx-can' },
          h('p', {
            class: 'small',
            text: 'No value yet for ' + A.X.label + ' or ' + A.Y.label + '. Select one to set it.',
          }),
          mxNames(can, A, key),
        )
      : null,
    Object.keys(kinds).map(function (k) {
      return mxNot(k, kinds[k], A);
    }),
  );
}
function mxNames(list, A, key) {
  var all = S.mxAll === key,
    shown = all ? list : list.slice(0, MX_LIST);
  return h(
    'div',
    { class: 'mx-names' },
    shown.map(function (r) {
      return mxName(r, A);
    }),
    list.length > shown.length
      ? btn('Show all ' + list.length, function () {
          S.mxAll = key;
          render();
        })
      : null,
  );
}
/* a kind that has no such field: say which, and keep the names one press away */
function mxNot(kind, list, A) {
  var lacks = [A.X, A.Y].filter(function (fd) {
    return !mxTakes(list[0], fd);
  });
  return h(
    'details',
    { class: 'mx-not', 'data-kind': kind },
    h('summary', {
      text:
        mxKind(kind) +
        ' (' +
        list.length +
        '): no ' +
        lacks
          .map(function (fd) {
            return fd.label;
          })
          .join(' or ') +
        ' field',
    }),
    h(
      'ul',
      null,
      list.map(function (r) {
        return h('li', { text: r.title });
      }),
    ),
  );
}
function mxKind(kind) {
  var k = topicModel(T).kinds.find(function (x) {
    return x && x.id === kind;
  });
  return (k && k.label) || kind.charAt(0).toUpperCase() + kind.slice(1);
}
/* no thing has both values: say so, and offer pairs that do show something */
function mxNone(axes, A, rows, key) {
  var tries = [];
  [
    [A.X, 'y'],
    [A.Y, 'x'],
  ].forEach(function (a) {
    axes
      .filter(function (b) {
        return b !== a[0] && mxShare(rows, a[0], b) >= 2;
      })
      .slice(0, 2)
      .forEach(function (b) {
        tries.push(a[1] === 'y' ? { x: a[0], y: b } : { x: b, y: a[0] });
      });
  });
  return h(
    'div',
    { class: 'tl-wrap mx-none' },
    h('p', { text: 'Nothing here has both ' + A.X.label + ' and ' + A.Y.label + ', so there is nothing to place.' }),
    tries.length ? h('p', { class: 'small', text: 'These pairs do have things to show:' }) : null,
    h(
      'div',
      { class: 'mx-names' },
      tries.map(function (o) {
        return btn(o.x.label + ' and ' + o.y.label, function () {
          setViewRecipe(key, 'matrix', { x: o.x.key, y: o.y.key });
        });
      }),
    ),
  );
}
/* a chosen field that nothing has a value for any more */
function mxLost(rows, axes, rc) {
  var gone = [rc.x, rc.y].filter(function (k) {
    return k && !mxByKey(axes, k);
  });
  if (!gone.length) return null;
  return h('p', {
    class: 'xwarn mx-lost',
    text:
      'Nothing here has a value for ' +
      gone
        .map(function (k) {
          var f = mxTyped(rows).find(function (x) {
            return 'f:' + x.id === k;
          });
          return f ? f.label : k.replace(/^\w+:/, '');
        })
        .join(' or ') +
      ' now, so another field is shown.',
  });
}
