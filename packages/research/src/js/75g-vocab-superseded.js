/* ---------- vocabulary health: superseded sources (spec/25) ---------- */
/* Two findings. A vocabulary this workspace reads has a newer version waiting. Or notes and terms still rest on a source
   that another one replaced. Both count in the score, so an old source shows here and not only in Upgrades waiting. */
VH_SIGS.push(['old', 'Superseded sources']);
VH_COST.old = 5;

function vsUpgrades(t) {
  return upgradesWaiting(t).map(function (r) {
    var vt = vocabById(r.id),
      s = refState(r),
      used = upgradeImpact(t, r);
    return {
      sig: 'old',
      /* a later version is a new finding, also after this one was dismissed */
      key: vhKey('old', [r.id, String(s.cur)]),
      vocab: r.id,
      ids: used.map(function (c) {
        return c.id;
      }),
      cost: VH_COST.old,
      text:
        vt.name +
        ' has a newer version waiting: ' +
        (s.held || 'none') +
        ' \u2192 ' +
        (s.cur || 'none') +
        '. ' +
        (used.length
          ? 'Changed concepts used here: ' + used.map(vLabel).join(', ') + '.'
          : 'No concept this workspace uses has changed.'),
      act: { label: 'Review the upgrade', run: libraryPanel },
    };
  });
}
/* source item id -> what replaced it, in words. From a "supersedes" link, or from the publisher's record (88). */
/* The score is worked out on every draw, so this and vsRests are plain loops that stop early when nothing was replaced. */
function vsReplaced() {
  var out = {},
    items = S.items || [],
    rels = S.rels || [],
    k,
    std,
    by;
  for (k = 0; k < items.length; k++) {
    std = items[k].std;
    if (std && (std.supersededBy || std.status === 'withdrawn')) out[items[k].id] = std.supersededBy || '';
  }
  for (k = 0; k < rels.length; k++) {
    if (!/^\s*supersedes\s*$/i.test(rels[k].label || '')) continue;
    by = conceptById(rels[k].from);
    if (by) out[rels[k].to] = vLabel(by);
  }
  return out;
}
/* notes and terms whose source link is the superseded source's own */
function vsRests(t, scope) {
  var gone = vsReplaced(),
    byUrl = {},
    out = [];
  if (!Object.keys(gone).length) return out;
  var all = (S.items || []).filter(function (i) {
    return i.topic === t.id || scope.indexOf(i.topic) >= 0;
  });
  all.forEach(function (i) {
    if (i.url && !(i.id in gone)) (byUrl[i.url] = byUrl[i.url] || []).push(i);
  });
  all.forEach(function (src) {
    var on = src.id in gone && src.url ? byUrl[src.url] : null;
    if (!on) return;
    out.push({
      sig: 'old',
      key: vhKey('oldsrc', [src.id]),
      vocab: scope.indexOf(src.topic) >= 0 ? src.topic : vocabsOf(t).home,
      ids: on.map(function (i) {
        return i.id;
      }),
      cost: VH_COST.old,
      text:
        nameCode(src) +
        (gone[src.id] ? ' was replaced by ' + gone[src.id] : ' was withdrawn') +
        ', and ' +
        on.length +
        (on.length === 1 ? ' record still rests' : ' records still rest') +
        ' on it: ' +
        on.map(vLabel).join(', ') +
        '.',
    });
  });
  return out;
}
VH_MORE.push(function (t, scope) {
  return vsUpgrades(t).concat(vsRests(t, scope));
});
editTool('get_vocabulary_health', function (x) {
  return Object.assign({}, x, {
    description:
      x.description +
      ' It also finds vocabularies with a newer version waiting, and records that rest on a superseded source.',
  });
});
