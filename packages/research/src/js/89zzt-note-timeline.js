/* The timeline of a recording (spec/47). Playing it, moving its slider or pressing a phrase's time shows the note as it
   was at that moment. What was being said and added then is marked, and what came later fades. Each recording has its own.
   Any piece can be given another time, or another recording. */
var TL = { bid: '', t: 0, audio: null, playing: false };
ICONS.play = 'M8 5v14l11-7z';
ICONS.pause = 'M8 5v14M16 5v14';
ICONS.clock = 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 7v5l3 2';

/* the moments of a timeline at which a piece, or a stroke of a sketch, was added */
function tlCues(body, bid) {
  var list = [];
  body.forEach(function (b) {
    [b].concat(b.t === 'sketch' ? b.s : []).forEach(function (x) {
      if (x.cue && x.cue.tl === bid) list.push(x.cue.t);
    });
  });
  return list;
}
function tlEnd(b) {
  var last = b.p.length ? b.p[b.p.length - 1].t : 0;
  return Math.max.apply(null, [b.secs || 0, last, b.a ? b.a.off + b.a.secs : 0].concat(tlCues(pzBody(PZ.id), b.id)));
}
/* the phrase being said at a time: the last one that has begun */
function tlPhrase(b, t) {
  var k = -1;
  b.p.forEach(function (x, i) {
    if (x.t <= t + 0.05) k = i;
  });
  return k;
}
/* the piece added last before a time, or -1 */
function tlNow(body, bid, t) {
  var best = null;
  body.forEach(function (b) {
    if (b.cue && b.cue.tl === bid && b.cue.t <= t + 0.05 && (!best || b.cue.t >= best.cue.t)) best = b;
  });
  return best ? best.id : '';
}
/* marks what is current. It changes no place and scrolls nothing. */
function tlShow() {
  if (!PZ.el) return;
  if (TL.bid === RP.id) return rpMark();
  RP.el.hidden = true;
  var body = pzBody(PZ.id),
    v = TL.bid && body[cardAt(body, TL.bid)],
    cur = v ? tlNow(body, TL.bid, TL.t) : '';
  if (!v) TL.bid = '';
  body.forEach(function (b) {
    var row = PZ.rows[b.id];
    if (!row) return;
    var mine = !!v && b.cue && b.cue.tl === TL.bid;
    row.el.classList.toggle('tk-tllater', !!mine && b.cue.t > TL.t + 0.05);
    row.el.classList.toggle('tk-tlnow', !!mine && b.id === cur);
    if (row.v.later)
      row.v.later(function (x) {
        return !!v && x.cue && x.cue.tl === TL.bid && x.cue.t > TL.t + 0.05;
      });
    if (b.t !== 'voice' || !row.v.line) return;
    var on = b.id === TL.bid,
      k = on ? tlPhrase(b, TL.t) : -1;
    [].forEach.call(row.v.list.children, function (li, i) {
      li.classList.toggle('tk-tlnow', i === k);
      li.classList.toggle('tk-tllater', on && i > k);
    });
    row.v.line(b, on ? TL.t : 0, on);
  });
}
function tlStop() {
  if (TL.audio) TL.audio.pause();
  clearInterval(TL.tick);
  TL.playing = false;
}
/* back to the whole note */
function tlClear() {
  tlStop();
  TL.bid = '';
  tlShow();
}
/* A recorded file does not say its length until it has been read to the end, and cannot be moved in before that. */
function tlReady(au) {
  return new Promise(function (ok, no) {
    au.onerror = function () {
      no(new Error('This browser cannot play the sound'));
    };
    au.onloadedmetadata = function () {
      if (isFinite(au.duration)) return ok(au);
      au.ondurationchange = function () {
        if (!isFinite(au.duration)) return;
        au.ondurationchange = null;
        ok(au);
      };
      au.currentTime = 1e7;
    };
  });
}
function tlLoad(b) {
  if (TL.audio && TL.audio.sid === b.a.sid) return Promise.resolve(TL.audio);
  return sndUrl(b.a).then(function (url) {
    var au = new Audio();
    au.sid = b.a.sid;
    var ready = tlReady(au);
    au.preload = 'auto';
    au.src = url;
    return ready.then(function () {
      if (TL.audio) TL.audio.pause();
      TL.audio = au;
      au.ontimeupdate = function () {
        if (!TL.playing || TL.audio !== au) return;
        TL.t = au.currentTime + TL.off;
        tlShow();
      };
      au.onended = tlClear;
      return au;
    });
  });
}
/* shows a moment, and plays from it when play is set: the sound, or without it the pieces and words alone */
function tlGo(bid, t, play) {
  var b = bid === RP.id ? RP.all : pzBlock(PZ.id, bid);
  if (!b) return Promise.resolve();
  if (TL.pick && TL.pick(bid, t)) return Promise.resolve();
  if (TL.bid !== bid) tlStop();
  TL.bid = bid;
  TL.t = Math.max(0, Math.min(t, tlEnd(b)));
  tlShow();
  if (!play && !TL.playing) return Promise.resolve();
  if (!b.a) return Promise.resolve(rpPlay(b));
  return tlLoad(b)
    .then(function (au) {
      if (TL.bid !== bid || !PZ.el) return;
      TL.off = b.a.off;
      au.currentTime = Math.max(0, Math.min(TL.t - b.a.off, au.duration));
      TL.playing = true;
      return au.play().then(tlShow);
    })
    .catch(function (e) {
      TL.playing = false;
      tlShow();
      npSay('It does not play: ' + ((e && e.message) || 'try again') + '.');
    });
}

