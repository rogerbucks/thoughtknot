/* Keeping the sound of a recording (spec/47). Off until the person turns it on, on each device. The sound is saved in
   parts, a minute at a time, in the person's own private store, also when the note is shared. A recording points at it
   with a: {sid, parts, type, bytes, secs, off}, where off is the second of the recording at which the sound began. */
var SND = {
  on: null,
  slice: 60000,
  rate: 16000,
  max: 40e6,
  keep: 30 * 86400000,
  stale: 5 * 60000,
  urls: {},
  clean: 12000,
};

function sndCheck(a) {
  if (a == null) return;
  var num = function (k) {
    return typeof a[k] === 'number' && a[k] >= 0;
  };
  if (typeof a !== 'object' || !/^[\w-]{1,40}$/.test(a.sid || '') || !['parts', 'bytes', 'secs', 'off'].every(num))
    throw IntegrityError('A kept sound names its parts and its length.');
  if (!/^audio\/(webm|mp4|ogg)/.test(a.type || '')) throw IntegrityError('A kept sound is a sound file.');
}
function sndPath(sid, i) {
  return pPath('sounds') + '/' + sid + '~' + i;
}
/* one light record for each sound, so tidying up never reads the sound itself */
function sndIndex(sid) {
  return SH.raw.doc(pPath('soundlist') + '/' + sid);
}
function sndList() {
  return SH.raw
    .collection(pPath('soundlist'))
    .get()
    .then(function (sn) {
      return (sn.docs || []).map(function (d) {
        return Object.assign({}, d.data(), { sid: d.id });
      });
    });
}

/* ---------- the switch ---------- */
function sndCan() {
  return !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}
function sndGet() {
  try {
    return localStorage.getItem('rb.sound') || '';
  } catch (e) {
    return '';
  }
}
function sndSet(v) {
  try {
    if (v) localStorage.setItem('rb.sound', v);
    else localStorage.removeItem('rb.sound');
  } catch (e) {}
  var c = document.getElementById('tkPzSound');
  if (c) c.checked = !!v;
}
function sndWanted() {
  return sndCan() && !!sndGet();
}
/* Turning it on asks for the microphone at once, from the press. Claude may load the page again after a yes, and that
   call still fails, so the wish stays: the next recording finds out. */
function sndTurn(on) {
  sndSet(on ? 'ask' : '');
  if (!on) return Promise.resolve(npSay('Only your words are kept from now on.'));
  return navigator.mediaDevices.getUserMedia({ audio: true }).then(
    function (st) {
      sndFree(st);
      sndSet('yes');
      npSay('The sound is kept too when you talk. Only you can play it.');
    },
    function (e) {
      if (e && e.name === 'NotFoundError') sndSet('');
      npSay(
        e && e.name === 'NotFoundError'
          ? 'No microphone was found.'
          : 'The microphone is not allowed yet. If you just allowed it, press Talk.',
      );
    },
  );
}
function sndFree(st) {
  st.getTracks().forEach(function (t) {
    t.stop();
  });
}

