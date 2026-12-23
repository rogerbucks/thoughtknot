/* ---------- the motion of a slide in the PowerPoint file (spec/53) ----------
   PowerPoint's own effects: Fade, Wipe, a rise and a zoom, each on a press, with the one before, or after it. A link
   comes in once both its ends are there. Glide is Morph; a version without Morph shows a fade. */
var PPT_FX = {
  fade: { id: 10, sub: 0, filter: 'fade' },
  wipe: { id: 22, sub: 8, filter: 'wipe(left)' },
  rise: { id: 42, sub: 0, filter: 'fade', from: { ppt_y: '#ppt_y+.05' } },
  grow: { id: 53, sub: 16, filter: 'fade', from: { ppt_w: '#ppt_w*0.7', ppt_h: '#ppt_h*0.7' } },
};
function pptTurn(go) {
  if (go === 'cut') return '';
  var fade = '<p:transition spd="med"><p:fade/></p:transition>';
  if (go === 'fade') return fade;
  return (
    '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
    '<mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159">' +
    '<p:transition spd="slow"><p159:morph option="byObject"/></p:transition></mc:Choice>' +
    `<mc:Fallback>${fade}</mc:Fallback></mc:AlternateContent>`
  );
}
/* what comes in at each step: [{ids of shapes, fx, st, delay}] */
function pptCome(F) {
  var waits = [],
    steps = F.steps.map(function (step) {
      var out = [];
      step.forEach(function (e) {
        var mine = F.shapes.filter(function (x) {
          return x.box === e.box && (!e.part || x.part === e.part) && !x.stays;
        });
        mine.forEach(function (x, i) {
          out.push({ x: x, fx: e.fx, st: i ? 'with' : e.st, delay: 0 });
          waits.push(x);
        });
      });
      return out;
    });
  F.shapes.forEach(function (l) {
    if (l.kind !== 'link') return;
    /* the last step that brings in an end of this link */
    var at = -1,
      after = -1;
    steps.forEach(function (step, i) {
      step.forEach(function (c, j) {
        if (l.ends.indexOf(c.x.box && c.x.box.id) >= 0 && c.x.kind !== 'link') {
          at = i;
          after = j;
        }
      });
    });
    if (at < 0) return;
    var dx = l.b[0] - l.a[0],
      dy = l.b[1] - l.a[1],
      way = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? [8, 'left'] : [2, 'right']) : dy > 0 ? [1, 'up'] : [4, 'down'];
    var add = [{ x: l, fx: 'wipe', way: way, st: 'with', delay: 300 }];
    if (l.sayId) add.push({ x: { id: l.sayId, kind: 'text' }, fx: 'fade', st: 'with', delay: 700 });
    [].splice.apply(steps[at], [after + 1, 0].concat(add));
  });
  return steps;
}
function pptTiming(F) {
  var steps = pptCome(F),
    n = 0,
    built = [];
  if (!steps.some(function (x) { return x.length; })) return '';
  var node = function (attrs, start, kids) {
      return `<p:par><p:cTn id="${++n}" ${attrs}><p:stCondLst>${start}</p:stCondLst><p:childTnLst>${kids()}</p:childTnLst></p:cTn></p:par>`;
    },
    wait = function (ms) {
      return `<p:cond delay="${ms}"/>`;
    },
    effect = function (c, type) {
      var fx = PPT_FX[c.fx],
        on = `<p:tgtEl><p:spTgt spid="${c.x.id}"/></p:tgtEl>`,
        own = c.x.kind === 'text' || c.x.words,
        filter = c.way ? 'wipe(' + c.way[1] + ')' : fx.filter;
      if (own) built.push(`<p:bldP spid="${c.x.id}" grpId="0"${c.x.fill ? ' animBg="1"' : ''}/>`);
      return node(
        `presetID="${fx.id}" presetClass="entr" presetSubtype="${c.way ? c.way[0] : fx.sub}" fill="hold"${own ? ' grpId="0"' : ''} nodeType="${type}"`,
        wait(c.delay),
        function () {
          return (
            `<p:set><p:cBhvr><p:cTn id="${++n}" dur="1" fill="hold"><p:stCondLst>${wait(0)}</p:stCondLst></p:cTn>${on}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>` +
            `<p:animEffect transition="in" filter="${filter}"><p:cBhvr><p:cTn id="${++n}" dur="500"/>${on}</p:cBhvr></p:animEffect>` +
            Object.keys(fx.from || {})
              .map(function (k) {
                return (
                  `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${++n}" dur="500" fill="hold"/>${on}<p:attrNameLst><p:attrName>${k}</p:attrName></p:attrNameLst></p:cBhvr>` +
                  `<p:tavLst><p:tav tm="0"><p:val><p:strVal val="${fx.from[k]}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="#${k}"/></p:val></p:tav></p:tavLst></p:anim>`
                );
              })
              .join('')
          );
        },
      );
    };
  var all = `<p:par><p:cTn id="${++n}" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="${++n}" dur="indefinite" nodeType="mainSeq"><p:childTnLst>`,
    main = n;
  steps.forEach(function (step, i) {
    if (!step.length) return;
    /* what starts by itself waits for all before it */
    var rows = [];
    step.forEach(function (c, j) {
      if (!j || c.st === 'after') rows.push([]);
      rows[rows.length - 1].push(c);
    });
    var first = wait('indefinite') + (i ? '' : `<p:cond evt="onBegin" delay="0"><p:tn val="${main}"/></p:cond>`);
    all += node('fill="hold"', first, function () {
      var at = 0;
      return rows
        .map(function (row, r) {
          var out = node('fill="hold"', wait(at), function () {
            return row
              .map(function (c, j) {
                return effect(c, j ? 'withEffect' : r || !i ? (i || c.st === 'after' ? 'afterEffect' : 'withEffect') : 'clickEffect');
              })
              .join('');
          });
          at += row.reduce(function (m, c) {
            return Math.max(m, c.delay + 500);
          }, 0);
          return out;
        })
        .join('');
    });
  });
  var turn = function (list, evt) {
    return `<p:${list}><p:cond evt="${evt}" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:${list}>`;
  };
  return (
    '<p:timing><p:tnLst>' +
    all +
    '</p:childTnLst></p:cTn>' +
    turn('prevCondLst', 'onPrev') +
    turn('nextCondLst', 'onNext') +
    '</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>' +
    (built.length ? '<p:bldLst>' + built.join('') + '</p:bldLst>' : '') +
    '</p:timing>'
  );
}
