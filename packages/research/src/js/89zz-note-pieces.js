/* The pieces of a note (spec/47): under its words, a note can hold more text, recordings and other kinds of piece, in
   any order. They are the blocks of the note's card body (21p), so they are copied, moved, versioned, binned and
   backed up with the note. This file holds the list, its saves and typed text. Recordings are in 89zza. */
var PZ = { id: '', el: null, list: null, rows: {}, kinds: {}, chain: Promise.resolve(), draft: null, wait: 4000 };

/* A kind of piece. make(id, b) returns {el, set(b)}, and may add side, focus and save. el shows the piece, and side
   sits beside its name. set shows a newer copy, and leaves alone what a person is typing in. */
function pieceKind(t, make) {
  PZ.kinds[t] = make;
}
function pzBody(id) {
  return ntRec(id) ? cardBody(id).filter(pzShown) : [];
}
function pzBlock(id, bid) {
  var b = pzBody(id);
  return b[cardAt(b, bid)] || null;
}
function pzClock(sec) {
  var m = Math.floor(sec / 60),
    s = Math.floor(sec % 60);
  return m + ':' + (s < 10 ? '0' : '') + s;
}

/* ---------- saves ---------- */
/* the next save waits until this page holds the last one, or it would look like someone else's change */
function pzArrived(id, rev) {
  var t0 = now();
  return new Promise(function (ok) {
    (function look() {
      var r = recNow(tblColl(id), id);
      if (!r || (r.rev || 0) >= rev || now() - t0 > PZ.wait) ok();
      else setTimeout(look, 30);
    })();
  });
}
/* One change to a note's pieces. change(body) gets a copy and returns the new list, or null for no change. Changes run
   one after the other, each on the newest copy, so typing and talking at the same time lose nothing. back(body) is the
   change that takes this one back: it touches only its own piece, so later pieces stay. by is 'claude' for a change
   Claude makes. */
function pzEdit(id, change, msg, back, by) {
  var job = PZ.chain.then(function () {
    return pzChange(id, change, msg, back, by);
  });
  PZ.chain = job.catch(function () {});
  return job;
}
function pzChange(id, change, msg, back, by) {
  var o = nnOwn(id);
  if (o && o.saving && !o.saved)
    return o.saving.then(function () {
      return pzChange(id, change, msg, back, by);
    });
  if (o && !o.saved) {
    var first = change([]);
    if (!first) return false;
    return nnFirst(id, { body: first }).then(function () {
      if (first.every(pzIsLine)) NN.thin[id] = 1;
      render();
      return true;
    });
  }
  var r = recNow(tblColl(id), id);
  if (!r) throw new Error('That note is not here any more.');
  var body = change(cardBody(id).slice());
  if (!body) return false;
  if (!body.every(pzIsLine)) delete NN.thin[id];
  var rev = (r.rev || 0) + 1;
  var save = function () {
    return patch(tblColl(id), id, { body: body });
  };
  return (by === 'claude' ? asSrc('ai', save) : save())
    .then(function () {
      return pzArrived(id, rev);
    })
    .then(function () {
      if (msg && back)
        toastUndo(msg, function () {
          return pzEdit(id, back);
        });
      else if (msg) toast(msg);
      render();
      return true;
    });
}
/* a timeline with no talking */
function pzIsLine(b) {
  return !!b.line;
}
function pzPut(id, b, at, msg) {
  return pzEdit(
    id,
    function (body) {
      body.splice(at == null ? body.length : Math.min(at, body.length), 0, b);
      return body;
    },
    msg,
    pzWithout(b.id),
  );
}
function pzWithout(bid) {
  return function (body) {
    var i = cardAt(body, bid);
    if (i < 0) return null;
    body.splice(i, 1);
    return body;
  };
}
/* changes some fields of one piece, with an Undo of just those fields */
function pzSet(id, bid, f, msg) {
  var old = pzBlock(id, bid),
    was = {};
  if (!old) return Promise.resolve(false);
  Object.keys(f).forEach(function (k) {
    was[k] = k in old ? old[k] : null;
  });
  var to = function (x) {
    return function (body) {
      var i = cardAt(body, bid);
      if (i < 0) return null;
      body[i] = Object.assign({}, body[i], x);
      return body;
    };
  };
  return pzEdit(id, to(f), msg, to(was));
}
function pzDrop(id, bid, msg) {
  var body = cardBody(id),
    i = cardAt(body, bid),
    b = body[i];
  if (!b) return Promise.resolve(false);
  return pzEdit(id, pzWithout(bid), msg || pzName(id, b) + ' taken out.', function (now_) {
    now_.splice(Math.min(i, now_.length), 0, b);
    return now_;
  });
}
function pzMove(id, bid, by) {
  var step = function (d) {
    return function (body) {
      var i = cardAt(body, bid),
        to = i + d;
      while (body[to] && !pzShown(body[to])) to += d;
      if (i < 0 || to < 0 || to >= body.length) return null;
      body.splice(to, 0, body.splice(i, 1)[0]);
      return body;
    };
  };
  return pzEdit(id, step(by), by < 0 ? 'Moved up.' : 'Moved down.', step(-by));
}

