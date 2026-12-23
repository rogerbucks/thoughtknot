/* ---------- freehand drawing on boards, and turning a drawing into notes and links (stream Q, spec/14) ----------
   A stroke is a board element (boardels type 'ink'). Shapes and arrows are found here, in the page,
   from the geometry alone; Claude only reads the handwriting, from a picture of the drawing. Nothing
   it reads is saved until the person checks it in a preview, and the whole conversion has one Undo. */
var INK={cols:{ink:'#1f2937',blue:'#2563eb',red:'#dc2626',green:'#16a34a'},w:2.5,maxPts:1000,maxStrokes:400,snap:18};
function isInk(e){return !!e&&e.type==='ink'}
/* strokes drawn but not back from the store yet: they show, and count, like saved ones */
var INK_WAIT={};
function inksIn(c){c=c||MAIN;var out=EL.filter(function(e){if(INK_WAIT[e.id])delete INK_WAIT[e.id];return isInk(e)&&inC(e,c)});
 Object.keys(INK_WAIT).forEach(function(id){var o=INK_WAIT[id].o;if(T&&o.topic===T.id&&inC(o,c))out.push(o)});return out}
/* the record of a new stroke; the highlighter adds to it (89o) */
function inkNew(o){return o}
/* Saves a stroke. A store that is busy or out of reach is asked again, less and less often, and the stroke stays in
   sight. Only a save that is refused for good takes it away, and says why. */
function inkSaveNew(o,n){n=n||0;var id=o.id,d=Object.assign({},o);delete d.id;var w=INK_WAIT[id]=INK_WAIT[id]||{o:o};
 var p=put('boardels',id,d).catch(function(er){
  if(!/^(unavailable|rate_limited|resource_exhausted|deadline_exceeded|aborted|internal)$/.test((er&&er.code)||'')){delete INK_WAIT[id];render();throw er}
  if(n===2)toast('Your ink is not saved yet. ThoughtKnot keeps trying, so keep this page open.');
  return new Promise(function(ok){setTimeout(ok,Math.min(30000,400*Math.pow(2,n)))}).then(function(){return inkSaveNew(o,n+1)})});
 return n?p:(w.p=p)}
/* stored points are a flat list [x0,y0,x1,y1,...]; anything that is not a finite number ends the list */
function inkPts(e){var a=Array.isArray(e.pts)?e.pts:[],out=[];for(var i=0;i+1<a.length&&out.length<INK.maxPts;i+=2){var x=+a[i],y=+a[i+1];if(!isFinite(x)||!isFinite(y))break;out.push({x:x,y:y})}return out}
function inkCol(e){return INK.cols[e.col]||INK.cols.ink}
function inkD(ps){if(!ps.length)return '';return ps.map(function(p,k){return (k?'L':'M')+(Math.round(p.x*10)/10)+' '+(Math.round(p.y*10)/10)}).join(' ')+(ps.length===1?' l0.1 0':'')}
function inkBox(ps){var x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;ps.forEach(function(p){x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);x1=Math.max(x1,p.x);y1=Math.max(y1,p.y)});return {x:x0,y:y0,w:Math.max(0,x1-x0),h:Math.max(0,y1-y0)}}
function inkLen(ps){var L=0;for(var i=1;i<ps.length;i++)L+=Math.hypot(ps[i].x-ps[i-1].x,ps[i].y-ps[i-1].y);return L}
/* Ramer-Douglas-Peucker: fewer points, same line */
function inkSimplify(ps,eps){if(ps.length<3)return ps;var a=ps[0],b=ps[ps.length-1],dm=0,ix=0,dx=b.x-a.x,dy=b.y-a.y,L=Math.hypot(dx,dy)||1;
 for(var i=1;i<ps.length-1;i++){var d=dx||dy?Math.abs(dy*ps[i].x-dx*ps[i].y+b.x*a.y-b.y*a.x)/L:Math.hypot(ps[i].x-a.x,ps[i].y-a.y);/* a line that ends where it began is a loop, not a dot */if(d>dm){dm=d;ix=i}}
 if(dm<=eps)return [a,b];return inkSimplify(ps.slice(0,ix+1),eps).slice(0,-1).concat(inkSimplify(ps.slice(ix),eps))}