/* the sound as a file on the device */
function sndSave(id, b) {
  var C = window.claude;
  return Promise.all([C && C.use ? C.use('downloads') : null, sndUrl(b.a)])
    .then(function (r) {
      if (!r[0]) throw new Error('Saving files is not available here.');
      return fetch(r[1])
        .then(function (x) {
          return x.blob();
        })
        .then(function (blob) {
          return r[0].save({ filename: pzName(id, b) + (/mp4/.test(b.a.type) ? '.m4a' : '.webm'), data: blob });
        });
    })
    .then(
      function () {
        npSay('Sound saved to your device.');
      },
      function (e) {
        if (!e || e.code !== 'declined') npSay('Not saved: ' + ((e && e.message) || 'try again') + '.');
      },
    );
}

/* ---------- the line on a recording ---------- */
function tlLine(id, b0) {
  var b = b0,
    play = ibtn({
      icon: 'play',
      label: 'Play',
      data: { k: 'play' },
      onclick: function () {
        if (TL.playing && TL.bid === b.id) {
          tlStop();
          return tlShow();
        }
        return tlGo(b.id, TL.bid === b.id && TL.t < tlEnd(b) - 0.2 ? TL.t : 0, true);
      },
    }),
    range = h('input', { type: 'range', min: 0, step: 0.1, value: 0, 'data-k': 'line' }),
    time = h('span', { class: 'tk-votime' }),
    all = tbtn('Show the whole note', 'quiet', tlClear),
    save = ibtn({
      icon: 'export',
      label: 'Save the sound to your device',
      data: { k: 'save' },
      onclick: function () {
        return sndSave(id, b);
      },
    }),
    drop = tbtn('Delete the sound', 'quiet', function () {
      tlClear();
      pzSet(id, b.id, { a: null }, 'Sound deleted. The words stay.').catch(handleErr);
    });
  all.dataset.k = 'all';
  drop.dataset.k = 'drop';
  range.addEventListener('input', function () {
    tlGo(b.id, +range.value);
  });
  var L = {
    el: h(
      'div',
      { class: 'tk-tl' },
      h('div', { class: 'tk-tlrow' }, play, range, time),
      h('div', { class: 'tk-tlrow' }, all, h('span', { class: 'tk-tlgap' }), save, npCanEdit() ? drop : null),
    ),
  };
  L.set = function (nb, t, on) {
    b = nb;
    t = Math.min(t, tlEnd(b));
    var playing = on && TL.playing,
      word = playing ? 'Pause' : 'Play';
    range.max = tlEnd(b);
    if (document.activeElement !== range || playing) range.value = t;
    range.setAttribute('aria-label', 'Moment in ' + pzName(id, b));
    range.setAttribute('aria-valuetext', pzClock(t));
    time.textContent = pzClock(t);
    if (play.title !== word) {
      play.title = word;
      play.setAttribute('aria-label', word);
      play.firstChild.replaceWith(icon(playing ? 'pause' : 'play'));
      play.querySelector('.tk-lab').textContent = word;
    }
    all.hidden = !on;
    save.hidden = drop.hidden = !b.a;
  };
  return L;
}

