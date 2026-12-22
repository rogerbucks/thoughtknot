/* Talking into a note (spec/47). Words arrive as text, a phrase at a time, and each phrase keeps when it was said. A
   piece added meanwhile keeps the time too. The words come from the device's own dictation, so they start as not
   checked. No sound is kept here. */
var VO = {
  id: '',
  bid: '',
  t0: 0,
  from: null,
  live: '',
  wait: [],
  saving: null,
  seen: false,
  tick: 0,
  off: [],
  max: 1900,
};

cardKind('voice', {
  check: function (b) {
    var p = b.p,
      bad = function (x) {
        return !x || typeof x.x !== 'string' || typeof x.t !== 'number' || !(x.t >= 0);
      };
    if (!Array.isArray(p) || p.length > 2000 || p.some(bad))
      throw IntegrityError('A recording is a list of timed phrases.');
    if (typeof b.secs !== 'number' || !(b.secs >= 0)) throw IntegrityError('A recording has a length in seconds.');
  },
  text: function (b) {
    return (
      'Recording, ' +
      pzClock(b.secs) +
      (b.ok ? '' : ', words not checked') +
      ': ' +
      b.p
        .map(function (x) {
          return x.x;
        })
        .join(' ')
    );
  },
  edit: function (b) {
    return h('p', { class: 'tkCardEl', text: CARD_KINDS.voice.text(b) });
  },
});

/* ---------- recording ---------- */
function voSecs() {
  return Math.round((now() - VO.t0) / 100) / 10;
}
function voOn(id) {
  return !!VO.bid && (!id || VO.id === id);
}
/* the time in the running recording, for a piece added now */
function voCue(id) {
  return voOn(id) ? { tl: VO.bid, t: voSecs() } : null;
}
/* start() must run straight from the press, with nothing awaited first */
function voStart(id) {
  var d = S.dict;
  if (!d) {
    pzType(id);
    npSay(
      'Talking into a note works in the Claude app on a computer, and in Chrome or Edge. Here, press the microphone on your keyboard.',
    );
    return;
  }
  if (d.active()) {
    npSay('Something else is listening. Stop it first.');
    return;
  }
  var body = pzBody(id),
    last = body[body.length - 1];
  Object.assign(VO, {
    id: id,
    bid: cardNewId(body),
    after: last ? last.id : '',
    t0: now(),
    at: now(),
    from: null,
    live: '',
    wait: [],
    seen: false,
    gone: false,
  });
  VO.off = [
    d.onPartial(function (e) {
      VO.live = e.text || '';
      if (VO.live && VO.from == null) VO.from = voSecs();
      voShow();
    }),
    d.onFinal(function (e) {
      var x = String(e.text || '').trim(),
        t = VO.from == null ? voSecs() : VO.from;
      VO.from = null;
      VO.live = '';
      if (x) VO.wait.push({ t: t, x: x });
      voSave();
      voShow();
    }),
    d.onState(function (e) {
      if (e.state === 'idle') voEnd(e.reason);
      else voShow();
    }),
  ];
  VO.tick = setInterval(voShow, 1000);
  voShow();
  d.start().catch(function (e) {
    if (e && e.code === 'unavailable') S.dict = null;
    voEnd(e && e.code);
  });
}
function voStop() {
  if (S.dict && S.dict.active()) S.dict.stop().catch(function () {});
}
/* adds the phrases that wait. They leave the queue only once they are saved, so a failed save loses none. */
function voSave() {
  if (VO.saving || !VO.wait.length || VO.gone) return VO.saving || Promise.resolve();
  var id = VO.id,
    bid = VO.bid,
    n = VO.wait.length,
    add = VO.wait.slice(0, n),
    secs = voSecs();
  VO.saving = pzEdit(id, function (body) {
    var i = cardAt(body, bid);
    /* the person took the recording out while it ran: it stays out */
    if (i < 0 && VO.seen) {
      VO.gone = true;
      return null;
    }
    if (i < 0) {
      i = cardAt(body, VO.after) + 1;
      body.splice(i, 0, { id: bid, t: 'voice', at: VO.at, secs: 0, p: [] });
    }
    body[i] = Object.assign({}, body[i], { p: body[i].p.concat(add), secs: secs });
    return body;
  }).then(
    function () {
      VO.saving = null;
      VO.seen = true;
      VO.wait.splice(0, n);
      if (VO.gone || VO.wait.length === 0) return VO.gone ? voStop() : null;
      return voSave();
    },
    function (e) {
      VO.saving = null;
      throw e;
    },
  );
  /* the next phrase, or the end, tries again */
  VO.saving.catch(function () {
    npSay('Not saved yet. Trying again with your next words.');
  });
  var p = pzBlock(id, bid);
  if (p && p.p.length > VO.max) voStop();
  return VO.saving;
}
function voEnd(why) {
  var id = VO.id,
    bid = VO.bid;
  if (!bid) return;
  clearInterval(VO.tick);
  VO.off.forEach(function (f) {
    f();
  });
  VO.off = [];
  VO.live = '';
  var said = why && ['stopped', 'viewer_stopped', 'hidden'].indexOf(why) < 0 ? capMicWhy(why) : '',
    finish = function () {
      VO.bid = '';
      voShow();
      pzDraw();
    };
  var last = function () {
    return VO.saving ? VO.saving.catch(function () {}).then(voSave) : voSave();
  };
  /* a save that fails at the end is tried once more; after that the words are shown, to be copied */
  last()
    .catch(last)
    .then(
      function () {
        var kept = !!pzBlock(id, bid),
          gone = VO.gone;
        finish();
        if (gone) return;
        if (!kept) return npSay(said || 'No words were heard, so nothing was added.');
        toastUndo((said ? said + ' ' : '') + 'Your words are kept.', function () {
          return pzEdit(id, pzWithout(bid));
        });
        bev('You talked into a note (note ' + id + ')');
      },
      function () {
        var left = VO.wait
          .map(function (x) {
            return x.x;
          })
          .join(' ');
        finish();
        npSay('These words could not be saved. Copy them before you close this: ' + left);
      },
    );
}

