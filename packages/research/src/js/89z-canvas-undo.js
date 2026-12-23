/* Canvas, Undo and Redo, part 2 of 2 (spec/40). Every change the person makes on a canvas can be taken back, step by
   step, and made again. One press or key is one step. A step never writes over what someone else changed since. */
var CVU = { by: {}, press: 0, seen: 0, off: 0, busy: [], at: null, toast: null, max: 50, wait: 1500 };

/* ---------- what a step holds ---------- */
/* the steps of the canvas in view: {undo: [], redo: []}. A step is {label, press, parts: [{ops, log}]}. */
function cvSteps() {
  var k = uiPlace();
  return (CVU.by[k] = CVU.by[k] || { undo: [], redo: [] });
}
function cvOpPath(op) {
  return op.set || op.upd || op.del;
}
/* true for a change the person makes to what a canvas shows. Claude's own writes and the sync are not theirs to undo. */
function cvIsStep(ops) {
  if (CVU.off || !uiNew() || !T || !(CVU.at || uiBoard()) || writeSrc() !== 'you') return false;
  return (ops || []).some(function (op) {
    var p = binPathParts(cvOpPath(op));
    return p && (p.c === 'boardels' || p.c === 'layout' || p.c === 'layouts');
  });
}
function cvLabel(op) {
  var p = binPathParts(cvOpPath(op)),
    d = op.data || {};
  if (op.del) return 'Delete';
  if (p && p.c === 'boardels' && op.undo && op.undo.del) return 'Add';
  if ('text' in d && !('x' in d)) return 'Edit';
  if ('w' in d || 'h' in d || 'minW' in d) return 'Resize';
  return 'x' in d ? 'Move' : 'Change';
}
/* keeps a write as a step once it has landed. What one press did is one step, however many writes it took. */
function cvKeep(ops, label, job) {
  var s = CVU.at ? CVU.at.steps : cvSteps(),
    press = CVU.at ? CVU.at.press : CVU.press,
    wait = job.then(
      function (log) {
        /* the board draws the buttons again with the next drawing; a step may be the first */
        var top = s.undo[s.undo.length - 1],
          part = { ops: ops, log: Array.isArray(log) ? log : ops };
        s.redo = [];
        if (top && top.press === press) top.parts.push(part);
        else s.undo.push({ label: label, press: press, parts: [part] });
        if (s.undo.length > CVU.max) s.undo.shift();
        CVU.last = now();
        cvUndoBar();
      },
      function () {},
    );
  CVU.busy.push(wait);
  wait.then(function () {
    CVU.busy.splice(CVU.busy.indexOf(wait), 1);
  });
}

