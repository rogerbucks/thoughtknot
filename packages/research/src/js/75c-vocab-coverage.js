/* ---------- vocabulary health check, second part (spec/25) ----------
   Four more signals: crowded or empty categories, vague links, thin crosswalks, and searches that find nothing.
   Each adds findings to the check in the same shape, with a cost and a place to fix it. Nothing here changes a
   record. */
VH_SIGS.push(
  ['cat', 'Crowded or empty categories'],
  ['vague', 'Vague links'],
  ['cover', 'Low crosswalk coverage'],
  ['nofind', 'Searches that find nothing'],
);
Object.assign(VH_COST, { crowded: 6, empty: 2, vague: 5, cover: 6, nofind: 3 });
var VC = { crowdMin: 10, crowdShare: 0.6, kids: 12, vagueMin: 8, vagueShare: 0.4, coverMin: 5, coverShare: 0.5 };
var VC_VAGUE =
  /^(references|related|related to|is related to|relates to|associated with|is associated with|linked to)$/;

function vcPct(n, of) {
  return Math.round((100 * n) / of) + '%';
}
function vcKind(id) {
  var k = KINDS.filter(function (x) {
    return x[0] === id;
  })[0];
  return k ? k[1] : id;
}
/* a choice that holds most of a field's values tells a reader little; one that holds none may not be needed */
function vcChoices(t) {
  var out = [],
    vocab = vocabsOf(t).home || (isVocab(t) ? t.id : ''),
    its = (S.items || []).filter(function (i) {
      return i.topic === t.id;
    });
  KINDS.forEach(function (k) {
    var mine = its.filter(function (i) {
      return i.kind === k[0];
    });
    extraFields(k[0]).forEach(function (f) {
      if (f.type !== 'select') return;
      var opts = f.options || [],
        by = {},
        filled = 0;
      mine.forEach(function (i) {
        var v = String(fval(i, f)).trim();
        if (!v) return;
        filled++;
        (by[v] = by[v] || []).push(i);
      });
      if (filled < VC.crowdMin) return;
      var add = function (what, val, ids, cost, text) {
        out.push({
          sig: 'cat',
          key: vhKey(what, [k[0], f.id, val.toLowerCase()]),
          vocab: vocab,
          kind: k[0],
          field: f.id,
          value: val,
          ids: ids,
          cost: cost,
          text: text,
          act: {
            label: 'Edit choices',
            run: function () {
              fieldsPanel(k[0]);
            },
          },
        });
      };
      opts.forEach(function (val) {
        // a catch-all choice has its own signal
        if (VH_CATCH.test(String(val).trim())) return;
        var g = by[val] || [];
        if (!g.length)
          add(
            'empty',
            val,
            [],
            VH_COST.empty,
            '"' + val + '" is a choice of ' + f.label + ' that none of ' + filled + ' ' + k[1] + ' use. Retire it?',
          );
        else if (opts.length >= 3 && g.length >= VC.crowdMin && g.length / filled >= VC.crowdShare)
          add(
            'crowded',
            val,
            g.map(function (i) {
              return i.id;
            }),
            VH_COST.crowded,
            '"' +
              val +
              '" holds ' +
              g.length +
              ' of ' +
              filled +
              ' ' +
              k[1] +
              ' (' +
              vcPct(g.length, filled) +
              ') in ' +
              f.label +
              '. Split it?',
          );
      });
    });
  });
  return out;
}
/* a concept with a long flat list under it needs a level between */
function vcTrees(scope) {
  var out = [];
  scope.forEach(function (vid) {
    var cs = conceptsOf(vid);
    Object.keys(TREE_MODES).forEach(function (mode) {
      var par = treeParents(cs, mode),
        kids = {};
      Object.keys(par).forEach(function (c) {
        par[c].forEach(function (p) {
          (kids[p] = kids[p] || []).push(c);
        });
      });
      Object.keys(kids)
        .sort()
        .forEach(function (p) {
          if (kids[p].length <= VC.kids) return;
          out.push({
            sig: 'cat',
            key: vhKey('kids', [mode, p]),
            vocab: vid,
            ids: [p],
            cost: VH_COST.crowded,
            text:
              kids[p].length +
              ' concepts sit directly under ' +
              vLabel(conceptById(p)) +
              ' in ' +
              vocabById(vid).name +
              '. Group them under a few narrower concepts?',
            act: {
              label: 'Show tree',
              run: function () {
                treePanel(vid);
              },
            },
          });
        });
    });
  });
  return out;
}
/* a link that only says two things are related hides how */
function vcVague(t, scope) {
  var out = [];
  [t.id]
    .concat(
      scope.filter(function (v) {
        return v !== t.id;
      }),
    )
    .forEach(function (tid) {
      var all = (S.rels || []).filter(function (r) {
          return r.topic === tid;
        }),
        by = {},
        where = vocabById(tid);
      all.forEach(function (r) {
        var l = String(r.label || '')
          .toLowerCase()
          .trim();
        if (VC_VAGUE.test(l)) (by[l] = by[l] || []).push(r);
      });
      Object.keys(by)
        .sort()
        .forEach(function (l) {
          var n = by[l].length;
          if (n < VC.vagueMin || n / all.length < VC.vagueShare) return;
          out.push({
            sig: 'vague',
            key: vhKey('vague', [tid, l]),
            vocab: where ? tid : vocabsOf(t).home,
            ids: [],
            cost: VH_COST.vague,
            text:
              '"' +
              l +
              '" is ' +
              n +
              ' of ' +
              all.length +
              ' links (' +
              vcPct(n, all.length) +
              ') in ' +
              (where ? where.name : 'this workspace') +
              '. A more exact link says how two things connect.',
          });
        });
    });
  return out;
}
/* how much of a reference vocabulary is mapped to the home one, by either kind of crosswalk link */
function vcCover(t) {
  var home = vocabsOf(t).home,
    out = [];
  if (!home || !vocabById(home)) return out;
  var ours = conceptsOf(home),
    links = (S.rels || []).filter(isXLink);
  vocabOrder(t).forEach(function (vid) {
    if (vid === home) return;
    var cs = conceptsOf(vid),
      side = {},
      done = {};
    if (cs.length < VC.coverMin) return;
    ours.forEach(function (c) {
      side[c.id] = 1;
    });
    cs.forEach(function (c) {
      side[c.id] = 2;
    });
    // one look-up per link, as a standard can hold thousands of concepts
    links.forEach(function (r) {
      if (side[r.from] && side[r.to] && side[r.from] !== side[r.to]) done[r.from] = done[r.to] = 1;
    });
    var left = cs.filter(function (c) {
        return !done[c.id];
      }),
      n = cs.length - left.length;
    if (n / cs.length >= VC.coverShare) return;
    out.push({
      sig: 'cover',
      key: vhKey('cover', [home, vid]),
      vocab: vid,
      ids: left.slice(0, 20).map(function (c) {
        return c.id;
      }),
      cost: VH_COST.cover,
      text:
        n +
        ' of ' +
        cs.length +
        ' concepts (' +
        vcPct(n, cs.length) +
        ') in ' +
        vocabById(vid).name +
        ' are linked to ' +
        vocabById(home).name +
        '. Not linked yet (' +
        left.length +
        '):',
      names: left.map(vLabel),
      act: {
        label: 'Crosswalk',
        run: function () {
          crosswalkPanel(home, vid);
        },
      },
    });
  });
  return out;
}
/* ---- searches that find nothing ----
   Kept in this browser only, never in the store. A word counts from its second search, so a slip of the keys is not a
   finding. It drops out as soon as a record or a vocabulary has it. */
