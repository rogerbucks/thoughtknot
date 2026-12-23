/* ---------- what shows a step is done (spec/24) ----------
   A step of a method in use keeps its evidence as words, and as the things picked from the workspace: items, sources,
   notes and answered questions. They are kept in step.refs as 'item:<id>', 'source:<id>', 'note:<id>' or
   'question:<id>', so a new name shows here too. A deleted one stays, and says so. */
var STEP_REFS = 20;
function cleanRefs(list) {
  return arr(list)
    .filter(function (x, i, all) {
      return /^(item|source|note|question):.+/.test(str(x)) && all.indexOf(x) === i;
    })
    .slice(0, STEP_REFS);
}
function evRec(ref) {
  var m = /^(\w+):(.+)$/.exec(ref),
    is = function (o) {
      return o.id === m[2];
    };
  if (m[1] === 'item') return itemById(m[2]);
  if (m[1] === 'source') return SR.find(is);
  if (m[1] === 'question') return Q.find(is);
  return EL.find(function (e) {
    return is(e) && e.type === 'note';
  });
}
function evName(ref) {
  var o = evRec(ref),
    k = ref.split(':')[0];
  if (!o) return 'A deleted ' + k;
  return k === 'item' ? nameCode(o) : k === 'source' ? o.title || o.url : trunc(o.text, 80);
}
function evNames(s) {
  return cleanRefs(s.refs).map(evName);
}
function evOpen(ref) {
  var k = ref.split(':')[0],
    id = ref.slice(k.length + 1);
  if (dlg.open) dlg.close();
  if (k === 'question' || k === 'source') return go('research');
  openTarget(id);
}
function evSet(u, s, fn) {
  return updUse(u.id, function (x) {
    x.steps.forEach(function (y) {
      if (y.id !== s.id) return;
      y.refs = cleanRefs(fn(cleanRefs(y.refs)));
      y.by = 'you';
    });
    return x;
  });
}
function evNow(u, s) {
  var use = usesHere().find(function (x) {
    return x.id === u.id;
  });
  return cleanRefs(
    (
      (use || u).steps.find(function (y) {
        return y.id === s.id;
      }) || s
    ).refs,
  );
}
function evDrop(u, s, ref) {
  var name = evName(ref),
    at = evNow(u, s).indexOf(ref);
  return evSet(u, s, function (list) {
    return list.filter(function (x) {
      return x !== ref;
    });
  }).then(function () {
    toastUndo(trunc(name, 60) + ' is no longer evidence.', function () {
      return evSet(u, s, function (list) {
        list.splice(at, 0, ref);
        return list;
      });
    });
  });
}
/* the picked things of one step, each a way to it, and the button to pick more */
function evCell(u, s, i) {
  return h(
    'div',
    { class: 'ev-cell' },
    cleanRefs(s.refs).map(function (ref) {
      var name = evName(ref);
      return h(
        'span',
        { class: 'ev-chip', 'data-ref': ref },
        evRec(ref)
          ? h('button', {
              type: 'button',
              class: 'ev-go',
              text: name,
              onclick: function () {
                evOpen(ref);
              },
            })
          : h('span', { class: 'mute', text: name }),
        h('button', {
          type: 'button',
          class: 'ev-x',
          'aria-label': 'Remove ' + name + ' as evidence',
          text: '\u00d7',
          onclick: guard(function () {
            return evDrop(u, s, ref);
          }),
        }),
      );
    }),
    h('button', {
      type: 'button',
      class: 'btn small ghost',
      'aria-label': 'Pick evidence for step ' + (i + 1),
      text: 'Pick evidence',
      onclick: function () {
        evPick(u, s);
      },
    }),
  );
}

