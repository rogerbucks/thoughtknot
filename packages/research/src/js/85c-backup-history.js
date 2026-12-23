/* ---------- the recycle bin and earlier versions in the backup file (spec/18) ----------
 A backup file holds two more lists beside the records: bin and versions.
 They are what is in the recycle bin, and the earlier versions of each record.
 A file without them, from before this, restores as it always did. An older app reads the
 records of a newer file and skips both lists.
 A restore only adds to them. It never replaces a copy the store holds, so a restore that stops midway leaves nothing
 wrong, and running it again adds the rest. They are written after the records, outside the change journal. */
var BKH = { most: 60 * 1024 * 1024, sets: ['bin', 'versions'] };
function bkhPath(set, home, id) {
  return (home === 's' ? sPath(set) : pPath(set)) + '/' + id;
}
/* Every stored copy of one kind, from both stores. It fails when a store cannot be read whole: a file must never look
   complete when it is not. */
function bkhRead(set) {
  var one = function (home) {
    return SH.raw
      .collection(home === 's' ? sPath(set) : pPath(set))
      .get()
      .then(function (sn) {
        if (sn.metadata && sn.metadata.fromCache) throw new Error('not read whole');
        return (sn.docs || []).map(function (d) {
          return { id: d.id, home: home, data: d.data() || {} };
        });
      });
  };
  return Promise.all([one('p'), bkSeesShared() ? one('s') : []]).then(function (r) {
    return r[0].concat(r[1]);
  });
}
/* resolves to {bin, versions, left}; left names what could not be read */
function bkhCollect() {
  var out = { bin: [], versions: [], left: [] };
  if (!SH.raw || !S.me) return Promise.resolve(out);
  return Promise.all(
    BKH.sets.map(function (set) {
      return Promise.resolve(set)
        .then(bkhRead)
        .then(
          function (rows) {
            out[set] = rows;
          },
          function () {
            out.left.push(set);
          },
        );
    }),
  ).then(function () {
    return out;
  });
}
function bkhNames(sets) {
  return sets
    .map(function (s) {
      return s === 'bin' ? 'the recycle bin' : 'earlier versions';
    })
    .join(' and ');
}
/* The text of the file. When it would be too big to restore, the earlier versions are left out, and then the bin. */
function bkhText(b, x) {
  var full = Object.assign({}, b, { bin: x.bin, versions: x.versions }),
    left = x.left.slice(),
    text = JSON.stringify(full),
    big = function () {
      return jSize(text) > BKH.most;
    };
  ['versions', 'bin'].forEach(function (set) {
    if (!full[set].length || !big()) return;
    full[set] = [];
    left.push(set);
    text = JSON.stringify(full);
  });
  return {
    text: text,
    note:
      (left.length ? ' It does not hold ' + bkhNames(left) + '.' : '') +
      (big() ? ' It is too big to restore in one go. Export big workspaces one by one as well.' : ''),
  };
}

/* ---------- reading them back ---------- */
/* A file is data. Each row must be a copy this app could have made, at the id it would have. Only the fields such a copy
   has are taken, since readers of the bin and the history put a row's own fields over its address. */
var BKH_FIELDS = {
  bin: 'inBin batch label at by src c rid home topic topicName data',
  versions: 'ver key c rid topic rev at by src act fields data restore',
};
function bkhOk(set, r) {
  var d = r && r.data;
  if (!d || typeof d !== 'object' || Array.isArray(d) || (r.home !== 'p' && r.home !== 's')) return null;
  if (!KEYOF[d.c] || !bkId(d.rid) || !d.data || typeof d.data !== 'object' || Array.isArray(d.data)) return null;
  if (typeof d.at !== 'number' || !(d.at >= 0 && d.at <= now() + 86400000)) return null;
  var key = verKey(d.c, d.rid),
    ok =
      set === 'bin'
        ? d.inBin === true && binOn(d.c) && d.home === r.home && bkId(d.batch) && r.id === d.batch + '.' + key
        : d.ver === true &&
          verOn(d.c) &&
          d.key === key &&
          Number.isInteger(d.rev) &&
          d.rev >= 0 &&
          r.id === key + '~' + (d.rev % VER.keep);
  if (!ok || (d.fields !== undefined && !Array.isArray(d.fields))) return null;
  var data = {};
  BKH_FIELDS[set].split(' ').forEach(function (k) {
    if (d[k] !== undefined) data[k] = d[k];
  });
  data.data = verClean(d.data);
  return { id: r.id, home: r.home, data: data };
}
function bkhParse(b, out) {
  BKH.sets.forEach(function (set) {
    var all = Array.isArray(b[set]) ? b[set] : [];
    out[set] = all
      .map(function (r) {
        return bkhOk(set, r);
      })
      .filter(Boolean);
    out.bad += all.length - out[set].length;
  });
  return out;
}
/* The ids the store holds now. A list that cannot be read is null, and then nothing of it is added. */
function bkhHave() {
  return bkhCollect().then(function (x) {
    var have = {};
    BKH.sets.forEach(function (set) {
      if (x.left.indexOf(set) >= 0) return (have[set] = null);
      have[set] = {};
      x[set].forEach(function (r) {
        have[set][bkhPath(set, r.home, r.id)] = 1;
      });
    });
    return have;
  });
}
/* What a restore adds, given the steps it takes for the records. A deleted record comes back to the bin only while it
   would still be kept, and only when the record itself is not there. A version comes back only for a record that is
   there, in the bin or restored. It never takes the place of one the store holds or is about to write. */
