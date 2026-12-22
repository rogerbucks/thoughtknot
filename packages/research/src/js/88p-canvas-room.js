/* Canvas, room for its controls (spec/40). The dock and the zoom share one line while there is room for both. With less
   room the zoom goes one line up, and the minimap goes up with it. The minimap steps aside for the sign. */
function cvRoom() {
  var box = function (q) {
      var e = document.querySelector(q);
      return e && e.getClientRects().length ? e.getBoundingClientRect() : null;
    },
    dock = box('#tkDock'),
    zoom = box('#tkZoom'),
    sign = box('#tkSign'),
    map = box('#view .mmwrap'),
    b = document.body.classList,
    /* any write to the class wakes the observer below, so only a real change is written */
    set = function (name, on) {
      if (b.contains(name) !== on) b.toggle(name, on);
    };
  /* all keep their left and right places when a class changes, so this never flickers */
  set('tk-tight', !!dock && !!zoom && dock.right + 8 > zoom.left);
  set('tk-nomap', !!sign && !!map && sign.right + 8 > map.left);
}
(function () {
  /* sizes change with what the controls hold, and places with the window and the panels */
  var was = uiDock,
    seen = new ResizeObserver(cvRoom);
  uiDock = function () {
    was.apply(this, arguments);
    ['tkDock', 'tkZoom'].forEach(function (id) {
      var e = document.getElementById(id);
      if (e) seen.observe(e);
    });
  };
  window.addEventListener('resize', cvRoom);
  new MutationObserver(cvRoom).observe(document.body, {
    attributes: true,
    attributeFilter: ['class'],
    childList: true,
  });
})();