/* ---------- recording ---------- */
function sndB64(blob) {
  return new Promise(function (ok, no) {
    var r = new FileReader();
    r.onload = function () {
      ok(String(r.result).split(',')[1] || '');
    };
    r.onerror = no;
    r.readAsDataURL(blob);
  });
}
function sndBytes(b64) {
  var bin = atob(b64),
    u = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function sndStart(id, bid) {
  SND.on = null;
  if (!sndWanted() || !SH.raw || !S.me) return;
  var on = (SND.on = {
    id: id,
    bid: bid,
    sid: uid(),
    parts: 0,
    bytes: 0,
    save: Promise.resolve(),
    why: '',
    done: null,
  });
  on.ready = navigator.mediaDevices.getUserMedia({ audio: true }).then(
    function (st) {
      sndSet('yes');
      on.st = st;
      if (on.ended) return sndFree(st);
      return sndUse().then(function (used) {
        if (on.ended || used < SND.max) return on.ended ? sndFree(st) : sndRecord(on, st);
        sndFree(st);
        on.why = 'The space for sound is full, so only words were kept.';
      });
    },
    function () {
      sndSet('');
      on.why = 'The microphone is not allowed here, so there is no sound.';
      /* with no dictation either, there is nothing left to record */
      if (!S.dict) voStop();
    },
  );
  on.ready.catch(function () {
    on.why = 'The sound could not be kept.';
  });
}
function sndRecord(on, st) {
  var type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(function (t) {
      return MediaRecorder.isTypeSupported(t);
    }),
    rec = new MediaRecorder(st, Object.assign({ audioBitsPerSecond: SND.rate }, type ? { mimeType: type } : {}));
  on.type = rec.mimeType || type;
  on.off = voSecs();
  on.t0 = now();
  on.rec = rec;
  on.done = new Promise(function (ok) {
    rec.onstop = ok;
    rec.onerror = function () {
      on.why = 'The sound stopped early.';
      ok();
    };
  });
  rec.ondataavailable = function (e) {
    if (e.data && e.data.size) sndPart(on, e.data);
  };
  rec.start(SND.slice);
}
/* saves one part, then says so in the list. A part that fails is tried once more; after that the sound ends there. */
function sndPart(on, blob) {
  var i = on.parts++;
  on.bytes += blob.size;
  on.save = on.save.then(function () {
    if (on.broken) return;
    return sndB64(blob).then(function (b64) {
      var put_ = function () {
        return SH.raw.doc(sndPath(on.sid, i)).set({ sid: on.sid, part: i, b64: b64, updatedAt: now() });
      };
      return put_()
        .catch(put_)
        .then(function () {
          on.kept = i + 1;
          return sndIndex(on.sid).set(sndEntry(on, true));
        })
        .catch(function () {
          on.broken = true;
          on.why = i ? 'Part of the sound could not be kept.' : 'The sound could not be kept.';
        });
    });
  });
}
function sndEntry(on, open) {
  return {
    note: on.id,
    bid: on.bid,
    at: on.t0,
    seen: now(),
    parts: on.kept || 0,
    bytes: on.bytes,
    type: on.type,
    off: on.off,
    secs: on.secs || Math.max(0, (now() - on.t0) / 1000),
    open: open,
  };
}
/* ends the sound and ties it to its recording. Resolves to what to say, or nothing. drop: the recording is gone. */
function sndEnd(id, bid, drop) {
  var on = SND.on;
  SND.on = null;
  if (!on || on.bid !== bid) return Promise.resolve('');
  on.ended = true;
  if (on.t0) on.secs = Math.round((now() - on.t0) / 100) / 10;
  if (on.rec && on.rec.state !== 'inactive') on.rec.stop();
  return Promise.resolve(on.ready)
    .catch(function () {})
    .then(function () {
      return on.done;
    })
    .then(function () {
      if (on.st) sndFree(on.st);
      return on.save;
    })
    .then(function () {
      if (!on.kept || drop) return on.why;
      return sndTie(id, bid, sndEntry(on, false), on.sid).then(function () {
        return sndIndex(on.sid)
          .set(sndEntry(on, false))
          .then(function () {
            return on.why;
          });
      });
    })
    .catch(function () {
      return 'The sound could not be kept.';
    });
}
/* a recording with sound and no words is still a recording */
function sndTie(id, bid, x, sid) {
  var a = {
    sid: sid,
    parts: x.parts,
    type: x.type,
    bytes: x.bytes,
    secs: Math.round(x.secs * 10) / 10,
    off: x.off || 0,
  };
  return pzEdit(id, function (body) {
    var i = cardAt(body, bid);
    if (i < 0) {
      i = body.length;
      body.push({ id: bid, t: 'voice', at: x.at, secs: 0, p: [] });
    }
    body[i] = Object.assign({}, body[i], {
      a: a,
      secs: Math.max(body[i].secs, Math.round((a.off + a.secs) * 10) / 10),
    });
    return body;
  });
}

/* ---------- reading it back ---------- */
function sndUrl(a) {
  if (SND.urls[a.sid]) return Promise.resolve(SND.urls[a.sid]);
  var jobs = [];
  for (var i = 0; i < a.parts; i++) jobs.push(SH.raw.doc(sndPath(a.sid, i)).get());
  return Promise.all(jobs).then(function (sns) {
    var bits = sns.map(function (sn) {
      var x = sn && sn.exists ? sn.data() : null;
      if (!x || typeof x.b64 !== 'string')
        throw new Error('The sound is not here. Only the person who recorded it has it.');
      return sndBytes(x.b64);
    });
    var blob = new Blob(bits, { type: a.type });
    return (SND.urls[a.sid] = URL.createObjectURL(blob));
  });
}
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

/* ---------- space, and tidying up ---------- */
/* bytes of kept sound as stored: text takes a third more than the sound */
function sndUse() {
  return sndList().then(
    function (l) {
      return l.reduce(function (n, x) {
        return n + Math.round(((x.bytes || 0) * 4) / 3);
      }, 0);
    },
    function () {
      return 0;
    },
  );
}
/* the sounds that some note still points at, in any workspace or the recycle bin */
function sndHeld() {
  return binLoad().then(function (rows) {
    var held = {};
    (S.els || [])
      .concat(
        rows.map(function (r) {
          return r.data || {};
        }),
      )
      .forEach(function (n) {
        (Array.isArray(n.body) ? n.body : []).forEach(function (b) {
          if (b && b.a && b.a.sid) held[b.a.sid] = 1;
        });
      });
    return held;
  });
}
/* A sound cut off by a closed page is tied to its note again. One that no note has pointed at for 30 days goes. */
function sndTidy() {
  if (!SH.raw || !S.me || !plcLoaded() || Object.keys(S.storeErr || {}).length) return Promise.resolve();
  return Promise.all([sndList(), sndHeld()]).then(function (r) {
    return r[0].reduce(function (job, x) {
      return job.then(function () {
        return sndTidyOne(x, r[1][x.sid]);
      });
    }, Promise.resolve());
  });
}
function sndTidyOne(x, held) {
  var ix = sndIndex(x.sid);
  if (held) return x.lost ? ix.update({ lost: 0 }) : null;
  if (x.open && now() - (x.seen || 0) < SND.stale) return null;
  if (x.open && x.parts && recNow('boardels', x.note))
    return sndTie(x.note, x.bid, x, x.sid).then(function () {
      return ix.update({ open: false });
    });
  if (!x.lost) return ix.update({ lost: now(), open: false });
  if (now() - x.lost < SND.keep) return null;
  var parts = [];
  for (var i = 0; i < x.parts; i++) parts.push(sndPath(x.sid, i));
  return inChunks(parts, function (p) {
    return SH.raw.doc(p).delete();
  }).then(function () {
    return ix.delete();
  });
}
(function () {
  setTimeout(function () {
    sndTidy().catch(function (e) {
      writeFailed('Tidying kept sound', e, true);
    });
  }, SND.clean);
  /* the switch sits under the buttons, where the browser can record at all */
  var bar = pzBar;
  pzBar = function () {
    var el = bar.apply(this, arguments);
    if (!sndCan()) return el;
    var c = h('input', { type: 'checkbox', id: 'tkPzSound' });
    c.checked = !!sndGet();
    c.addEventListener('change', function () {
      sndTurn(c.checked).then(function () {
        c.checked = !!sndGet();
      });
    });
    el.append(h('label', { class: 'tk-pzsound' }, c, h('span', { text: 'Keep the sound when I talk' })));
    return el;
  };
  if (window.__calls && window.__store) window.__snd = { tidy: sndTidy, set: SND };
})();