/* ---------- drawing ---------- */
var _inkBoardSvg=boardSvg;boardSvg=function(c){c=c||MAIN;var st=_inkBoardSvg(c),svg=st.querySelector('svg.board');if(!svg)return st;inkDraw(svg,c);inkPen(svg,c);st.append(inkBar(c));return st};
var _inkState=boardState;boardState=function(){var st=_inkState(),n={};EL.filter(isInk).forEach(function(e){var b=cName(e.container||'main');n[b]=(n[b]||0)+1});st.drawings=Object.keys(n).map(function(b){var nm=EL.filter(function(e){return isInk(e)&&e.nm&&e.id===e.ig&&cName(e.container||'main')===b}).map(function(e){return e.nm});return nm.length?{board:b,strokes:n[b],named:nm}:{board:b,strokes:n[b]}});return st};
function inkOn(c){return S.ink&&S.ink.cid===c.cid}
function inkBar(c){
 var on=inkOn(c),bar=h('div',{class:'inkbar'+(on?' on':''),role:'toolbar','aria-label':'Drawing'},h('button',{class:'btn small'+(on?' primary':''),type:'button','aria-pressed':on?'true':'false',onclick:function(){S.ink=on?null:{cid:c.cid,col:(S.ink&&S.ink.col)||'ink',erase:false};render()},text:on?'Done drawing':'Draw'}));
 if(on){Object.keys(INK.cols).forEach(function(k){bar.append(h('button',{class:'inksw'+(S.ink.col===k&&!S.ink.erase?' on':''),type:'button','aria-label':'Pen '+k,title:'Pen '+k,style:'background:'+INK.cols[k],onclick:function(){S.ink.col=k;S.ink.erase=false;render()}}))});
  bar.append(h('button',{class:'btn small'+(S.ink.erase?' primary':''),type:'button','aria-pressed':S.ink.erase?'true':'false',onclick:function(){S.ink.erase=!S.ink.erase;render()},text:'Eraser'}),
   btn('Undo last stroke',function(){var mine=inksIn(c).filter(function(e){return e.uid===(S.me||'')}).sort(function(a,b){return (b.createdAt||0)-(a.createdAt||0)})[0];if(mine)inkRemove([mine],'Stroke removed.').catch(handleErr)}),
   btn('Clear drawing',function(){var all=inksIn(c);if(!all.length)return;askConfirm('Clear drawing','Remove all '+all.length+' strokes on this canvas? Notes and other boxes stay.','Clear',function(){return inkRemove(all,'Drawing cleared.')})},'danger'))}
 var n=inksIn(c).length;if(n)bar.append(h('button',{class:'btn small',type:'button',onclick:function(){inkExtract(c)},title:'Find boxes, arrows and writing in the drawing and offer them as notes and links to check first',text:'Turn drawing into notes ('+n+')'}));
 return bar}
function inkDraw(svg,c){var es=inksIn(c);if(!es.length)return;
 /* over the notes, so writing on one never goes behind it. Highlighter strokes of one colour are one layer: where they cross they are no darker. */
 var on=inkOn(c)?' live':'',g=s('g',{class:'inklayer'+on}),hl={};
 es.forEach(function(e){var ps=inkPts(e),col=inkCol(e);if(!ps.length)return;var to=g;
  if(e.hl)to=hl[col]=hl[col]||s('g',{class:'inklayer inkhl'+on});to.append(inkStyled(inkPath(ps,col,inkWide(e),e.id),e.hl?'':e.tip,svg,ps))});
 Object.keys(hl).forEach(function(k){svg.append(hl[k])});svg.append(g);
 var W=+svg.getAttribute('width'),H=+svg.getAttribute('height'),bx=inkBox([].concat.apply([],es.map(inkPts)));
 if(!S.fit&&W&&H&&(bx.x+bx.w+120>W||bx.y+bx.h+120>H)){W=Math.max(W,bx.x+bx.w+320);H=Math.max(H,bx.y+bx.h+220);svg.setAttribute('width',W);svg.setAttribute('height',H);svg.setAttribute('viewBox','0 0 '+W+' '+H)}}
