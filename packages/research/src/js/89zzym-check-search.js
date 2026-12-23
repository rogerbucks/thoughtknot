/* ---------- The Check page: searches that run while the person carries on (spec/58, spec/03 section 8). ----------
   A search answers one question. Its items are saved as not checked, the questions it raises join the queue while there
   is room, and the question closes. Nothing here makes anything official. */
var CKS = { drop: {}, all: '', stop: false, line: Promise.resolve() };

function ckSearching(id) {
  return !!S.running[id] && !CKS.drop[id];
}
/* Takes the answer of a question. One at a time, so that two answers never add the same item or overfill the queue.
   Gives the ids of the questions it raised. */
function ckAccept(id) {
  var ws = T.id;
  var run = function () {
    if (!T || T.id !== ws) return [];
    return freshQs().then(function (qs) {
      var q = qs.find(function (x) {
          return x.id === id;
        }),
        r = q && q.result;
      if (!r || q.state === 'answered') return [];
      var room =
        CAP -
        qs.filter(function (x) {
          return x.state !== 'answered' && x.id !== id;
        }).length;
      var fresh = arr(r.items).filter(function (x) {
        return !findItem(x.name);
      }).length;
      var ids = [],
        raised = arr(r.raised).map(function (x) {
          if (x.added || ids.length >= room) return x;
          ids.push({ id: uid(), text: x.text, why: x.why });
          return Object.assign({}, x, { added: true });
        });
      return (arr(r.items).length && !r.itemsSaved ? saveItems(q) : Promise.resolve())
        .then(function () {
          return Promise.all(
            ids.map(function (x, n) {
              return put('questions', x.id, {
                topic: ws,
                text: x.text,
                why: x.why,
                state: 'open',
                createdAt: now() + n,
              });
            }),
          );
        })
        .then(function () {
          CK.held[id] = 'q';
          CK.found[id] = fresh;
          var res = Object.assign({}, r, { raised: raised, itemsSaved: !!r.itemsSaved || arr(r.items).length > 0 });
          return patch('questions', id, { result: res, state: 'answered', fstatus: 'not checked' });
        })
        .then(function () {
          return ids.map(function (x) {
            return x.id;
          });
        });
    });
  };
  var mine = CKS.line.then(run);
  CKS.line = mine.catch(function () {});
  return mine;
}
/* Searches one question and takes its answer, unless the person took the search back meanwhile. */
function ckSearch(q) {
  delete CKS.drop[q.id];
  delete CK.left[q.id];
  if (S.running[q.id]) return Promise.resolve([]);
  return runQuestion(q)
    .then(function () {
      if (CKS.drop[q.id]) {
        delete CKS.drop[q.id];
        return [];
      }
      return ckAccept(q.id);
    })
    .catch(function (e) {
      handleErr(e);
      return [];
    });
}
/* Every open question, four at a time, and then once more for the questions those answers raised. */
function ckSearchAll() {
  if (CKS.all) return Promise.resolve();
  var ws = (CKS.all = T.id);
  CKS.stop = false;
  var round = function (list) {
    var raised = [];
    return pool(list, 4, function (q) {
      if (CKS.stop || !T || T.id !== ws) return Promise.resolve();
      return ckSearch(q).then(function (ids) {
        raised = raised.concat(ids);
      });
    }).then(function () {
      return raised;
    });
  };
  var open = openQs()
    .filter(function (q) {
      return !q.result && !S.running[q.id];
    })
    .sort(ckByAge);
  return round(open)
    .then(function (ids) {
      if (CKS.stop || !ids.length) return;
      return freshQs().then(function (qs) {
        return round(
          qs.filter(function (q) {
            return ids.indexOf(q.id) >= 0;
          }),
        );
      });
    })
    .catch(handleErr)
    .then(function () {
      CKS.all = '';
      render();
    });
}
function freshQs() {
  return S.db
    .collection('questions')
    .where('topic', '==', T.id)
    .get()
    .then(function (sn) {
      return sn.docs.map(function (d) {
        return Object.assign({}, d.data(), { id: d.id });
      });
    });
}
