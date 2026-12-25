/* Missions (spec/65), part 13: private words that a model on this Mac wrote. It may read a private note and put what the
   note says into a question. So whatever it wrote keeps the ids of those notes, in priv. Such words are as private as the
   notes. Before another request holds them, the person is asked about the notes. Never holds for them as well. */

/* the notes behind these records that are still private. A note that is gone stays private. */
function miFrom(list) {
  var seen = {};
  return [].concat
    .apply(
      [],
      list.filter(Boolean).map(function (x) {
        return arr(x.priv);
      }),
    )
    .filter(function (id) {
      var i = recNow('items', id);
      if (seen[id] || (i && !shareBlocked(i))) return false;
      return (seen[id] = true);
    })
    .map(function (id) {
      return { id: id, name: recNow('items', id) || recNow('boardels', id) ? heldName(id) : 'A note that is gone' };
    });
}
/* the records whose notes may all go */
function miLet(list, may) {
  return list.filter(function (x) {
    return !mayLeft(miFrom([x]), may).length;
  });
}
/* what a request about this question, or about the whole mission, would carry */
function miFromAll(m, q, whole) {
  var sc = MI.sc && miSc(m, MI.sc);
  return miFrom(whole ? m.parts.concat(miReal(m), sc) : [q, sc]);
}
/* The question, part or what if that a request is about cannot be left out. Then nothing goes. */
function miMust(list, may, who) {
  var left = mayLeft(miFrom(list), may)[0];
  if (left) throw new Error('Nothing was sent to ' + who + '. A model on this Mac wrote this from “' + left.name + '”.');
}
/* the field to save on a record that takes this draft in */
function miPriv(d, was) {
  var ids = arr(was).concat(arr(d.priv));
  return ids.length
    ? {
        priv: ids.filter(function (x, n) {
          return ids.indexOf(x) === n;
        }),
      }
    : {};
}
/* said under a question */
function miPrivSays(q) {
  var from = miFrom([q]);
  return from.length
    ? h('p', {
        class: 'tk-mimute',
        id: 'tkMiPriv',
        text:
          'Written from ' +
          from
            .map(function (x) {
              return '“' + x.name + '”';
            })
            .join(', ') +
          ' by a model on this Mac. Claude sees this question only with your yes.',
      })
    : null;
}
/* The same words are found outside a mission too, such as in a pasted text (83a). Each note counts once. */
(function () {
  var words = function (x) {
    return [x.text, x.why, x.about, x.note, x.from, x.own].concat(
      x.parts || x.state ? [] : [x.name],
      arr(x.known),
      arr(x.opts).map(function (o) {
        return o.name;
      }),
      arr(x.opts).map(function (o) {
        return o.says;
      }),
      arr(x.opts).map(function (o) {
        return o.good;
      }),
      arr(x.opts).map(function (o) {
        return o.risk;
      }),
    );
  };
  var check = heldCheck;
  heldCheck = function () {
    var was = check.apply(this, arguments),
      mine = {};
    arr(S.mis).forEach(function (rec) {
      [rec].concat(arr(rec.parts), arr(rec.ifs), arr(rec.against)).forEach(function (x) {
        miFrom([x]).forEach(function (n) {
          var at = (mine[n.id] = mine[n.id] || { id: n.id, name: n.name, names: [], texts: [] });
          at.texts = at.texts.concat(words(x).filter(Boolean));
        });
      });
    });
    var ids = Object.keys(mine);
    if (!ids.length) return was;
    return function (text) {
      var list = was ? was.apply(this, arguments) : [],
        plain = heldPlain(text);
      return list.concat(
        ids
          .filter(function (id) {
            return (
              heldHit(plain, [], mine[id].texts) &&
              !list.some(function (x) {
                return x.id === id;
              })
            );
          })
          .map(function (id) {
            return mine[id];
          }),
      );
    };
  };
})();
