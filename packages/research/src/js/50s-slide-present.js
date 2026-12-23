/* ---------- presenting (spec/53) ----------
   A press brings in the next thing, and then the next slide. "Run by itself" does the pressing, at the pace of reading,
   and Pause stops it. A redraw while presenting shows the same step again, without its motion.
   Glide moves what is on both slides from its old place to its new one. The app knows what is the same by the note it
   comes from, so nothing has to be set up. The browser draws it (View Transitions); one that cannot just changes over. */
var SHW = { step: 0, all: false, seen: {}, auto: false, timer: 0, end: 0, go: 'cut' };
function shwOn() {
  return document.querySelector('.slides.show .big>.slide');
}
/* The slide has to be there at once, for its motion to start from. Other changes are drawn a moment later (90). */
function shwDraw() {
  cancelAnimationFrame(S.raf);
  S.raf = 0;
  draw();
  var face = shwOn();
  if (face) face.focus({ preventScroll: true });
}
/* leaves out what has not come in yet */
function shwHold(face, sl) {
  var steps = motSteps(motList(face, sl)).map(function (step) {
    return step.filter(function (x) {
      return !SHW.seen[shwKey(x.box, x.part)];
    });
  });
  face.shwSteps = steps.filter(function (step, i) {
    return !i || step.length;
  });
  if (SHW.all) SHW.step = face.shwSteps.length - 1;
  face.shwSteps.forEach(function (step, i) {
    if (i > SHW.step)
      step.forEach(function (x) {
        x.node.classList.add('sld-wait');
      });
  });
  return face;
}
/* what a thing is, the same on every slide it is on */
function shwKey(box, part) {
  if (box.on === 'head') return 'head ' + box.node.textContent.replace(' (continued)', '');
  if (box.on === 'pic') return 'pic ' + box.id + ' ' + box.j;
  return box.on + ' ' + box.id + ' ' + sptMark((part || box).node);
}
/* every single thing on a slide that shows, by its key */
function shwShown(face) {
  var out = {};
  face.sptBoxes.forEach(function (box) {
    (box.parts.length ? box.parts : [null]).forEach(function (p) {
      var node = (p || box).node;
      if (!node.closest('.sld-wait')) out[shwKey(box, p)] = node;
    });
  });
  return out;
}
/* brings in one step, and answers how long that takes */
function shwCome(face, i) {
  var at = 0,
    end = 0,
    said = [];
  face.shwSteps[i].forEach(function (x, j) {
    if (x.st === 'after') at = j || !i ? end + 200 : 0;
    x.node.classList.remove('sld-wait');
    motCome(x.node, x.fx, at);
    end = Math.max(end, at + 480);
    said.push(x.node.textContent.trim());
  });
  if (face.sllDraw) sllShown(face, at + 300);
  var say = document.querySelector('.slides.show>.sr-only');
  if (say) say.textContent = said.join('. ');
  shwWait(end, said.join(' '));
}
/* ---------- on and back ---------- */
function shwNext(pid) {
  var face = shwOn(),
    n = SHW.end;
  if (!face) return;
  if (SHW.step < face.shwSteps.length - 1) return shwCome(face, ++SHW.step);
  var at = slideAt(pid);
  if (at + 1 < n) return shwTo(pid, at + 1);
  shwAuto(false);
  toast('That was the last slide.');
}
/* back takes the last thing out again, then goes to the slide before, with all of it there */
function shwBack(pid) {
  if (SHW.step > 0) {
    SHW.all = false;
    SHW.step--;
    shwWait(0, '');
    return shwDraw();
  }
  if (slideAt(pid) > 0) shwTo(pid, slideAt(pid) - 1, true);
}
/* another slide, with what goes on between the two */
function shwTo(pid, n, all) {
  var go = SHW.go,
    old = shwOn(),
    was = old && go === 'glide' && !all ? shwShown(old) : {},
    glide = {};
  var turn = function () {
    SHW.step = 0;
    SHW.all = !!all;
    SHW.seen = was;
    slideGo(pid, n);
    shwDraw();
    shwEnter();
  };
  if (!old || go === 'cut' || motionStill() || !document.startViewTransition || document.hidden) return turn();
  var name = function (map) {
    Object.keys(map).forEach(function (k, i) {
      if (!glide[k]) glide[k] = 'sld-' + i;
      map[k].style.viewTransitionName = glide[k];
    });
  };
  if (go === 'glide') name(was);
  if (SHW.moving) SHW.moving.skipTransition();
  var vt = (SHW.moving = document.startViewTransition(function () {
    turn();
    var face = shwOn(),
      now_ = face ? shwShown(face) : {};
    Object.keys(now_).forEach(function (k) {
      if (glide[k]) now_[k].style.viewTransitionName = glide[k];
    });
  }));
  vt.ready.catch(function () {});
  vt.finished
    .catch(function () {})
    .then(function () {
      if (SHW.moving === vt) SHW.moving = null;
    });
}
/* the first things of a slide come by themselves */
function shwEnter() {
  var face = shwOn();
  if (!face) return;
  if (!SHW.all && face.shwSteps[0].length) return shwCome(face, 0);
  shwWait(0, face.textContent);
}
/* ---------- by itself ---------- */
/* waits for the motion, then as long as it takes to read the words */
function shwWait(ms, words) {
  clearTimeout(SHW.timer);
  if (!SHW.auto) return;
  var n = words.split(/\s+/).filter(Boolean).length;
  SHW.timer = setTimeout(function () {
    if (SLV.show) shwNext(SLV.show);
  }, ms + Math.max(1600, 900 + n * 300));
}
function shwAuto(on) {
  SHW.auto = on;
  shwWait(0, '');
  var b = document.querySelector('.slides.show .sld-auto');
  if (b) b.textContent = on ? 'Pause' : 'Run by itself';
}
function shwStart() {
  clearTimeout(SHW.timer);
  SHW = { step: 0, all: false, seen: {}, auto: false, timer: 0, end: SHW.end, go: SHW.go };
}
function shwControls() {
  return h(
    'div',
    { class: 'row sld-end' },
    slideBtn(
      SHW.auto ? 'Pause' : 'Run by itself',
      'auto',
      function () {
        shwAuto(!SHW.auto);
      },
      { class: 'btn small sld-auto' },
    ),
    slideBtn('End', 'end', function () {
      slideShow('');
    }),
  );
}
