/* ---------- the Motion tray under the slide (spec/53) ---------- */
function motTray(root, deck, sl) {
  var drawn = slideFace(sl, deck.set),
    list = motList(drawn, sl),
    play = motPlay(sl, deck.set.screen),
    tray = h('div', { class: 'sld-motion', role: 'group', 'aria-label': 'Motion' });
  tray.append(
    motSeg('This slide', 'play', { '': 'All at once', press: 'One by one, on a press', auto: 'One by one, by itself' }, play, function (k) {
      motSlide(deck, sl, k);
    }),
    motPicked(drawn, sl, list),
    motSeg('Between slides', 'go', MOT.gos, motGoes(root.all ? sl.pg.id : root.id), function (k) {
      sldSetDeck(root.all ? sl.pg : root, { go: k }, 'Between slides: ' + MOT.gos[k] + '.');
    }),
  );
  return tray;
}
function motSeg(label, key, opts, on, fn) {
  return slideSeg(
    label,
    key + ':' + on,
    Object.keys(opts).map(function (k) {
      return [key + ':' + k, opts[k]];
    }),
    function (v) {
      fn(v.slice(key.length + 1));
    },
  );
}
function motPicked(drawn, sl, list) {
  var o = sptNow(drawn);
  if (!o)
    return h('p', {
      class: 'small mute',
      text: 'Press something on the slide to give it its own motion. The numbers show which press brings it in.',
    });
  var e = motOf(list, o),
    i = list.indexOf(e),
    box = h(
      'div',
      { class: 'sld-motion' },
      motSeg('What is picked', 'fx', MOT.fx, e ? e.fx : 'none', function (k) {
        motPut(sl, { fx: k }, k === 'none' ? 'No motion' : 'Motion: ' + MOT.fx[k]);
      }),
    );
  if (!e) return box;
  var starts = motSeg('It starts', 'st', MOT.starts, e.st, function (k) {
    motPut(sl, { st: k }, 'Starts ' + MOT.starts[k].toLowerCase());
  });
  if (e.part === o.part)
    starts.append(
      slideBtn(
        'Earlier',
        'turn:-',
        function () {
          motTurn(sl, -1);
        },
        { disabled: i < 1 },
      ),
      slideBtn(
        'Later',
        'turn:+',
        function () {
          motTurn(sl, 1);
        },
        { disabled: i >= list.length - 1 },
      ),
    );
  box.append(starts);
  return box;
}
/* on the large slide, while the tray is open: the press that brings each thing in */
function motBadges(face, sl) {
  if (SLT.open !== 'motion' || !face.classList.contains('can')) return;
  requestAnimationFrame(function () {
    if (!face.isConnected) return;
    motSteps(motList(face, sl)).forEach(function (step, i) {
      step.forEach(function (x) {
        var r = sptRect(face, x.node);
        face.append(
          h('div', {
            class: 'sld-badge',
            'aria-hidden': 'true',
            style: 'left:' + Math.max(30, r.x) + 'px;top:' + r.y + 'px',
            text: i || '\u25b8',
          }),
        );
      });
    });
  });
}
