/* ---------- contains change-over menus (spec/36) ----------
 A workspace's menu offers a trial on a private copy. A switched workspace offers going back
 to one container for each note. The work itself is in 21zp. */
ctxAction({
  id: 'ctn.try',
  group: 'c',
  label: 'Try notes inside many notes on a copy\u2026',
  when: function (t) {
    var w = t.kind === 'navws' && topicOf(t.id);
    return !!w && wtCan(w) && w.ctnLinks !== true;
  },
  run: function (t) {
    askConfirm(
      'Try notes inside many notes',
      'This makes a private copy of this workspace and switches only the copy. Your workspace stays as it is. ' +
        'The copy leaves out to-dos, decisions, questions, sources and comments.',
      'Make the copy',
      function () {
        return ctnTryOnCopy(t.id).then(function (id) {
          toast('Trial copy ready: ' + CHG.last.before + ' parts now sit inside their notes by links.');
          S.wantTopic = id;
          save();
          go('overview');
        });
      },
    );
  },
});
ctxAction({
  id: 'ctn.back',
  group: 'c',
  label: 'Go back to one container for each note\u2026',
  when: function (t) {
    var w = t.kind === 'navws' && topicOf(t.id);
    return !!w && canChange(w) && w.ctnLinks === true;
  },
  run: function (t) {
    askConfirm(
      'Go back to one container for each note',
      'Each note stays only in the first note it was put in. Notes also held elsewhere leave those other notes.',
      'Go back',
      function () {
        return ctnChangeOver(t.id, true).then(function () {
          toast('Each note is back in one container.');
        });
      },
    );
  },
});
if (window.__calls && window.__store)
  window.__chg = {
    on: function (tid) {
      return ctnChangeOver(tid);
    },
    back: function (tid) {
      return ctnChangeOver(tid, true);
    },
    copy: function (tid) {
      return ctnTryOnCopy(tid);
    },
    menu: function (tid) {
      return ctxItems({ kind: 'navws', id: tid })
        .filter(function (a) {
          return /^ctn\./.test(a.id);
        })
        .map(function (a) {
          return a.label;
        });
    },
    last: function () {
      return CHG.last;
    },
  };