/* ---------- showing it ---------- */
/* the button, the running time and the words being heard, without drawing the note again */
function voShow() {
  var b = document.getElementById('tkPzTalk'),
    on = voOn(PZ.id);
  if (b) {
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.lastChild.textContent = on ? 'Stop ' + pzClock(voSecs()) : 'Talk';
  }
  var el = document.getElementById('tkPzLive');
  if (!el) return;
  el.hidden = !on;
  var words = VO.wait
    .map(function (x) {
      return x.x;
    })
    .concat(VO.live)
    .join(' ')
    .trim();
  el.textContent = words || 'Listening\u2026';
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
    p = { x: x, el: h('li', null, h('span', { class: 'tk-votime', text: pzClock(x.t) }), ed) };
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
(function () {
  pieceKind('voice', voPiece);
  var adds = pzAdds;
  pzAdds = function (id) {
    return adds.apply(this, arguments).concat([
      {
        id: 'tkPzTalk',
        icon: 'voice',
        label: 'Talk',
        run: function () {
          if (voOn(id)) voStop();
          else voStart(id);
        },
      },
    ]);
  };
  var open = pzOpen;
  pzOpen = function (id) {
    if (voOn() && VO.id !== id) voStop();
    var r = open.apply(this, arguments);
    PZ.el.insertBefore(h('p', { id: 'tkPzLive', class: 'tk-volive', hidden: true }), PZ.el.lastChild);
    voShow();
    return r;
  };
  /* closing the note stops listening. The last words are still saved. */
  dlg.addEventListener('close', function () {
    if (!dlg.open) voStop();
  });
})();