/* ---------- giving a piece another time ---------- */
/* While this is open, a press on a phrase's time gives the piece that time. */
function tlTiming(id, bid) {
  var row = PZ.rows[bid],
    was = document.getElementById('tkPzTiming');
  if (was) {
    was.remove();
    TL.pick = null;
    if (was.dataset.of === bid) return;
  }
  var b = pzBlock(id, bid),
    pick = h('select', { 'aria-label': 'Timeline' }),
    range = h('input', { type: 'range', min: 0, step: 0.5, 'aria-label': 'When it appears' }),
    time = h('span', { class: 'tk-votime' });
  if (!row || !b) return;
  pick.append(h('option', { value: '', text: 'No timeline' }));
  pzVoices(id).forEach(function (v) {
    pick.append(h('option', { value: v.id, text: pzName(id, v) }));
  });
  var show = function (q) {
    var v = q && pzBlock(id, q.tl);
    pick.value = v ? q.tl : '';
    range.disabled = !v;
    range.max = v ? tlEnd(v) : 1;
    range.value = v ? q.t : 0;
    time.textContent = v ? pzClock(q.t) : '';
  };
  var set = function (q) {
    show(q);
    pzSet(id, bid, { cue: q }, q ? 'Appears at ' + pzClock(q.t) + '.' : 'No longer tied to a timeline.').catch(
      handleErr,
    );
  };
  pick.addEventListener('change', function () {
    set(pick.value ? { tl: pick.value, t: 0 } : null);
  });
  range.addEventListener('input', function () {
    time.textContent = pzClock(+range.value);
  });
  range.addEventListener('change', function () {
    set({ tl: pick.value, t: +range.value });
  });
  TL.pick = function (tl, t) {
    if (!document.getElementById('tkPzTiming')) return (TL.pick = null);
    set({ tl: tl, t: t });
    return true;
  };
  show(b.cue);
  row.el
    .querySelector('.tk-pzhead')
    .after(
      h(
        'div',
        { id: 'tkPzTiming', class: 'tk-pztiming', 'data-of': bid, role: 'group', 'aria-label': 'When it appears' },
        h('div', { class: 'tk-tlrow' }, pick, range, time),
        h('p', { class: 'tk-mute', text: 'Or press a time in a recording.' }),
      ),
    );
  pick.focus();
}
(function () {
  var voice = PZ.kinds.voice;
  pieceKind('voice', function (id, b) {
    var v = voice.apply(this, arguments),
      L = tlLine(id, b);
    v.list = v.el;
    v.el = h('div', null, L.el, v.list);
    v.line = L.set;
    return v;
  });
  var row = pzRow;
  pzRow = function (id, b) {
    var r = row.apply(this, arguments);
    if (b.t === 'voice') return r;
    var when = r.el.querySelector('.tk-pzwhen'),
      time = pzTool('clock', 'Change when it appears', 'time', function () {
        tlTiming(id, b.id);
      }),
      set = r.set,
      tools = r.el.querySelector('.tk-pztools');
    if (tools) tools.prepend(time);
    /* the time is a way to that moment too */
    var go = h('button', {
      type: 'button',
      class: 'tk-pzwhen',
      onclick: function () {
        var q = (pzBlock(id, b.id) || {}).cue;
        if (q) tlGo(q.tl, q.t);
      },
    });
    when.replaceWith(go);
    r.set = function (nb) {
      set.apply(this, arguments);
      go.textContent = when.textContent;
      go.hidden = !when.textContent;
      time.hidden = !pzVoices(id).length || (PZ.draft && PZ.draft.id === nb.id);
      var v =
        nb.cue &&
        pzVoices(id).findIndex(function (x) {
          return x.id === nb.cue.tl;
        });
      r.el.dataset.line = v >= 0 && nb.cue ? v % 4 : '';
    };
    return r;
  };
  var drawn = pzDraw;
  pzDraw = function () {
    var r = drawn.apply(this, arguments);
    if (PZ.el && NP.id === PZ.id)
      pzVoices(PZ.id).forEach(function (b, i) {
        if (PZ.rows[b.id]) PZ.rows[b.id].el.dataset.line = i % 4;
      });
    tlShow();
    return r;
  };
  var open = pzOpen;
  pzOpen = function () {
    tlClear();
    TL.pick = null;
    return open.apply(this, arguments);
  };
  dlg.addEventListener('close', function () {
    if (!dlg.open) tlClear();
  });
})();
