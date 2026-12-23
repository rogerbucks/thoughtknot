/* ---------- Graph, a link's own properties, edited in place (spec/44) ----------
   A new link is saved the moment it is made. Its properties open on the card, and each one is kept as it is changed:
   there is no form and no Save. The same panel opens later from Edit link. While a person is in the panel, a redraw
   updates the map and leaves the card alone, so no words are lost. */
var GR_LIVE = null;

/* the record behind a drawn link, when it has properties: a relation, or a line between two notes */
function grRec(l) {
  var list = l.coll === 'relations' ? R : EL;
  var r = list.find(function (x) {
    return x.id === l.id;
  });
  return r && (l.coll === 'relations' || r.type === 'link') ? r : null;
}
function grBusy(v) {
  var k = v.card.querySelector('.gr-keep');
  return !!k && (v.hold || k.contains(document.activeElement));
}
/* the app asks this before it redraws the page: true means the graph has already dealt with it */
function grKeep() {
  var v = GR_LIVE;
  if (!v || !v.root.isConnected || S.view !== 'pages' || S.page !== v.pg.id || pmodeOf(S.page) !== 'graph')
    return false;
  if (!grBusy(v)) return false;
  var pg = pageById(v.pg.id);
  if (!pg) return false;
  v.pg = pg;
  grShow(v);
  return true;
}
function grHold(v, box) {
  box.classList.add('gr-keep');
  /* a press that starts here must reach its button before anything is redrawn */
  box.addEventListener('pointerdown', function () {
    v.hold = true;
    var free = function () {
      v.hold = false;
      window.removeEventListener('pointerup', free);
      window.removeEventListener('pointercancel', free);
    };
    window.addEventListener('pointerup', free);
    window.addEventListener('pointercancel', free);
  });
  box.addEventListener('focusout', function (e) {
    if (!box.contains(e.relatedTarget)) render();
  });
  return box;
}
/* words still being typed are kept before the panel goes away */
function grSettle() {
  var a = document.activeElement;
  if (a && a.closest && a.closest('.gr-keep')) a.blur();
}

