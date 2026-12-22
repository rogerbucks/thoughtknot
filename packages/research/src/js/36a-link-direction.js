/* ---------- which way a link points (spec/02) ----------
   A relation and a canvas link hold one optional field, arrow: 'none', 'to' or 'both'. No arrow means nobody has said.
   A link that should point the other way swaps its two ends, so "from, label, to" always reads the right way round. */
var ARROWS = ['none', 'to', 'both'];

function linkArrow(l) {
  return l && ARROWS.indexOf(l.arrow) >= 0 ? l.arrow : '';
}
/* where a drawing puts its arrow heads. A link nobody has set keeps the one at its end, as before. */
function linkHeads(l) {
  var a = linkArrow(l);
  return { from: a === 'both', to: a !== 'none' };
}
function linkSign(l) {
  return { none: '\u2014', both: '\u2194' }[linkArrow(l)] || '\u2192';
}
/* The change that makes a link point as asked: 'none', 'from', 'to', 'both', or '' for not stated. An official link
   that says something else goes back to being the person's own. */
function linkTurn(l, want) {
  if (want === 'from') return Object.assign({ from: l.to, to: l.from, arrow: 'to' }, linkLoosen(l));
  want = ARROWS.indexOf(want) >= 0 ? want : '';
  return want === linkArrow(l) ? {} : Object.assign({ arrow: want }, linkLoosen(l));
}
function linkLoosen(l) {
  return l.status === 'official' ? { status: 'my link' } : {};
}
/* a direction changed in a form can be taken back: both ends and the direction return in one write */
function linkTurned(c, was, change) {
  if (!('arrow' in change)) return;
  toastUndo('Direction changed.', function () {
    return patch(
      c,
      was.id,
      Object.assign({ from: was.from, to: was.to, arrow: linkArrow(was) }, was.status ? { status: was.status } : {}),
    );
  });
}
/* the choice in a form, with the two ends by name when they are known */
function linkArrowField(l, a, b) {
  a = trunc(a || 'the first', 40);
  b = trunc(b || 'the second', 40);
  return {
    id: 'arrow',
    label: 'Direction',
    type: 'select',
    options: [
      ['', 'Not stated'],
      ['to', 'One way, from ' + a + ' to ' + b],
      ['from', 'One way, from ' + b + ' to ' + a],
      ['both', 'Both ways'],
      ['none', 'No direction'],
    ],
    value: linkArrow(l),
  };
}
/* the name of anything a link can join */
function linkEnd(id) {
  var i = itemById(id);
  if (i) return i.name;
  var e = EL.find(function (x) {
    return x.id === id;
  });
  if (!e) return 'something no longer here';
  var t = trunc(String(e.text || e.name || e.label || '').split('\n')[0], 80);
  return e.type === 'note' ? 'the note "' + t + '"' : t || 'a ' + e.type;
}
/* One link in plain words, for Claude: both ends, how they relate, which way, and who said so. */
function linkWords(l) {
  var name = function (id) {
      var i = itemById(id);
      return i ? '"' + i.name + '"' : linkEnd(id);
    },
    a = name(l.from),
    b = name(l.to),
    m =
      VERB_MODEL[
        String(l.label || '')
          .toLowerCase()
          .trim()
      ],
    arrow = linkArrow(l),
    way = {
      none: 'No direction: the two are linked as equals, so do not read one as acting on the other.',
      to: 'One way, from ' + a + ' to ' + b + ', set by the person.',
      both: 'Both ways: it holds from ' + a + ' to ' + b + ' and back, set by the person.',
      '': 'Direction not stated: this may only be the order they were linked in, so do not assume one.',
    }[arrow];
  /* a label with a set meaning already says which is which */
  if (!arrow && m) way = 'The person has not set a direction; the label itself reads from the first to the second.';
  return a + ' ' + (relLabel(l) || 'is linked to') + ' ' + b + '. ' + (m ? m.meaning + ' ' : '') + way;
}
var LINK_RULE =
  'Each link says which way it points. One way: read the label from the first to the second. Both ways: it holds in ' +
  'each direction. No direction: the two are equals. Not stated: nobody has said, so do not assume one, and ask if it ' +
  'matters. Use the direction, the label and the reason together to judge what a link means.';

/* Only a person says which way a link points. */
function linkArrowCheck(c) {
  return function (o) {
    if (!('arrow' in o)) return;
    if (o.arrow && ARROWS.indexOf(o.arrow) < 0) throw IntegrityError('A link points one way, both ways or no way.');
    if (writeSrc() === 'ai' && (o.arrow || '') !== linkArrow(recNow(c, o.id)))
      throw IntegrityError('Only a person sets which way a link points.', 'trust');
  };
}
gw.schema('relations', linkArrowCheck('relations'));
gw.schema('boardels', linkArrowCheck('boardels'));
if (window.__calls && window.__store)
  window.__link = {
    heads: linkHeads,
    map: function () {
      var known = I.filter(function (i) {
        return KINDS.some(function (k) {
          return k[0] === i.kind;
        });
      });
      return [].map.call(mapSvg(known, R).querySelectorAll('path.edge'), function (e) {
        return [e.hasAttribute('marker-start'), e.hasAttribute('marker-end')].join();
      });
    },
    board: function () {
      return JSON.parse(boardJson());
    },
    ask: function () {
      return askContext(MAIN);
    },
    form: function (id) {
      relForm(
        R.find(function (r) {
          return r.id === id;
        }),
      );
    },
    connect: function (a, b) {
      connectForm(a, b, MAIN);
    },
    edge: function (id) {
      edgeEdit(id, MAIN);
    },
    ai: function (id, o) {
      return asSrc('ai', function () {
        return patch('relations', id, o);
      });
    },
    set: function (id, o) {
      return patch('relations', id, o);
    },
  };