var VC_MISS = 'rb.nofind',
  VC_MISS_MAX = 40;
function missesAll() {
  try {
    var v = JSON.parse(localStorage.getItem(VC_MISS) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch (e) {
    return {};
  }
}
function noteMiss(q) {
  var w = sqFold(q).replace(/"/g, '').replace(/\s+/g, ' ').trim();
  if (!T || !w || w.length < 2 || w.length > 60 || SQ.mode !== 'exact' || (SQ.scope !== 'ws' && SQ.scope !== 'app'))
    return;
  if (sqExact(sqScope().recs, q).length) return;
  var all = missesAll(),
    mine = (all[T.id] || []).filter(function (m) {
      return m && m.w;
    }),
    was = mine.filter(function (m) {
      return m.w === w;
    })[0];
  mine = [{ w: w, n: (was ? was.n : 0) + 1 }].concat(
    mine.filter(function (m) {
      return m !== was;
    }),
  );
  all[T.id] = mine.slice(0, VC_MISS_MAX);
  try {
    localStorage.setItem(VC_MISS, JSON.stringify(all));
  } catch (e) {}
}
/* add the word as another name: the person picks what it means, and it becomes a proposal */
function missForm(word) {
  var cs = [];
  vhScope(T).forEach(function (v) {
    cs = cs.concat(conceptsOf(v));
  });
  if (!cs.length) {
    toast('No vocabulary has a concept to add it to yet.');
    return;
  }
  openForm(
    'What does "' + word + '" mean here?',
    [
      {
        id: 'concept',
        label: 'It is another name for',
        type: 'select',
        options: cs.map(function (c) {
          return [c.id, vLabel(c) + ' \u00b7 ' + vocabById(c.topic).name];
        }),
      },
    ],
    'Suggest it',
    function (v) {
      return proposeFixes(
        [{ type: 'add_aka', concept: v.concept, word: word, why: 'People search for it and find nothing.' }],
        'you',
        T,
      ).then(function (r) {
        if (r.errors.length) throw new Error(r.errors[0]);
        setTimeout(healthPanel, 60);
        /* the panel takes this form's place, so the form must not close the dialog after it opens */
        return false;
      });
    },
  );
}
function vcMisses(t) {
  var one = {};
  one[t.id] = 1;
  var hit = (missesAll()[t.id] || []).filter(function (m) {
    return m && m.n >= 2 && typeof m.w === 'string';
  });
  if (!hit.length) return [];
  var recs = sqRecords(one);
  return hit
    .filter(function (m) {
      return !vhKnown(m.w, t) && !sqExact(recs, m.w).length;
    })
    .map(function (m) {
      return {
        sig: 'nofind',
        key: vhKey('nofind', [m.w]),
        vocab: vocabsOf(t).home,
        word: m.w,
        ids: [],
        cost: VH_COST.nofind,
        text:
          'You searched for "' + m.w + '" ' + m.n + ' times and found nothing. Is it another name for something here?',
        act: {
          label: 'Add as another name',
          run: function () {
            missForm(m.w);
          },
        },
      };
    });
}
/* dismissing a search forgets it here: the word must not reach the store through the list of dismissed findings */
(function () {
  var was = dismissFinding;
  dismissFinding = function (key, t) {
    if (key.indexOf('nofind:') !== 0) return was.apply(this, arguments);
    var all = missesAll(),
      id = (t || T).id;
    all[id] = (all[id] || []).filter(function (m) {
      return m && vhKey('nofind', [m.w]) !== key;
    });
    try {
      localStorage.setItem(VC_MISS, JSON.stringify(all));
    } catch (e) {}
    return Promise.resolve();
  };
})();
VH_MORE.push(function (t, scope) {
  return vcChoices(t).concat(vcTrees(scope), vcVague(t, scope), vcCover(t), vcMisses(t));
});
/* Claude reads the new signals with the old ones. Searches stay on this device, so they are left out of what it gets. */
editTool('get_vocabulary_health', function (x) {
  return Object.assign({}, x, {
    description:
      x.description +
      ' It also finds crowded or empty categories, vague links used too often, and reference vocabularies with few crosswalk links. A crowded choice can be split with split_other.',
  });
});