function inkWide(e){return Math.min(40,Math.max(1,+e.w||INK.w))}
function inkPath(ps,col,w,id){return s('path',{class:'ink','data-id':id||null,d:inkD(ps),stroke:col,'stroke-width':w,fill:'none','stroke-linecap':'round','stroke-linejoin':'round'})}
/* every place the pointer was since the last event, so a quick line stays round */
function inkEvents(e){var l=e.getCoalescedEvents?e.getCoalescedEvents():[];return l.length?l:[e]}
function inkPen(svg,c){if(!inkOn(c))return;svg.classList.add('inking');
 var cur=null;
 /* no redraw under the pen: the canvas would be replaced and the stroke lost with it. What was held back is drawn after. */
 function hold(on){S.dragging=on;if(!on)render()}
 svg.addEventListener('pointerdown',function(e){if(e.button>0)return;
  /* a second finger pans: the stroke the first one began is dropped, not saved */
  if(typeof uiInkTwo==='function'&&uiInkTwo(e)){if(cur){if(cur.path)(cur.top||cur.path).remove();cur=null;hold(false)}return}
  /* a palm that touches while the pen draws is not a stroke */
  if(cur){e.stopImmediatePropagation();e.preventDefault();return}
  e.stopImmediatePropagation();e.preventDefault();svg.setPointerCapture(e.pointerId);hold(true);
  if(S.ink.erase){cur={at:e.pointerId,rub:inkRub(svg,c)};cur.rub.at(svgPt(svg,e));return}
  var p=svgPt(svg,e);cur={at:e.pointerId,col:S.ink.col in INK.cols?S.ink.col:'ink',w:INK.w,ps:[p],hl:DRAW.tool==='hl'&&uiNew()};
  cur.path=inkStyled(inkPath([p],INK.cols[cur.col]||INK.cols.ink,cur.w),cur.hl||!uiNew()?'':inkTipNow(),svg,[p]);cur.top=cur.hl?s('g',{class:'inklayer inkhl'},cur.path):cur.path;svg.append(cur.top)},true);
 svg.addEventListener('pointermove',function(e){if(!cur||e.pointerId!==cur.at)return;e.stopImmediatePropagation();if(cur.rub){inkEvents(e).forEach(function(ev){cur.rub.at(svgPt(svg,ev))});return}
  inkEvents(e).forEach(function(ev){if(cur.ps.length<INK.maxPts*4)cur.ps.push(svgPt(svg,ev))});inkTrace(cur.path,[cur.ps])},true);
 function end(e){if(!cur||e.pointerId!==cur.at)return;e.stopImmediatePropagation();var d=cur;cur=null;S.skipClick=true;uiInkUp(e);S.dragging=false;
  if(d.rub){d.rub.done().catch(handleErr);return}
  var ps=inkSimplify(d.ps,1.2).slice(0,INK.maxPts);if(inksIn(c).length>=INK.maxStrokes){d.top.remove();render();toast('This canvas holds '+INK.maxStrokes+' strokes at most. Turn the drawing into notes, or clear some, to draw more.');return}
  var flat=[];ps.forEach(function(p){flat.push(Math.round(p.x*10)/10,Math.round(p.y*10)/10)});
  inkSaveNew(inkNew({id:uid(),topic:T.id,type:'ink',container:c.cid,uid:S.me||'',pts:flat,col:d.col,w:d.w,by:'you',createdAt:now()})).catch(handleErr);render()}
 svg.addEventListener('pointerup',end,true);svg.addEventListener('pointercancel',end,true);
 svg.addEventListener('dblclick',function(e){e.stopImmediatePropagation()},true);
}
/* shortest distance between segment a-b (the eraser's path) and segment u-v (part of a stroke) */
function inkSegDist(a,b,u,v){var cross=function(p,q,r){return (q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x)};
 if(cross(a,b,u)*cross(a,b,v)<0&&cross(u,v,a)*cross(u,v,b)<0)return 0;
 var pd=function(p,s0,s1){var dx=s1.x-s0.x,dy=s1.y-s0.y,L=dx*dx+dy*dy,t=L?Math.max(0,Math.min(1,((p.x-s0.x)*dx+(p.y-s0.y)*dy)/L)):0;return Math.hypot(p.x-s0.x-t*dx,p.y-s0.y-t*dy)};
 return Math.min(pd(a,u,v),pd(b,u,v),pd(u,a,b),pd(v,a,b))}