/* ---------- Undo and Redo ---------- */
/* a place kept on this screen for an item goes with its record, or the item would stay where it was */
function cvForget(ops) {
  ops.forEach(function (op) {
    var p = binPathParts(cvOpPath(op));
    if (p && p.c === 'layout') delete S.tmpPos[p.id];
  });
}
/* a write of the history's own is no new step; what the person does meanwhile still is */
function cvOwnWrite(fn) {
  CVU.off++;
  try {
    return fn();
  } finally {
    CVU.off--;
  }
}
function cvPartBack(part) {
  return cvReady(function () {
    return cvBackLog(part);
  }).then(function (log) {
    if (!log) throw new Error('changed');
    return cvOwnWrite(function () {
      return undoOps(log);
    }).then(function () {
      cvForget(log);
    });
  });
}
function cvPartAgain(part, label) {
  return cvReady(function () {
    return cvAgainOps(part);
  }).then(function (ops) {
    if (!ops) throw new Error('changed');
    return cvOwnWrite(function () {
      return runOps(ops, label);
    }).then(function (log) {
      part.ops = ops;
      part.log = log;
      cvForget(ops);
    });
  });
}
/* All of a step or none of it: when one part cannot turn, the parts already turned go the other way again. */
function cvTurnAll(e, back) {
  var did = [],
    turn = function (part, b) {
      return b ? cvPartBack(part) : cvPartAgain(part, e.label);
    };
  return (back ? e.parts.slice().reverse() : e.parts)
    .reduce(function (p, part) {
      return p.then(function () {
        return turn(part, back).then(function () {
          did.unshift(part);
        });
      });
    }, Promise.resolve())
    .catch(function (err) {
      return did
        .reduce(function (p, part) {
          return p.then(function () {
            return turn(part, !back);
          });
        }, Promise.resolve())
        .then(function () {
          throw err;
        });
    });
}
/* one step back, or again. Steps wait for each other and for saves on their way, so quick presses all count. */
function cvStep(back) {
  cvNudged();
  var s = cvSteps(),
    job = Promise.all(CVU.busy.slice()).then(function () {
      var from = back ? s.undo : s.redo,
        e = from.pop();
      if (!e) {
        toast(back ? 'Nothing more to undo on this canvas.' : 'Nothing to redo.');
        return;
      }
      return cvTurnAll(e, back).then(
        function () {
          e.press = -1;
          (back ? s.redo : s.undo).push(e);
          bev('You ' + (back ? 'undid' : 'made again') + ': ' + e.label);
          toast(e.label + (back ? ' undone.' : ' done again.'));
          render();
          cvUndoBar();
        },
        function (err) {
          cvUndoBar();
          if (err && err.message !== 'changed') {
            from.push(e);
            throw err;
          }
          toast('This was changed since, so it was left as it is.');
          render();
        },
      );
    });
  var wait = job.catch(function () {});
  CVU.busy.push(wait);
  wait.then(function () {
    CVU.busy.splice(CVU.busy.indexOf(wait), 1);
  });
  return job.catch(handleErr);
}
/* a message's own Undo took back a step: it is the next one to redo */
function cvTookBack(match) {
  var s = cvSteps();
  for (var i = s.undo.length - 1; i >= 0; i--)
    if (match(s.undo[i])) {
      s.redo.push(s.undo.splice(i, 1)[0]);
      break;
    }
  cvUndoBar();
}
/* the latest message offers an Undo that belongs to no step here, such as a changed status: that one comes first */
function cvToastFirst() {
  var b = document.querySelector('#toast button');
  return !!b && /Undo/.test(b.textContent) && !CVU.ours;
}