function bkhPlan(b, ops, have) {
  var there = {},
    taken = {},
    out = { rows: [], bin: 0, versions: 0, bad: 0, left: [] };
  ops.forEach(function (op) {
    var p = binPathParts(op.set);
    if (!p) return;
    /* the history and the bin know a note kept with the items as a note (21za) */
    var c = p.c === 'items' && oneIsNote(op.data) ? 'boardels' : p.c;
    there[c + '/' + p.id] = 1;
    /* a save keeps the copy before it too, when that is not yet a version */
    [op, op.undo].forEach(function (o) {
      if (o && o.data) taken[verPath(p.home, c, p.id, o.data.rev)] = 1;
    });
  });
  BKH.sets.forEach(function (set) {
    if (!have || !(b[set] || []).length) return;
    if (!have[set]) return out.left.push(set);
    (b[set] || []).forEach(function (r) {
      var d = r.data,
        path = bkhPath(set, r.home, r.id),
        key = d.c + '/' + d.rid,
        live = there[key] || recNow(d.c, d.rid);
      /* a run cut off midway left the deleted record in the bin: its versions still have to follow */
      if (set === 'bin' && have.bin[path]) there['bin:' + key] = 1;
      if (have[set][path] || taken[path] || (r.home === 's' && !bkSeesShared())) return;
      if (set === 'bin' ? live || now() - (d.at || 0) > BIN.keep : !live && !there['bin:' + key]) return;
      try {
        bkAs(function () {
          validateRec(d.c, Object.assign({ id: d.rid }, bkTrust(Object.assign({}, d.data))), set === 'versions');
          validateRec(set, Object.assign({}, d), true);
        });
      } catch (e) {
        out.bad++;
        return;
      }
      if (set === 'bin') there['bin:' + key] = 1;
      out[set]++;
      out.rows.push({ path: path, data: d });
    });
  });
  return out;
}
/* Adds the rows. Each address is read again just before, since another window can have filled it meanwhile.
   Resolves to {done: rows, bad: how many failed}. */
function bkhWrite(rows) {
  var done = [],
    bad = 0;
  return inChunks(rows, function (r) {
    var ref = SH.raw.doc(r.path);
    return ref
      .get()
      .then(function (sn) {
        if (sn && sn.exists) return;
        return ref.set(r.data).then(function () {
          done.push(r);
        });
      })
      .catch(function (e) {
        bad++;
        writeFailed('Putting back the recycle bin and versions', e, true);
      });
  }).then(function () {
    BIN.rows = null;
    return { done: done, bad: bad };
  });
}
/* The Undo of a restore takes away what it added here too, but not a version saved in the same place since. */
function bkhBack(rows) {
  return inChunks(rows, function (r) {
    var ref = SH.raw.doc(r.path);
    return ref
      .get()
      .then(function (sn) {
        var cur = sn && sn.exists ? sn.data() || {} : null;
        return cur && cur.at === r.data.at && cur.rev === r.data.rev ? ref.delete() : null;
      })
      .catch(function (e) {
        writeFailed('Undo of a restore', e, true);
      });
  }).then(function () {
    BIN.rows = null;
  });
}
/* A note kept with the items reads as missing at its items path (21za). A restore writes it there, so while it runs, and
   while its Undo does, those paths read as they are. */
function bkhAsStored(ops, run) {
  var paths = ops
    .filter(function (op) {
      var o = oneParts(stepPath(op));
      return !!o && o.k === 'items' && (oneIsNote(op.data) || oneIsNote(op.undo && op.undo.data));
    })
    .map(stepPath);
  paths.forEach(function (p) {
    ONE.real[p] = 1;
  });
  var done = function () {
    paths.forEach(function (p) {
      delete ONE.real[p];
    });
  };
  return Promise.resolve()
    .then(run)
    .then(
      function (x) {
        done();
        return x;
      },
      function (e) {
        done();
        throw e;
      },
    );
}
