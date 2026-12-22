/* The phrases of a recording (spec/47): each shows its time, and its words can be put right in place. */
/* the time of a phrase: a press shows the note at that moment, and plays from there when the sound is kept */
function voTime(bid, x) {
  return h('button', {
    type: 'button',
    class: 'tk-votime',
    text: pzClock(x.t),
    'aria-label': 'Go to ' + pzClock(x.t),
    onclick: function () {
      tlGo(bid, x.t, true);
    },
  });
}
/* one phrase: its time, and its words to edit in place */
function voPhrase(id, bid, x) {
  var ed = h('div', {
      class: 'tk-vowords',
      contenteditable: npCanEdit() ? 'true' : 'false',
      role: 'textbox',
      'aria-label': 'Words at ' + pzClock(x.t),
      text: x.x,
    }),
    p = { x: x, el: h('li', null, voTime(bid, x), ed) };
  p.set = function (nx) {
    if (nx.x !== p.x.x && document.activeElement !== ed) ed.textContent = nx.x;
    p.x = nx;
  };
  ed.addEventListener('keydown', function (e) {
    e.stopPropagation();
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    if (e.key === 'Escape') ed.textContent = p.x.x;
    ed.blur();
  });
  /* only plain words go in */
  ed.addEventListener('paste', function (e) {
    e.preventDefault();
    document.execCommand(
      'insertText',
      false,
      ((e.clipboardData && e.clipboardData.getData('text/plain')) || '').replace(/\s+/g, ' '),
    );
  });
  ed.addEventListener('drop', function (e) {
    e.preventDefault();
  });
  p.save = function () {
    var was = p.x,
      text = ed.textContent.replace(/\s+/g, ' ').trim();
    if (text === was.x) return;
    voPhraseSet(id, bid, was, text).catch(function (e) {
      handleErr(e);
      npSay('Not saved: ' + ((e && e.message) || 'try again') + '.');
    });
  };
  ed.addEventListener('blur', p.save);
  return p;
}
/* phrases are found by their time and words, because more may arrive meanwhile. Empty words take the phrase out. */
function voPhraseSet(id, bid, was, text) {
  var next = Object.assign({}, was, { x: text });
  var swap = function (from, to) {
    return function (body) {
      var i = cardAt(body, bid);
      if (i < 0) return null;
      var p = body[i].p.slice(),
        k = p.findIndex(function (x) {
          return x.t === from.t && x.x === from.x;
        });
      if (from.x && k < 0) return null;
      if (from.x) p.splice.apply(p, [k, 1].concat(to.x ? [to] : []));
      else {
        k = p.findIndex(function (x) {
          return x.t > to.t;
        });
        p.splice(k < 0 ? p.length : k, 0, to);
      }
      body[i] = Object.assign({}, body[i], { p: p });
      return body;
    };
  };
  return pzEdit(id, swap(was, next), text ? 'Saved.' : 'Phrase taken out.', swap(next, was));
}
/* says whether a person has checked some words, with the button that says they did */
function pzTrust(label, run) {
  var pill_ = h('span', null),
    ok = tbtn(label, 'quiet', function () {
      run().catch(handleErr);
    });
  ok.dataset.k = 'ok';
  return {
    el: h('span', { class: 'tk-voside' }, pill_, npCanEdit() ? ok : null),
    set: function (done) {
      pill_.className = 'pill ' + (done ? 'link' : 'todo');
      pill_.textContent = done ? 'Checked by you' : 'Not checked';
      ok.hidden = done;
    },
  };
}
function voPiece(id, b) {
  var list = h('ol', { class: 'tk-volist' }),
    rows = [],
    trust = pzTrust('Words are right', function () {
      return pzSet(id, b.id, { ok: now() }, 'Marked as checked.');
    });
  var v = { el: list, side: h('span', { class: 'tk-voside' }) },
    len = h('span', { class: 'tk-mute' });
  v.side.append(len, trust.el);
  v.set = function (nb) {
    b = nb;
    len.textContent = pzClock(nb.secs);
    trust.set(!!nb.ok);
    trust.el.hidden = !!nb.line;
    /* a phrase that is being edited stays where it is while others arrive */
    var left = rows.slice();
    rows = nb.p.map(function (x) {
      var k = left.findIndex(function (r) {
        return r.x.t === x.t;
      });
      var r = k < 0 ? voPhrase(id, nb.id, x) : left.splice(k, 1)[0];
      r.set(x);
      return r;
    });
    left.forEach(function (r) {
      r.el.remove();
    });
    rows.forEach(function (r, i) {
      if (list.children[i] !== r.el) list.insertBefore(r.el, list.children[i] || null);
    });
  };
  v.save = function () {
    rows.forEach(function (r) {
      r.save();
    });
  };
  return v;
}