/* ---------- the buttons: beside the zoom on a computer, in Tools on a phone ---------- */
var cvMod = MAC ? '\u2318' : 'Ctrl+';
function cvUndoBar() {
  var z = document.getElementById('tkZoom');
  if (!z || !uiBoard()) return;
  var s = cvSteps(),
    one = function (id, icon, label, key, back, n) {
      var b = document.getElementById(id);
      if (!b) {
        b = ibtn({
          icon: icon,
          label: label,
          key: key,
          id: id,
          onclick: function () {
            cvStep(back);
          },
        });
      }
      b.setAttribute('aria-disabled', n ? 'false' : 'true');
      return b;
    };
  z.setAttribute('aria-label', 'Undo and zoom');
  z.prepend(
    one('tkUndo', 'undo', 'Undo', cvMod + 'Z', true, s.undo.length),
    one('tkRedo', 'redo', 'Redo', cvMod + 'Shift+Z', false, s.redo.length),
    document.getElementById('tkUndoSep') || h('span', { class: 'tk-docksep', id: 'tkUndoSep' }),
  );
}
(function () {
  /* A move can wait for the one before it to be saved, and the person may open another page meanwhile. Its step belongs
     to the page and the press it was made with. */
  var write = cvWrite;
  cvWrite = function (list, c, save) {
    var at = uiBoard() ? { steps: cvSteps(), press: CVU.press } : null;
    return write.call(this, list, c, function () {
      var was = CVU.at;
      CVU.at = at;
      try {
        return save();
      } finally {
        CVU.at = was;
      }
    });
  };
  /* the other half of the Undo icon */
  ICONS.redo = 'M15 14l5-5l-5-5M20 9H9a5 5 0 0 0 0 10h3';
  var run = runOps;
  /* the places a board's first open gives its items are the app's, not a step to take back */
  var placeAll = placeFlush;
  placeFlush = function () {
    var self = this,
      a = arguments;
    return cvOwnWrite(function () {
      return placeAll.apply(self, a);
    });
  };
  runOps = function (ops, label) {
    CVU.seen++;
    var mine = cvIsStep(ops),
      job = run.apply(this, arguments);
    if (mine) cvKeep(ops, label || 'Change', job);
    return job;
  };
  /* single saves become steps too, unless the save went on as a many-record change, which is one already */
  var single = function (save, op) {
    return function (c, id, data) {
      if (CVU.off && !CVU.toast) return save.apply(this, arguments);
      var n = CVU.seen,
        old = recNow(c, id),
        what = op(c, id, data ? Object.assign({}, data) : null, old),
        mine = cvIsStep([what]),
        job = save.apply(this, arguments);
      if (CVU.toast && what) CVU.toast.push(cvOpPath(what));
      if (mine && n === CVU.seen) cvKeep([what], cvLabel(what), job);
      return job;
    };
  };
  var path = function (c, id, o) {
    return storePath(c, homeOf(c, id, o)) + '/' + id;
  };
  put = single(put, function (c, id, o, old) {
    var p = path(c, id, o);
    return { set: p, data: o, undo: old ? { set: p, data: bare(old) } : { del: p } };
  });
  patch = single(patch, function (c, id, f, old) {
    var p = path(c, id, old);
    return { upd: p, data: f, undo: { set: p, data: old ? bare(old) : {} } };
  });
  del = single(del, function (c, id, x, old) {
    var p = path(c, id, old);
    return { del: p, undo: { set: p, data: old ? bare(old) : {} } };
  });
  var undo = undoOps;
  undoOps = function (log) {
    var job = undo.apply(this, arguments);
    if (CVU.toast) CVU.took = log;
    if (CVU.off) return job;
    return job.then(function (r) {
      cvTookBack(function (e) {
        return e.parts.length === 1 && e.parts[0].log === log;
      });
      return r;
    });
  };
})();
(function () {
  /* a message's Undo that saves the old values again is a step back, not a new step */
  var said = toastUndo;
  toastUndo = function (msg, fn) {
    CVU.ours = !!cvSteps().undo.length && now() - (CVU.last || 0) < 1000;
    return said.call(this, msg, function () {
      var wrote = (CVU.toast = []);
      CVU.took = null;
      CVU.off++;
      var end = function () {
        CVU.off--;
        CVU.toast = null;
      };
      return Promise.resolve()
        .then(fn)
        .then(
          function (r) {
            end();
            cvTookBack(function (e) {
              return e.parts.some(function (part) {
                return (
                  (CVU.took && part.log === CVU.took) ||
                  (wrote.length &&
                    part.ops.every(function (op) {
                      return wrote.indexOf(cvOpPath(op)) >= 0;
                    }))
                );
              });
            });
            return r;
          },
          function (e) {
            end();
            throw e;
          },
        );
    });
  };
  var keys = cvKeyDown;
  cvKeyDown = function (e, c) {
    var k = e.key.toLowerCase(),
      again = (k === 'z' && e.shiftKey) || (k === 'y' && !e.shiftKey);
    if ((e.metaKey || e.ctrlKey) && (k === 'z' || again)) {
      if (!again && cvToastFirst()) return false;
      cvStep(!again);
      return true;
    }
    return keys.apply(this, arguments);
  };
  /* on a phone they come first in Tools, which stays open for the next press */
  var chips = uiToolChips;
  uiToolChips = function () {
    var list = chips.apply(this, arguments);
    if (!uiPhone() || !uiBoard()) return list;
    var one = function (id, label, back) {
      return {
        id: id,
        icon: id,
        label: label,
        run: function () {
          cvStep(back);
        },
      };
    };
    return [one('undo', 'Undo', true), one('redo', 'Redo', false)].concat(list);
  };
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments);
    if (uiNew()) cvUndoBar();
    return r;
  };
  /* what one press, or one key, set off is one step */
  ['pointerdown', 'pointerup', 'keydown'].forEach(function (t) {
    window.addEventListener(
      t,
      function () {
        CVU.press++;
      },
      true,
    );
  });
})();