/* a stroke still being saved is saved first, so the removal comes last */
function inkRemove(list,msg){return Promise.all(list.map(function(e){return INK_WAIT[e.id]&&INK_WAIT[e.id].p})).then(function(){list.forEach(function(e){delete INK_WAIT[e.id]});return elRun(function(){return list.map(elDel)},'Erase strokes',msg)})}

/* ---------- reading a drawing: geometry first ---------- */
function inkNear(b,p,pad){return p.x>=b.x-pad&&p.x<=b.x+b.w+pad&&p.y>=b.y-pad&&p.y<=b.y+b.h+pad}
function inkHalf(ps){var L=inkLen(ps)/2;for(var i=1;i<ps.length;i++){var d=Math.hypot(ps[i].x-ps[i-1].x,ps[i].y-ps[i-1].y);if(d>=L){var k=d?L/d:0;return {x:ps[i-1].x+k*(ps[i].x-ps[i-1].x),y:ps[i-1].y+k*(ps[i].y-ps[i-1].y)}}L-=d}return ps[ps.length-1]}
function inkArea(b){return b.w*b.h}
/* only: the ids of the strokes to read, or none for every stroke on the canvas */
function inkThese(c,only){return (only?inksAll(c):inksIn(c)).filter(function(e){return !only||only.indexOf(e.id)>=0})}
function inkAnalyse(c,only){
 var strokes=inkThese(c,only).map(function(e){var ps=inkPts(e);return {id:e.id,ps:ps,b:inkBox(ps),len:inkLen(ps)}}).filter(function(x){return x.ps.length>1});
 var shapes=[],lines=[],marks=[];
 strokes.forEach(function(st){var a=st.ps[0],z=st.ps[st.ps.length-1],gap=Math.hypot(z.x-a.x,z.y-a.y),b=st.b;
  if(b.w>=30&&b.h>=24&&gap<=Math.max(22,0.25*Math.min(b.w,b.h))&&st.len>1.6*(b.w+b.h))shapes.push({ids:[st.id],b:b});else if(st.len>=40&&Math.max(b.w,b.h)>=36)lines.push(st);else marks.push(st)});
 /* existing boxes on the board can be the ends of an arrow too */
 var boxes=allBoxes(null,c).filter(function(x){return x&&x.o&&x.o.id}).map(function(x){return {box:x.o.id,b:{x:x.x,y:x.y,w:x.w,h:x.h}}});
 function endAt(p){var hit=shapes.map(function(s0,k){return {ref:'B'+(k+1),b:s0.b}}).concat(boxes.map(function(x){return {ref:'#'+x.box,b:x.b}})).filter(function(x){return inkNear(x.b,p,INK.snap)});hit.sort(function(u,v){return inkArea(u.b)-inkArea(v.b)});return hit[0]?hit[0].ref:''}
 var links=[];lines.forEach(function(st){var f=endAt(st.ps[0]),t=endAt(st.ps[st.ps.length-1]);if(f&&t&&f!==t)links.push({ids:[st.id],from:f,to:t,mid:inkHalf(st.ps),b:st.b});else marks.push(st)});
 /* small strokes at an arrow's end are its head */
 marks=marks.filter(function(m){var small=Math.max(m.b.w,m.b.h)<=30;var head=small&&links.find(function(l){var e=l.ids&&inksIn(c).find(function(x){return x.id===l.ids[0]}),ps=e?inkPts(e):[],z=ps[ps.length-1];return z&&inkNear(m.b,z,10)});if(head){head.ids.push(m.id);return false}return true});
 /* writing: inside the smallest shape that holds its centre, next to an arrow's middle, or a cluster of its own */
 var free=[];marks.forEach(function(m){var cx={x:m.b.x+m.b.w/2,y:m.b.y+m.b.h/2},inS=shapes.filter(function(s0){return inkNear(s0.b,cx,0)}).sort(function(u,v){return inkArea(u.b)-inkArea(v.b)})[0];
  if(inS){inS.ids.push(m.id);return}var ln=links.find(function(l){return Math.hypot(l.mid.x-cx.x,l.mid.y-cx.y)<=50});if(ln){ln.ids.push(m.id);ln.hasLabel=true;return}free.push({ids:[m.id],b:m.b})});
 var merged=true;while(merged){merged=false;for(var i=0;i<free.length&&!merged;i++)for(var j=i+1;j<free.length&&!merged;j++){var A=free[i].b,B=free[j].b;if(A.x-30<B.x+B.w&&B.x-30<A.x+A.w&&A.y-20<B.y+B.h&&B.y-20<A.y+A.h){var x0=Math.min(A.x,B.x),y0=Math.min(A.y,B.y);free[i]={ids:free[i].ids.concat(free[j].ids),b:{x:x0,y:y0,w:Math.max(A.x+A.w,B.x+B.w)-x0,h:Math.max(A.y+A.h,B.y+B.h)-y0}};free.splice(j,1);merged=true}}}
 return {shapes:shapes,links:links,free:free,count:strokes.length}}
