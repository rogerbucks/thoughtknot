/* ---------- both store changes tried on one copy (spec/36) ----------
 The owner tries both changes to how notes are kept on one private copy at once. They are notes inside many
 notes (21zp) and one store for notes and items (21zb). Real workspaces change only after the owner says so. */
var both0 = ctnTryOnCopy;
ctnTryOnCopy = function () {
  return both0.apply(this, arguments).then(function (id) {
    return oneSettled(function () {
      return !!oneTopic(id) && oneLoaded();
    })
      .then(function () {
        return oneRun(id);
      })
      .then(function (n) {
        ONEM.tried = n;
        return id;
      });
  });
};
