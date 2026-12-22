/* ---------- Every picture on a canvas in one go (spec/22). ---------- */
/* One picture is read by 84. This runs it over a whole canvas, or the whole workspace, two at a time. It shows how far it
   is, can be stopped, and ends with one Undo. Pictures already read, and not changed since, are left alone. */
var IA_ALL = { on: false, undo: null };

/* A long job over a list: how far it is and a Stop button stay in the message line until it ends. Resolves to how many
   were done. One that fails does not end the others. */
function longJob(doing, list, width, each) {
  var st = { done: 0, failed: 0, stop: false },
    bar = $('#toast'),
    show = function () {
      clearTimeout(toastT);
      bar.replaceChildren(
        doing + ' ' + Math.min(st.done + st.failed + 1, list.length) + ' of ' + list.length + '\u2026 ',
        h('button', {
          type: 'button',
          class: 'btn small',
          text: 'Stop',
          onclick: function () {
            st.stop = true;
            toast('Stopping after this one.');
          },
        }),
      );
    };
  show();
  return pool(list, width, function (x) {
    if (st.stop) return Promise.resolve();
    return Promise.resolve()
      .then(function () {
        return each(x);
      })
      .then(
        function () {
          st.done++;
        },
        function (e) {
          st.failed++;
          st.why = (e && e.message) || 'it did not finish';
        },
      )
      .then(function () {
        if (!st.stop) show();
      });
  }).then(function () {
    return st;
  });
}
function iaTodo(list) {
  return list.filter(function (m) {
    return !imgBlocked(m) && (!iaHas(m) || iaStale(m));
  });
}
function iaPictures(c) {
  return c ? imgsIn(c) : EL.filter(isImg);
}
function iaAll(c) {
  var all = iaPictures(c),
    todo = iaTodo(all),
    n = function (k, word) {
      return k + ' ' + word + (k === 1 ? '' : 's');
    };
  if (IA_ALL.on) return Promise.resolve();
  if (!todo.length) {
    toast(all.length ? 'Every picture here has been read already.' : 'There are no pictures here.');
    return Promise.resolve();
  }
  IA_ALL.on = true;
  IA_ALL.undo = [];
  return longJob('Reading picture', todo, 2, function (m) {
    return iaAnalyse(imgById(m.id) || m);
  }).then(
    function (st) {
      var back = IA_ALL.undo,
        rest = todo.length - st.done - st.failed;
      IA_ALL.on = false;
      IA_ALL.undo = null;
      render();
      var msg =
        'Read ' +
        n(st.done, 'picture') +
        ', saved as not checked.' +
        (st.failed ? ' ' + n(st.failed, 'picture') + ' could not be read: ' + st.why : '') +
        (rest ? ' Stopped with ' + rest + ' left.' : '');
      if (!back.length) return toast(msg);
      toastUndo(msg, function () {
        return Promise.all(
          back.map(function (fn) {
            return fn();
          }),
        ).then(function () {
          toast('Undone.');
        });
      });
    },
    function (e) {
      IA_ALL.on = false;
      IA_ALL.undo = null;
      throw e;
    },
  );
}
/* while the whole canvas is read, each picture's own Undo joins the one at the end */
(function () {
  var one = iaUndoable;
  iaUndoable = function (id, msg, fn) {
    if (!IA_ALL.undo) return one.apply(this, arguments);
    IA_ALL.undo.push(fn);
  };
  var cmds = uiCommands;
  uiCommands = function () {
    var out = cmds.apply(this, arguments);
    var on = uiBoard(),
      add = function (label, c) {
        out.push({
          label: label,
          hint: 'Pictures',
          icon: 'ask',
          run: guard(function () {
            return iaAll(c);
          }),
        });
      };
    if (T && on && imgsIn(on.c).length) add('Analyse all pictures on this canvas', on.c);
    if (T && iaPictures(null).length) add('Analyse all pictures in this workspace', null);
    return out;
  };
})();
ctxAction({
  id: 'board.pictures',
  group: 'b',
  label: function (t) {
    return 'Analyse all ' + imgsIn(ctxBoardC(t)).length + ' pictures here';
  },
  when: function (t) {
    return (t.kind === 'board' || !!imgById(t.id)) && !!t.svg && imgsIn(ctxBoardC(t)).length > 1;
  },
  run: function (t) {
    return iaAll(ctxBoardC(t));
  },
});