/* a picture of the drawing with each part numbered, for Claude to read the writing */
function inkPicture(c,an,only){var es=inkThese(c,only),all=[].concat.apply([],es.map(inkPts));if(!all.length)return Promise.resolve(null);
 var bx=inkBox(all),pad=30,k=Math.min(2,1400/Math.max(1,bx.w+2*pad,bx.h+2*pad)),cv=document.createElement('canvas');cv.width=Math.ceil((bx.w+2*pad)*k);cv.height=Math.ceil((bx.h+2*pad)*k);
 var g=cv.getContext('2d');if(!g)return Promise.resolve(null);g.fillStyle='#fff';g.fillRect(0,0,cv.width,cv.height);g.lineCap='round';g.lineJoin='round';
 var X=function(x){return (x-bx.x+pad)*k},Y=function(y){return (y-bx.y+pad)*k};
 es.forEach(function(e){var ps=inkPts(e);if(!ps.length)return;g.strokeStyle=inkCol(e);g.lineWidth=Math.max(1.5,(+e.w||INK.w)*k);g.beginPath();g.moveTo(X(ps[0].x),Y(ps[0].y));ps.forEach(function(p){g.lineTo(X(p.x),Y(p.y))});g.stroke()});
 var tag=function(t,x,y){g.font='bold '+Math.round(13*Math.max(1,k))+'px sans-serif';var w=g.measureText(t).width+8;g.fillStyle='#f59e0b';g.fillRect(x,y,w,18*Math.max(1,k));g.fillStyle='#000';g.fillText(t,x+4,y+14*Math.max(1,k))};
 an.shapes.forEach(function(s0,i){tag('B'+(i+1),X(s0.b.x),Math.max(0,Y(s0.b.y)-20*k))});an.free.forEach(function(f,i){tag('T'+(i+1),Math.max(0,X(f.b.x)-34*k),Y(f.b.y))});an.links.forEach(function(l,i){tag('L'+(i+1),X(l.mid.x)+6,Y(l.mid.y)+6)});
 return new Promise(function(ok){cv.toBlob(function(b){ok(b)},'image/png')})}
