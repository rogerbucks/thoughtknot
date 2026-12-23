/* ---------- one place makes the open workspace's lists (spec/36, step 3, stage 1) ---------- */
/* Every view reads the open workspace through the lists made here: I for items, EL for notes and other board records,
 and the rest. Three ways of opening a workspace (the usual one, the Scratch area and a vocabulary) used to make them
 each in their own words. Now they all call wsLists. Stage 2 stores notes with the items, as elements with no kind.
 It will change this one function to keep I and EL as they are today, so the views do not need to change at once. */
function wsLists(tid) {
  var mine = function (a) {
    return (a || []).filter(function (o) {
      return !!tid && o.topic === tid;
    });
  };
  I = mine(S.items);
  R = mine(S.rels);
  Q = mine(S.qs);
  P = mine(S.plans);
  SR = mine(S.srcs);
  RV = mine(S.revs);
  EL = mine(S.els);
  LY = mine(S.lay);
  PG = mine(S.pgs);
  CN = mine(S.cns);
  CM = mine(S.cms);
}
