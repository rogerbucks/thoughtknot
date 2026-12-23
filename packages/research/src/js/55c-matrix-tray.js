/* ---------- Matrix view, part 4: typing values (spec/38) ----------
   Things that lack one of the two values are listed under the picture, with the reason. One that can have
   the value opens a small form to set it. When no thing has both values, the view offers pairs that work. */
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
  mxEditFields(
    r,
    [A.X, A.Y].filter(function (fd) {
      return mxTakes(r, fd);
    }),
  );
}
function mxEditFields(r, fds) {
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
function mxTray(rows, A, key, scope) {
  var can = [],
    not = [];
  rows.forEach(function (r) {
    if (mxAt(r, A.X) != null && mxAt(r, A.Y) != null) return;
    (mxTakes(r, A.X) && mxTakes(r, A.Y) ? can : not).push(r);
  });
  if (!can.length && !not.length && rows.length) return null;
  var kinds = {};
  not.forEach(function (r) {
    (kinds[r.kind] = kinds[r.kind] || []).push(r);
  });
  return h(
    'aside',
    { class: 'mx-tray pl-wait', 'aria-label': 'Not on the matrix' },
    h('h3', {
      text: 'Not on the matrix' + (rows.length ? ': ' + nOf(can.length + not.length, 'thing', 'things') : ' yet'),
    }),
    can.length
      ? h(
          'div',
          { class: 'mx-can' },
          h('p', {
            class: 'small',
            text: 'No ' + A.X.label + ' or ' + A.Y.label + ' yet. Drag one into place, or press it to type the values.',
          }),
          plChips({
            key: 'matrix:' + key,
            title: 'Not on the matrix',
            rows: can,
            cls: 'mx-name',
            does: 'Type its values.',
            open: function (r) {
              mxEdit(r, A);
            },
            over: mxOver(A),
            drop: mxDropped,
          }),
        )
      : null,
    Object.keys(kinds).map(function (k) {
      return mxNot(k, kinds[k], A);
    }),
    plAdd(scope),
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
/* no thing has both values: offer pairs that do show something */
function mxNone(axes, A, rows, key) {
  var tries = [];
  [
    [A.X, 'y'],
    [A.Y, 'x'],
  ].forEach(function (a) {
    axes
      .filter(function (b) {
        return b.key !== a[0].key && mxShare(rows, a[0], b) >= 2;
      })
      .slice(0, 2)
      .forEach(function (b) {
        tries.push(a[1] === 'y' ? { x: a[0], y: b } : { x: b, y: a[0] });
      });
  });
  if (!tries.length) return null;
  return h(
    'div',
    { class: 'mx-none' },
    h('p', {
      text: 'Nothing here has both ' + A.X.label + ' and ' + A.Y.label + ' yet. These pairs have things to show:',
    }),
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