var INK_PRE='Read the handwriting in this sketch from a research canvas. Orange tags name the parts: B1, B2 ... are boxes (read the words inside each box), T1, T2 ... are writing outside any box, L1, L2 ... are arrows (read the words written beside each arrow, if any). Reply with one JSON object only, mapping each tag to the words exactly as written, for example {"B1":"Risk register","L1":"feeds"}. Use "" when there are no words or you cannot read them. Do not guess, correct, summarise or add anything that is not written. Tags: ';
/* draws: the strokes may be a drawing too, which gets a name instead of words. A part with words: false holds no writing. */
var INK_DRAWS='If a part is a drawing and not writing, answer "drawing: " and one to three plain words for what it shows. ';
function inkRead(c,an,only,draws){var tags=an.shapes.map(function(x,i){return x.words===false?'':'B'+(i+1)}).filter(Boolean).concat(an.free.map(function(x,i){return 'T'+(i+1)}),an.links.filter(function(l){return l.hasLabel}).map(function(l){return 'L'+(an.links.indexOf(l)+1)}));
 if(!tags.length)return Promise.resolve({read:{},why:''});
 if(!S.sample)return Promise.resolve({read:{},why:'Claude is not available in this view, so type the words yourself.'});
 if(!(S.limits&&S.limits.images))return Promise.resolve({read:{},why:'Claude cannot look at pictures in this view, so type the words yourself.'});
 return inkPicture(c,an,only).then(function(blob){if(!blob)return {read:{},why:'The drawing could not be turned into a picture here.'};
  return S.sample((draws?INK_PRE.replace('Tags: ',INK_DRAWS+'Tags: '):INK_PRE)+tags.join(', ')+'. [ink-read]',{images:[blob],modelTier:'default',cache:false}).then(function(r){return {read:inkParse((r&&r.text)||'',tags),why:''}})})
 .catch(function(e){return {read:{},why:'Claude could not read the drawing: '+((e&&e.message)||'no answer')+'. Type the words yourself.'}})}
/* only the tags that were asked for, only short strings */
function inkParse(t,tags){var m=/\{[\s\S]*\}/.exec(String(t||'')),o={},out={};if(!m)return out;try{o=JSON.parse(m[0])}catch(e){return out}
 if(!o||typeof o!=='object'||Array.isArray(o))return out;tags.forEach(function(k){if(typeof o[k]==='string')out[k]=o[k].replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,300)});return out}

/* ---------- preview, then apply in one step with one Undo ---------- */
function inkExtract(c){
 var an=inkAnalyse(c);if(!an.count){toast('There is no drawing on this canvas.');return}
 modal('Turn drawing into notes',h('p',{class:'mute',text:'Finding boxes and arrows, and asking Claude to read the writing\u2026'}));
 inkRead(c,an).then(function(r){if(dlg.open)inkPreview(c,an,r)}).catch(handleErr);
}
function inkPreview(c,an,r){
 var rows=[];
 an.shapes.forEach(function(s0,i){var k='B'+(i+1);rows.push({tag:k,kind:'note',b:s0.b,ids:s0.ids,text:r.read[k]||''})});
 an.free.forEach(function(f,i){var k='T'+(i+1);rows.push({tag:k,kind:'note',b:f.b,ids:f.ids,text:r.read[k]||''})});
 var lrows=an.links.map(function(l,i){var k='L'+(i+1);return {tag:k,kind:'link',from:l.from,to:l.to,ids:l.ids,text:r.read[k]||''}});
 var refName=function(ref){if(ref.charAt(0)==='#'){var b=boxOf(ref.slice(1),c);return b?(b.kind==='item'?b.o.name:b.kind==='image'?imgLabel(b.o):'note "'+trunc(b.o.text,30)+'"'):'?'}return 'new note '+ref};
 var ui=[],body=h('div',{class:'inkprev'},
  h('p',{class:'sowhat',text:'Check each one before it goes on the canvas. Shapes and arrows were found from the drawing itself; the words are '+(r.why?'yours to type':'what Claude read, so correct anything it got wrong')+'. Nothing is saved until you press Add to canvas, and one Undo takes it all back.'}),
  r.why?h('p',{class:'banner',text:r.why}):null);
 if(rows.length)body.append(h('h3',{text:'Notes ('+rows.length+')'}),h('div',{class:'frm'},rows.map(function(x){var inp=h('input',{type:'text','aria-label':'Text for '+x.tag,placeholder:'Words for this '+(x.tag.charAt(0)==='B'?'box':'writing')}),chk=h('input',{type:'checkbox',checked:true,'aria-label':'Add '+x.tag});inp.value=x.text;ui.push({row:x,inp:inp,chk:chk});
  return h('div',{class:'row'},chk,h('b',{text:x.tag}),inp)})));
 if(lrows.length)body.append(h('h3',{text:'Links ('+lrows.length+')'}),h('div',{class:'frm'},lrows.map(function(x){var inp=h('input',{type:'text','aria-label':'Label for '+x.tag,placeholder:'Label (optional)'}),chk=h('input',{type:'checkbox',checked:true,'aria-label':'Add '+x.tag});inp.value=x.text;ui.push({row:x,inp:inp,chk:chk});
  return h('div',{class:'row'},chk,h('b',{text:x.tag}),h('span',{class:'small',text:refName(x.from)+' \u2192 '+refName(x.to)}),inp)})));
 if(!rows.length&&!lrows.length)body.append(h('p',{class:'empty',text:'No boxes, arrows or writing were found. Draw a closed shape for a box, a line from one box to another for a link, and write inside or beside them.'}));
 var rm=h('input',{type:'checkbox',checked:true}),msg=h('p',{class:'ferr',role:'alert'});
 body.append(h('label',{class:'chk'},rm,'Remove the strokes that become notes and links (Undo brings them back)'),msg,
  h('div',{class:'frow'},h('button',{class:'btn',type:'button',onclick:function(){dlg.close()},text:'Cancel'}),
   h('button',{class:'btn primary',type:'button',disabled:!(rows.length||lrows.length),onclick:function(){msg.textContent='';
    var pick=ui.filter(function(u){return u.chk.checked}).map(function(u){return Object.assign({},u.row,{text:u.inp.value.trim().slice(0,300)})});
    if(pick.some(function(x){return x.kind==='note'&&!x.text})){msg.textContent='Give every ticked note some words, or untick it.';return}
    inkApply(c,pick,rm.checked).then(function(){dlg.close()}).catch(function(er){msg.textContent=(er&&er.message)||String(er)})},text:'Add to canvas'})));
 modal('Turn drawing into notes',body);
}
/* one runOps change (spec/12): notes, then links, then the strokes used; checked before anything is written,
   rolled back in full if a write fails, and one Undo takes it all back */