/* what may be saved for one property; an error is said beside the field and nothing is changed */
function grPropFix(r, f, val) {
  var out = {};
  val = String(val).trim();
  if (f === 'label') {
    if (r.type !== 'link' && !val) throw new Error('Say how they relate, or pick one above.');
    if (ORDER_WORDS.test(val))
      throw new Error('That suggests an order. Use a neutral verb unless the source sets one.');
    if (val.toLowerCase() !== 'maps to' && r.strength) out.strength = '';
  }
  if (f === 'sourceUrl' && val && !/^https:\/\//.test(val)) throw new Error('The source link must start with https://');
  out[f] = val;
  return out;
}
/* a link that says something else is no longer what was confirmed */
function grPropTrust(r, fix) {
  if (r.status === 'official' && ('label' in fix || 'from' in fix || 'strength' in fix)) fix.status = 'my link';
  return fix;
}
function grProps(v, l, title) {
  var M = v.M,
    st = M.st,
    r = Object.assign({}, grRec(l)),
    rel = l.coll === 'relations',
    /* one order for the two names, however the link is turned */
    ends = [r.from, r.to].sort(),
    say = h('p', {
      class: 'small mute',
      role: 'status',
      text:
        st.say && st.say[0] === l.id
          ? st.say[1]
          : st.made === l.id
            ? 'The link is made. Add more now, later or never.'
            : 'Changes are kept as you make them.',
    }),
    head = h('b'),
    /* what was said last stays when the card is drawn again */
    tell = function (t) {
      st.say = [l.id, t];
      say.textContent = t;
    },
    box = h('div', { class: 'gr-props', role: 'group', 'aria-label': 'Properties of this link' }),
    keep = function (fix) {
      grPropTrust(r, fix);
      Object.assign(r, fix);
      paint();
      /* one save at a time: two at once would look like a change made by someone else */
      v.saving = Promise.resolve(v.saving).then(function () {
        return patch(l.coll, l.id, fix);
      });
      return v.saving.then(
        function () {
          tell(fix.status ? 'Saved. It is your own link now, no longer official.' : 'Saved.');
        },
        function (e) {
          v.saving = null;
          tell('Not saved.');
          handleErr(e);
        },
      );
    },
    set = function (f, val) {
      var fix;
      try {
        fix = f === 'way' ? grPointFix(r, ends, val) : f === 'flow' ? { flow: val } : grPropFix(r, f, val);
      } catch (e) {
        tell(e.message);
        return;
      }
      keep(fix);
    },
    paint = function () {
      head.replaceChildren(title + ': ' + grNameOf(M, r.from) + ' ', h('i', { text: r.label || 'links to' }));
      head.append(' ' + grNameOf(M, r.to));
      box.querySelectorAll('[data-pick]').forEach(function (b) {
        var f = b.getAttribute('data-f'),
          now = f === 'way' ? grPoint(r, ends) : r[f];
        b.setAttribute('aria-pressed', now === b.getAttribute('data-pick') ? 'true' : 'false');
      });
      var close = box.querySelector('.gr-close');
      if (close) close.hidden = String(r.label).toLowerCase() !== 'maps to';
      var flow = box.querySelector('.gr-flow'),
        to = linkHeads(r);
      /* offered only where the line is drawn: not in Blocks, and not for an element on another page */
      flow.hidden = M.blocks || !M.C.by[r.from] || !M.C.by[r.to] || (!to.from && !to.to);
      flow.setAttribute('aria-pressed', r.flow === true ? 'true' : 'false');
    };
  box.append(head, say);
  add(box, grPropFields(r, rel, set, l.two ? null : grPoints(M, ends)));
  box.append(
    h(
      'div',
      { class: 'row' },
      btn('Remove link', function () {
        grUnlink(v, l);
      }),
      btn('Close', function () {
        st.made = st.edit = '';
        grSettle();
        grShow(v);
      }),
    ),
  );
  paint();
  return grHold(v, box);
}
function grNameOf(M, id) {
  return M.C.by[id] ? M.C.by[id].name : grShort((itemById(id) || {}).name || 'an element');
}
/* the direction as the panel offers it: from the first name to the second, the other way, both or none */
function grPoints(M, ends) {
  var a = grNameOf(M, ends[0]),
    b = grNameOf(M, ends[1]);
  return [
    ['ab', a + ' \u2192 ' + b, 'One way, from ' + a + ' to ' + b],
    ['ba', b + ' \u2192 ' + a, 'One way, from ' + b + ' to ' + a],
    ['both', 'Both ways', 'It holds in each direction'],
    ['none', 'No direction', 'The two are linked as equals'],
  ];
}
function grPoint(r, ends) {
  var w = linkArrow(r);
  return w === 'to' ? (r.from === ends[0] ? 'ab' : 'ba') : w;
}
/* pressing the one already chosen takes it back to not stated */
function grPointFix(r, ends, want) {
  if (want === grPoint(r, ends)) want = '';
  if (want === 'ab' || want === 'ba') want = r.from === ends[want === 'ab' ? 0 : 1] ? 'to' : 'from';
  return linkTurn(r, want);
}
function grPropFields(r, rel, set, ways) {
  var chips = function (f, list) {
      return h(
        'div',
        { class: 'row' },
        list.map(function (o) {
          return h('button', {
            type: 'button',
            class: 'btn small',
            'data-f': f,
            'data-pick': o[0],
            title: o[2] || null,
            text: o[1],
            onclick: function (e) {
              set(f, o[0]);
              if (f === 'label') e.target.closest('.gr-props').querySelector('.gr-own').value = '';
            },
          });
        }),
      );
    },
    line = function (label, f, tag, more) {
      var i = h(
        tag,
        Object.assign(
          {
            onchange: function (e) {
              set(f, e.target.value);
            },
          },
          more,
        ),
      );
      /* a verb picked above is not repeated in the box for a person's own words */
      i.value = f === 'label' && verbs.indexOf(r.label) >= 0 ? '' : r[f] || '';
      if (f === 'label') i.className = 'gr-own';
      return h('label', null, label, i);
    },
    verbs = ['relates to'].concat(VERBS).slice(0, 9);
  var out = [
    h('p', { class: 'small', text: 'How do they relate?' }),
    chips(
      'label',
      verbs.map(function (w) {
        return [w, w];
      }),
    ),
    line('Or in your own words', 'label', 'input'),
    ways ? h('p', { class: 'small', text: 'Which way does it point?' }) : null,
    ways ? chips('way', ways) : null,
    /* only a look: dots travel along the line to its arrow (89zzze) */
    h('button', {
      type: 'button',
      class: 'btn small gr-flow',
      title: 'Dots move along the line, the way it points',
      text: 'Show flow',
      onclick: function () {
        set('flow', r.flow !== true);
      },
    }),
  ];
  if (!rel) return out;
  return out.concat([
    h(
      'div',
      { class: 'gr-close' },
      h('p', { class: 'small', text: 'How close is the match?' }),
      chips('strength', STRENGTHS),
    ),
    line('Why it matters', 'why', 'textarea', { rows: 2 }),
    h(
      'details',
      { open: r.sourceUrl || r.note ? true : null },
      h('summary', { text: 'Source and note' }),
      line('Source that backs it', 'sourceUrl', 'input', { type: 'url', placeholder: 'https://' }),
      line('Note', 'note', 'input'),
    ),
  ]);
}
function grUnlink(v, l) {
  var was = copyBare(grRec(l));
  v.M.st.made = v.M.st.edit = '';
  grSettle();
  return del(l.coll, l.id)
    .then(function () {
      toastUndo('Link removed.', function () {
        return put(l.coll, l.id, was);
      });
      render();
    })
    .catch(handleErr);
}
/* Edit link beside any link on the card, with the panel under it when it is open */
function grEditLink(v, l) {
  var st = v.M.st;
  if (!grRec(l) || st.made === l.id) return null;
  var on = st.edit === l.id;
  return [
    h('button', {
      type: 'button',
      class: 'btn small ghost',
      'data-k': 'e:' + l.id,
      'aria-expanded': on ? 'true' : 'false',
      text: on ? 'Close' : 'Edit link',
      onclick: function () {
        st.edit = on ? '' : l.id;
        grShow(v);
      },
    }),
    on ? grProps(v, l, 'Link') : null,
  ];
}
/* a link just made: its properties are open, and leaving them alone is fine */
function grMade(v) {
  var st = v.M.st,
    m =
      st.made &&
      (R.concat(EL).find(function (x) {
        return x.id === st.made;
      }) ||
        null);
  if (!m || (m.from !== st.sel && m.to !== st.sel)) return null;
  return grProps(v, { coll: m.type === 'link' ? 'boardels' : 'relations', id: m.id }, 'Linked');
}