/* ---------- names and times ---------- */
/* recordings are numbered in the order they were made, so a name stays when pieces move */
function pzVoices(id) {
  return pzBody(id)
    .filter(function (b) {
      return b.t === 'voice';
    })
    .sort(function (a, b) {
      return (a.at || 0) - (b.at || 0);
    });
}
function pzName(id, b) {
  if (b.t === 'voice') {
    var like = pzVoices(id).filter(function (v) {
      return !v.line === !b.line;
    });
    return (b.line ? 'Timeline ' : 'Recording ') + (cardAt(like, b.id) + 1);
  }
  return { text: 'Text', heading: 'Heading', el: 'Linked note', field: 'Field' }[b.t] || 'Piece';
}
/* when a piece was added, as words, while its recording is still in the note */
function pzWhen(id, b) {
  var v = b.cue && pzBlock(id, b.cue.tl);
  return v ? 'At ' + pzClock(b.cue.t) + ' in ' + pzName(id, v) : '';
}

/* ---------- typed text ---------- */
/* A click outside saves, and Escape puts the old words back. Text left empty is taken out, with Undo. */
function pzText(id, b) {
  var w = { el: h('div', { class: 'tk-npwords tk-pztext' }), was: b.text || '', bid: b.id },
    draft = PZ.draft && PZ.draft.id === b.id ? PZ.draft : null;
  var fill = function (text) {
    w.was = text;
    w.R = richSurface(text, 'Text', {
      key: function (e) {
        var out = e.key === 'Enter' && (e.metaKey || e.ctrlKey);
        if (e.key !== 'Escape' && !out) return false;
        e.preventDefault();
        if (!out) fill(w.was);
        npHead('focus');
        return true;
      },
    });
    w.R.wrap.classList.add('rich-dlg');
    w.R.ed.setAttribute('contenteditable', npCanEdit() ? 'true' : 'false');
    w.el.replaceChildren(w.R.wrap);
  };
  w.save = function () {
    var text = w.R.md(),
      was = w.was;
    if (text === w.R.base.trim() && !(draft && !text)) return;
    if (draft) {
      draft = PZ.draft = null;
      if (!text) return pzDraw();
      w.was = w.R.base = text;
      return pzPut(id, Object.assign({}, b, { text: text }), b.after, 'Text added.').catch(failed(was));
    }
    if (!text) return pzDrop(id, b.id, 'Empty text taken out.').catch(handleErr);
    w.was = w.R.base = text;
    /* words a person changed are theirs */
    var f = b.by === 'claude' ? { text: text, by: 'you' } : { text: text };
    return pzSet(id, b.id, f, 'Saved.').catch(failed(was));
  };
  /* the words stay in the box, and the next click outside tries again */
  var failed = function (was) {
    return function (e) {
      w.was = w.R.base = was;
      handleErr(e);
      npSay('Not saved: ' + ((e && e.message) || 'try again') + '.');
    };
  };
  w.set = function (nb) {
    b = nb;
    if (nb.text !== w.was && !w.el.contains(document.activeElement)) fill(nb.text || '');
  };
  w.focus = function () {
    w.R.ed.focus();
  };
  w.el.addEventListener('focusout', function (e) {
    if (!w.el.contains(e.relatedTarget)) w.save();
  });
  fill(w.was);
  return w;
}
/* a new text piece is kept only once it has words. While a recording runs, it notes the time. */
function pzType(id) {
  var body = pzBody(id),
    d = { id: cardNewId(body), t: 'text', text: '', at: now() },
    q = typeof voCue === 'function' ? voCue(id) : null;
  if (q) d.cue = q;
  PZ.draft = d;
  pzDraw();
  var row = PZ.rows[d.id];
  if (row) {
    row.el.scrollIntoView({ block: 'nearest' });
    row.v.focus();
  }
}