/* ---------- the list to pick from ---------- */
/* everything that can be evidence, in the shape the graph's search reads (89zne); a step's own part proves nothing */
function evPool(not) {
  var one = function (k, o, full, text, where) {
    return {
      ref: k + ':' + o.id,
      e: { id: o.id, full: str(full), name: trunc(full, 90), text: str(text) },
      where: where,
    };
  };
  return I.filter(function (i) {
    return i.id !== not;
  })
    .map(function (i) {
      return one(
        'item',
        i,
        nameCode(i),
        i.definition || i.note,
        kindName(i.kind).replace(/^./, function (x) {
          return x.toUpperCase();
        }),
      );
    })
    .concat(
      SR.map(function (x) {
        return one('source', x, x.title || x.url, x.url, 'Source' + (x.owner ? ', ' + x.owner : ''));
      }),
      EL.filter(function (e) {
        return e.type === 'note' && str(e.text).trim();
      }).map(function (e) {
        return one('note', e, noteText(e), e.text, 'Note');
      }),
      Q.filter(function (q) {
        return q.state === 'answered';
      }).map(function (q) {
        return one('question', q, q.text, (q.result || {}).finding, 'Finding');
      }),
    );
}
/* what a person sees first: what is picked, then what shares the step's rarer words, then everything else */
function evRows(pool, s, picked, q) {
  if (q) return { rows: grHits(pool, q), near: 0 };
  var on = pool.filter(function (o) {
      return picked.indexOf(o.ref) >= 0;
    }),
    left = pool.filter(function (o) {
      return picked.indexOf(o.ref) < 0;
    }),
    by = {},
    near;
  left.forEach(function (o) {
    by[o.e.id] = o;
  });
  near = grLikely(left, { full: s.text, text: s.evidence }).map(function (r) {
    return Object.assign({}, by[r.e.id], { why: r.why });
  });
  var got = {};
  near.forEach(function (o) {
    got[o.ref] = 1;
  });
  return {
    rows: on.concat(
      near,
      left.filter(function (o) {
        return !got[o.ref];
      }),
    ),
    near: near.length,
  };
}
/* A press adds a thing at once, and a second press takes it off. The list stays open, as a step often has several. */
function evPick(u, s) {
  var pool = evPool(s.part),
    first = evNow(u, s),
    list = h('div', { class: 'gr-found' }),
    said = h('p', { class: 'small mute', role: 'status' }),
    input = h('input', { type: 'search', autocomplete: 'off', placeholder: 'Type to find an item, source or note' }),
    row = function (o) {
      var b = h(
        'button',
        {
          type: 'button',
          class: 'gr-go ev-row',
          'data-ref': o.ref,
          'aria-pressed': evNow(u, s).indexOf(o.ref) >= 0 ? 'true' : 'false',
          onclick: guard(function () {
            var had = evNow(u, s).indexOf(o.ref) >= 0;
            if (!had && evNow(u, s).length >= STEP_REFS)
              throw new Error('A step can have at most ' + STEP_REFS + ' picked things.');
            return evSet(u, s, function (l) {
              return had
                ? l.filter(function (x) {
                    return x !== o.ref;
                  })
                : l.concat(o.ref);
            }).then(function () {
              b.setAttribute('aria-pressed', had ? 'false' : 'true');
              said.textContent = (had ? 'Taken off: ' : 'Added: ') + o.e.name;
            });
          }),
        },
        h('b', { text: o.e.name }),
        h('span', { class: 'small mute', text: o.where + (o.why ? '. ' + o.why : '') }),
      );
      return h('li', null, b);
    },
    show = function () {
      var q = input.value.trim(),
        r = evRows(pool, s, first, q);
      said.textContent = q
        ? r.rows.length
          ? nOf(r.rows.length, 'match', 'matches')
          : 'Nothing matches. Try fewer letters or another word.'
        : (r.near ? nOf(r.near, 'likely match', 'likely matches') + ' first, of ' : '') +
          nOf(r.rows.length, 'thing', 'things') +
          ' here';
      list.replaceChildren(grLazy(h('ul', { class: 'gr-list' }), r.rows, row));
      list.scrollTop = 0;
    },
    box = h(
      'div',
      { class: 'ev-pick', id: 'evdlg' },
      h('p', { text: s.text }),
      h('label', null, h('b', { text: 'What shows this is done' }), input),
      said,
      list,
    );
  if (!pool.length) said.textContent = 'There are no items, sources or notes yet.';
  input.addEventListener('input', show);
  grFindKeys(box, input, list);
  modal('Pick evidence', box);
  if (pool.length) show();
  input.focus();
}

/* ---------- Claude ---------- */
/* a thing by its name, code, id or web address; a name that fits two things is refused */
function evNamed(name) {
  var q = str(name).trim(),
    low = q.toLowerCase(),
    pool = evPool().filter(function (o) {
      var r = evRec(o.ref);
      return [o.ref, o.e.id, o.e.full, r.name, r.code, r.url, r.title].concat(akaList(r.aka)).some(function (x) {
        return str(x).trim().toLowerCase() === low;
      });
    });
  if (!q || !pool.length) throw new Error('Nothing here is called "' + q + '". Name an item, a source or a note id.');
  if (pool.length > 1)
    throw new Error(
      '"' +
        q +
        '" fits more than one thing. Name one of these: ' +
        pool
          .map(function (o) {
            return o.ref;
          })
          .join(', ') +
        '.',
    );
  return pool[0].ref;
}