function inkApply(c,pick,removeInk){
 var ids={},topic=T.id,t0=now(),notes=pick.filter(function(x){return x.kind==='note'}),links=pick.filter(function(x){return x.kind==='link'});
 notes.forEach(function(x){ids[x.tag]=uid()});
 var refOk=function(ref){if(ref.charAt(0)==='#')return !!boxOf(ref.slice(1),c);return !!ids[ref]},refId=function(ref){return ref.charAt(0)==='#'?ref.slice(1):ids[ref]};
 var bad=links.filter(function(l){return !refOk(l.from)||!refOk(l.to)});if(bad.length)return Promise.reject(new Error((bad.length>1?'Links ':'Link ')+bad.map(function(l){return l.tag}).join(', ')+(bad.length>1?' point':' points')+' at a note you unticked. Tick it, or untick the link.'));
 var msg='Added '+notes.length+' note'+(notes.length===1?'':'s')+' and '+links.length+' link'+(links.length===1?'':'s')+' from the drawing.';
 return elRun(function(){var ops=[];
  notes.forEach(function(x){var w=Math.max(MINW.note,Math.min(420,Math.round(x.b.w))),o={topic:topic,type:'note',container:c.cid,uid:S.me||'',text:x.text,x:Math.round(x.b.x),y:Math.round(x.b.y),w:w,by:'you',fromInk:x.ids.slice(0,200),createdAt:t0};
   if(x.tag.charAt(0)==='B')o.h=Math.max(MINH.note,Math.round(x.b.h));ops.push(elAdd(ids[x.tag],o))});
  links.forEach(function(x){ops.push(elAdd(uid(),{topic:topic,type:'link',container:c.cid,from:refId(x.from),to:refId(x.to),label:x.text,by:'you',fromInk:x.ids.slice(0,200),createdAt:t0}))});
  if(removeInk){var used={};pick.forEach(function(x){x.ids.forEach(function(i){used[i]=1})});inksIn(c).filter(function(e){return used[e.id]}).forEach(function(r){ops.push(elDel(r))})}
  return ops},'Drawing to notes',msg).then(function(){
  bev('You turned a drawing into '+notes.length+' note'+(notes.length===1?'':'s')+' and '+links.length+' link'+(links.length===1?'':'s')+(notes.length?': '+notes.map(function(x){return '"'+trunc(x.text,60)+'"'}).join(', '):''))});
}