/* ---------- drawing ---------- */
function pzTool(name, label, k, fn) {
  return ibtn({ icon: name, label: label, cls: 'tk-pz-' + k, data: { k: k }, onclick: fn });
}
function pzRow(id, b) {
  var make = PZ.kinds[b.t],
    v = make
      ? make(id, b)
      : {
          el: cardEditOf(id, ntRec(id), b),
          set: function (nb) {
            if (JSON.stringify(nb) === JSON.stringify(b) || v.el.contains(document.activeElement)) return;
            var el = cardEditOf(id, ntRec(id), nb);
            v.el.replaceWith(el);
            v.el = el;
            b = nb;
          },
        };
  var name = h('b', { class: 'tk-pzname' }),
    when = h('span', { class: 'tk-pzwhen' }),
    up = pzTool('chevron', 'Move up', 'up', function () {
      pzMove(id, b.id, -1).catch(handleErr);
    }),
    down = pzTool('chevron', 'Move down', 'down', function () {
      pzMove(id, b.id, 1).catch(handleErr);
    }),
    off = pzTool('close', 'Take out', 'off', function () {
      if (PZ.draft && PZ.draft.id === b.id) {
        PZ.draft = null;
        return pzDraw();
      }
      return pzDrop(id, b.id).catch(handleErr);
    });
  var row = {
    v: v,
    el: h(
      'section',
      { class: 'tk-pz', 'data-piece': b.id, 'data-t': b.t },
      h(
        'div',
        { class: 'tk-pzhead' },
        h('div', { class: 'tk-pzinfo' }, name, v.side || null, when),
        npCanEdit() ? h('div', { class: 'tk-pztools' }, up, down, off) : null,
      ),
      v.el,
    ),
  };
  row.set = function (nb, i, n) {
    var label = pzName(id, nb);
    name.textContent = label;
    row.el.setAttribute('aria-label', label);
    when.textContent = pzWhen(id, nb);
    up.disabled = i === 0;
    down.disabled = i >= n - 1;
    v.set(nb);
  };
  return row;
}
function pzBar(id) {
  return h(
    'div',
    { class: 'tk-pzbar', role: 'group', 'aria-label': 'Add to this note' },
    pzAdds(id).map(function (a) {
      return h(
        'button',
        { type: 'button', class: 'tk-btn tk-secondary', id: a.id, onclick: a.run },
        icon(a.icon),
        h('span', { text: a.label }),
      );
    }),
  );
}
/* what the bar offers; other pieces add theirs */
function pzAdds(id) {
  return [
    {
      id: 'tkPzType',
      icon: 'edit',
      label: 'Type',
      run: function () {
        pzType(id);
      },
    },
  ];
}
/* Shows the pieces as they are now. A piece that is already there stays in place, so the cursor and a press never
   lose what they are on. */
function pzDraw() {
  if (!PZ.el || !npOn() || NP.id !== PZ.id) return;
  var id = PZ.id,
    body = pzBody(id).slice(),
    seen = {};
  if (PZ.draft) body.push(PZ.draft);
  body.forEach(function (b) {
    seen[b.id] = 1;
  });
  Object.keys(PZ.rows).forEach(function (k) {
    if (seen[k]) return;
    PZ.rows[k].el.remove();
    delete PZ.rows[k];
  });
  body.forEach(function (b, i) {
    var row = PZ.rows[b.id] || (PZ.rows[b.id] = pzRow(id, b));
    row.set(b, i, body.length);
    if (PZ.list.children[i] !== row.el) PZ.list.insertBefore(row.el, PZ.list.children[i] || null);
  });
}
function pzOpen(id) {
  PZ.id = id;
  PZ.rows = {};
  PZ.draft = null;
  PZ.list = h('div', { class: 'tk-pzlist' });
  PZ.el = h('div', { id: 'tkNotePieces', class: 'tk-pzs' }, PZ.list, npCanEdit() ? pzBar(id) : null);
  NP.words.el.after(PZ.el);
  pzDraw();
}
(function () {
  pieceKind('text', pzText);
  var open = npOpen;
  npOpen = function (ids) {
    PZ.el = null;
    var r = open.apply(this, arguments);
    if (ids.length === 1) pzOpen(ids[0]);
    return r;
  };
  var drawn = npDraw;
  npDraw = function () {
    var r = drawn.apply(this, arguments);
    pzDraw();
    return r;
  };
  dlg.addEventListener('close', function () {
    /* text still being typed is saved, as the words are */
    if (dlg.open || !PZ.el) return;
    Object.keys(PZ.rows).forEach(function (k) {
      if (PZ.rows[k].v.save) PZ.rows[k].v.save();
    });
    PZ.el = null;
  });
})();
