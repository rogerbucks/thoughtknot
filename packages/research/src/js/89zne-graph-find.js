/* ---------- Graph, finding the element to link to (spec/44) ----------
   Link to opens a search over the whole workspace, not a long list. Before a person types, it offers a few likely
   matches and says why. One press links, whichever page the other element is on. */

/* everything this element is linked to already, on any page */
function grTied(id) {
  var m = {};
  var tie = function (a, b) {
    if (a === id) m[b] = 1;
    if (b === id) m[a] = 1;
  };
  R.forEach(function (r) {
    tie(r.from, r.to);
  });
  EL.forEach(function (e) {
    if (e.type === 'link') tie(e.from, e.to);
    else if (e.type === 'note')
      (e.itemIds || (e.itemId ? [e.itemId] : [])).forEach(function (x) {
        tie(e.id, x);
      });
  });
  return m;
}
/* what this element can be linked to: this page first, then other pages, then items on no page. The tag filter does not
   hide anything here. */
function grPool(M, e) {
  var tied = grTied(e.id),
    seen = {},
    out = [];
  var take = function (x, where) {
    if (seen[x.id] || tied[x.id] || !grLinks2(e, x)) return;
    seen[x.id] = 1;
    out.push({ e: x, where: where });
  };
  tvAll(pageContents, null, [M.pg.id]).els.forEach(function (x) {
    take(x, M.by[M.G.of[x.id]] ? M.by[M.G.of[x.id]].name : 'This page');
  });
  PG.forEach(function (pg) {
    if (pg.id !== M.pg.id)
      tvAll(pageContents, null, [pg.id]).els.forEach(function (x) {
        take(x, pg.name + ' page');
      });
  });
  I.forEach(function (i) {
    take(
      { id: i.id, coll: 'items', full: i.name, name: grShort(i.name), text: i.definition || '', rec: i },
      'On no page',
    );
  });
  return out;
}
/* Likely matches share words that few other elements use. The rarer the word, the more it counts. */
function grLikely(pool, e) {
  var bag = function (x) {
      return words({ name: x.full, definition: x.text });
    },
    mine = bag(e),
    times = {},
    max = Math.max(3, pool.length / 12);
  var rows = pool.map(function (o) {
    var w = bag(o.e);
    w.forEach(function (t) {
      times[t] = (times[t] || 0) + 1;
    });
    return { o: o, w: w };
  });
  return rows
    .map(function (r) {
      var same = r.w
        .filter(function (t) {
          return mine.indexOf(t) >= 0 && times[t] <= max;
        })
        .sort(function (a, b) {
          return times[a] - times[b];
        });
      return {
        e: r.o.e,
        where: r.o.where,
        why: same.length ? 'Both mention ' + same.slice(0, 2).join(' and ') : '',
        n: same.reduce(function (n, t) {
          return n + 1 / times[t];
        }, 0),
      };
    })
    .filter(function (r) {
      return r.n > 0;
    })
    .sort(function (a, b) {
      return b.n - a.n;
    });
}
/* A long list holds everything. The next rows are added as the end comes into sight, so nothing waits behind a button. */
function grLazy(ul, rows, row) {
  var n = 0,
    more = function () {
      rows.slice(n, (n += 40)).forEach(function (o) {
        ul.append(row(o));
      });
      if (n < rows.length && typeof IntersectionObserver === 'function')
        new IntersectionObserver(function (seen, me) {
          if (!seen[seen.length - 1].isIntersecting) return;
          me.disconnect();
          more();
        }).observe(ul.lastChild);
      else if (n < rows.length) more();
    };
  more();
  return ul;
}
/* every word typed must be in the name, the text or the place; a match in the name comes first */
function grHits(pool, q) {
  var ws = q.toLowerCase().split(/\s+/).filter(Boolean),
    named = function (o) {
      return o.e.full.toLowerCase().indexOf(ws[0]) >= 0 ? 0 : 1;
    };
  return pool
    .filter(function (o) {
      var t = (o.e.full + ' ' + o.e.text + ' ' + o.where).toLowerCase();
      return ws.every(function (w) {
        return t.indexOf(w) >= 0;
      });
    })
    .map(function (o, i) {
      return { o: o, i: i, n: named(o) };
    })
    .sort(function (a, b) {
      return a.n - b.n || a.i - b.i;
    })
    .map(function (r) {
      return r.o;
    });
}
/* start or stop looking for the other element */
function grAim(st, id) {
  st.aim = id;
  st.q = '';
  st.only = false;
  st.made = st.edit = '';
  st.say = null;
}
function grFindFocus(v) {
  var i = v.card.querySelector('.gr-to input');
  if (i) i.focus({ preventScroll: true });
}
function grFindKeys(box, input, list) {
  box.addEventListener('keydown', function (ev) {
    var all = [].slice.call(list.querySelectorAll('button')),
      n = all.indexOf(document.activeElement);
    if (!all.length || (ev.target !== input && n < 0)) return;
    if (ev.key === 'ArrowDown') all[Math.min(all.length - 1, n + 1)].focus();
    else if (ev.key === 'ArrowUp') (n > 0 ? all[n - 1] : input).focus();
    else if (ev.key === 'Enter' && ev.target === input && input.value.trim()) all[0].click();
    else return;
    ev.preventDefault();
  });
}
function grLinkTo(v, e) {
  var st = v.M.st,
    pool = grPool(v.M, e),
    tie = linkedIds(),
    list = h('div', { class: 'gr-found' }),
    said = h('p', { class: 'small mute', role: 'status' }),
    row = function (o) {
      return h(
        'li',
        null,
        h(
          'button',
          {
            type: 'button',
            class: 'gr-go',
            onclick: function () {
              grLink(v, e, o.e);
            },
          },
          h('b', { text: o.e.name }),
          h('span', { class: 'small mute', text: o.where + (o.why ? '. ' + o.why : '') }),
        ),
      );
    },
    show = function () {
      var q = st.q.trim(),
        from = pool.filter(function (o) {
          return !st.only || !(tie[o.e.id] || (o.e.coll === 'boardels' && Object.keys(grTied(o.e.id)).length));
        }),
        near = q ? [] : grLikely(from, e),
        rows = q
          ? grHits(from, q)
          : near.concat(
              from.filter(function (o) {
                return !near.some(function (x) {
                  return x.e === o.e;
                });
              }),
            ),
        say = q
          ? rows.length
            ? nOf(rows.length, 'match', 'matches')
            : 'Nothing matches. Try fewer letters or another word.'
          : st.only
            ? nOf(rows.length, 'element', 'elements') + ' not connected yet'
            : (near.length ? nOf(near.length, 'likely match', 'likely matches') + ' first, of ' : '') +
              nOf(rows.length, 'element', 'elements');
      said.textContent = say;
      list.replaceChildren(grLazy(h('ul', { class: 'gr-list' }), rows, row));
      list.scrollTop = 0;
    },
    input = h('input', {
      type: 'search',
      autocomplete: 'off',
      placeholder: 'Type to find any element',
      oninput: function () {
        st.q = input.value;
        show();
      },
    }),
    only = h('button', {
      type: 'button',
      class: 'btn small',
      'aria-pressed': st.only ? 'true' : 'false',
      text: 'Only elements not connected yet',
      onclick: function () {
        st.only = !st.only;
        only.setAttribute('aria-pressed', st.only ? 'true' : 'false');
        show();
      },
    }),
    box = h('div', { class: 'gr-to' }, h('label', null, h('b', { text: 'Link to' }), input), only, said, list);
  input.value = st.q;
  show();
  box.append(h('p', { class: 'small mute', text: 'Or press an element on the map.' }));
  grFindKeys(box, input, list);
  return grHold(v, box);
}
