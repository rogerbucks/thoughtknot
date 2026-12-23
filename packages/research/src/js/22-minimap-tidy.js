/* ---------- minimap and tidy-up ---------- */
function boardBoxes(c){var out=[];itemsIn(c).forEach(function(i){out.push(boxOf(i.id,c))});EL.forEach(function(e){if(noteOn(e,c))out.push(boxOf(e.id,c))});return out}
function miniMap(wrap,svg,c){
 var W=+svg.getAttribute('width'),H=+svg.getAttribute('height'),MW=170,k=MW/W,MH=Math.max(40,Math.round(H*k));
 var vp=s('rect',{class:'mmvp',x:0,y:0,width:10,height:10,rx:2});
 var m=s('svg',{class:'mm',width:MW,height:MH,viewBox:'0 0 '+W+' '+H,role:'img','aria-label':'Minimap. Click to jump.'},s('rect',{x:0,y:0,width:W,height:H,class:'mmbg'}),
  boardBoxes(c).map(function(b){var st=b.kind==='note'?'note':({'official':'ok','my link':'link'}[b.o.status]||'todo');return s('rect',{class:'mmb '+st,x:b.x,y:b.y,width:b.w,height:b.h,rx:6})}),vp);
 var tries=0;function upd(){if(!wrap.clientWidth||!wrap.clientHeight){if(tries++<20)requestAnimationFrame(upd);return}vp.setAttribute('x',wrap.scrollLeft);vp.setAttribute('y',wrap.scrollTop);vp.setAttribute('width',Math.min(W,wrap.clientWidth));vp.setAttribute('height',Math.min(H,wrap.clientHeight))}
 wrap.addEventListener('scroll',upd);requestAnimationFrame(upd);
 m.addEventListener('click',function(e){var p=svgPt(m,e);wrap.scrollTo({left:Math.max(0,p.x-wrap.clientWidth/2),top:Math.max(0,p.y-wrap.clientHeight/2)})});
 return h('div',{class:'mmwrap',title:'Minimap: the whole canvas. The box shows where you are. Click to jump.'},m);
}
/* Tidy: the standard's layout rules. Relationships read left to right in columns by kind
   (documents, frameworks, terms), each note sits just under the box it is linked to, about 9 boxes a picture.
   A picture is laid out like a note. One that is linked to a note stays just below that note. */
var GX=70,GY=24;
function tidy(c){
 var all=boardBoxes(c).concat(imgsIn(c).map(function(m){return boxOf(m.id,c)})),sel=S.multi.length>1?all.filter(function(b){return S.multi.indexOf(b.o.id)>=0}):all;
 if(sel.length<2){toast('Nothing to tidy.');return}
 var ids={};sel.forEach(function(b){ids[b.o.id]=1});
 var x0=Math.min.apply(null,sel.map(function(b){return b.x})),y0=Math.min.apply(null,sel.map(function(b){return b.y}));
 var items=sel.filter(function(b){return b.kind==='item'}),notes=tidyOrder(sel.filter(function(b){return b.kind!=='item'})),wide=function(l,w){return l.reduce(function(m,b){return Math.max(m,b.w)},w)};
 var linkOf=function(nid){var on=notes.on[nid];return on?linkOf(on):itemOf(nid)};
 var itemOf=function(nid){var l=EL.find(function(e){return e.type==='link'&&((e.from===nid&&ids[e.to]&&itemById(e.to))||(e.to===nid&&ids[e.from]&&itemById(e.from)))});return l?(l.from===nid?l.to:l.from):(itemById((notes.find(function(n){return n.o.id===nid})||{o:{}}).o.itemId)&&ids[(notes.find(function(n){return n.o.id===nid})).o.itemId]?(notes.find(function(n){return n.o.id===nid})).o.itemId:null)};
 var pos={},col=0,cx=x0,shape='relationships';
 var par={},sid={};items.forEach(function(b){sid[b.o.id]=1});R.forEach(function(r){if(!sid[r.from]||!sid[r.to])return;var l=(r.label||'').toLowerCase();if(l==='contains')par[r.to]=r.from;else if(l==='is part of')par[r.from]=r.to});
 var anyRel=R.some(function(r){return sid[r.from]&&sid[r.to]});
 if(Object.keys(par).length){shape='hierarchy';var lvl={},depth=function(id,k){return par[id]&&k<20?1+depth(par[id],k+1):0};items.forEach(function(b){lvl[b.o.id]=depth(b.o.id,0)});var rowx={},nx=x0;
  var ny=y0;notes.forEach(function(n){pos[n.o.id]={x:nx,y:ny};ny+=n.h+GY});var ix=notes.length?x0+wide(notes,TW)+GX*1.5:x0;
  items.slice().sort(function(a,b){return lvl[a.o.id]-lvl[b.o.id]||a.x-b.x}).forEach(function(b){var L=lvl[b.o.id];rowx[L]=rowx[L]==null?ix:rowx[L];pos[b.o.id]={x:rowx[L],y:y0+L*(NH+70)};rowx[L]+=b.w+40})}
 else if(!anyRel&&items.length>3){shape='comparison';var all2=items.concat(notes),cols=Math.ceil(Math.sqrt(all2.length));tidyGrid(all2,cols,x0,y0,pos)}
 if(shape==='relationships'){
 // free notes (not tied to a selected item) form the first column: the person's thinking reads first
 var free=notes.filter(function(n){return !linkOf(n.o.id)});
 if(free.length){var y=y0;free.forEach(function(n){pos[n.o.id]={x:cx,y:y};y+=n.h+GY});cx+=wide(free,TW)+GX*1.5}
 KINDS.forEach(function(k){var its=items.filter(function(b){return b.o.kind===k[0]}).sort(function(a,b){var na=notes.some(function(n){return linkOf(n.o.id)===a.o.id})?1:0,nb=notes.some(function(n){return linkOf(n.o.id)===b.o.id})?1:0;return na-nb||a.y-b.y||a.x-b.x});if(!its.length)return;
  var y=y0,cw=wide(its.concat(notes.filter(function(n){return its.some(function(b){return b.o.id===linkOf(n.o.id)})})),NW);its.forEach(function(b){pos[b.o.id]={x:cx,y:y};y+=b.h+30;
   notes.filter(function(n){return linkOf(n.o.id)===b.o.id}).forEach(function(n){pos[n.o.id]={x:cx,y:y};y+=n.h+10});y+=GY-10});
  cx+=cw+GX;
 });
 }
 // keep the tidied block clear of boxes that were not selected
 var others=all.concat(allBoxes(null,c).filter(function(b){return b.kind==='card'&&b.o.rec})).filter(function(b){return !ids[b.o.id]}),bw=0,bh=0;sel.forEach(function(b){var p=pos[b.o.id];bw=Math.max(bw,p.x+b.w-x0);bh=Math.max(bh,p.y+b.h-y0)});
 var hit=others.some(function(o){return o.x<x0+bw+16&&o.x+o.w+16>x0&&o.y<y0+bh+16&&o.y+o.h+16>y0});
 if(hit){var dy=Math.max.apply(null,others.map(function(o){return o.y+o.h}))+40-y0;Object.keys(pos).forEach(function(id){pos[id].y+=dy})}
 S.undo={c:c,prev:sel.map(function(b){return [b.o.id,b.kind,b.x,b.y]})};
 var jobs=sel.map(function(b){var p=pos[b.o.id];return moveBox(b.o.id,b.kind,p.x,p.y,c)});
 return Promise.all(jobs).then(function(){S.multi=[];toastUndo('Tidied '+sel.length+' boxes as a '+shape+' picture.'+(sel.length>9?' That is more than 9 for one picture: consider splitting it onto another page.':''),undoTidy);bev('You tidied '+sel.length+' boxes on the canvas')});
}
/* notes and pictures in the order they are laid out: a picture comes right after the note it is linked to. list.on says
   which note that is. */
function tidyOrder(l){
 var on={},out=[],has=function(id,k){return l.some(function(b){return b.o.id===id&&b.kind===k})};
 l.forEach(function(b){if(b.kind!=='image')return;var id=b.o.id,e=EL.find(function(e){return e.type==='link'&&((e.from===id&&has(e.to,'note'))||(e.to===id&&has(e.from,'note')))});if(e)on[id]=e.from===id?e.to:e.from});
 l.forEach(function(b){if(on[b.o.id])return;out.push(b);l.forEach(function(p){if(on[p.o.id]===b.o.id)out.push(p)})});
 out.on=on;return out;
}
/* rows and columns as large as what is in them, so a wide note or a picture covers nothing */
function tidyGrid(l,cols,x0,y0,pos){
 var x=x0,y=y0,w=[],hh=[];
 l.forEach(function(b,j){var k=j%cols,n=Math.floor(j/cols);w[k]=Math.max(w[k]||NW,b.w);hh[n]=Math.max(hh[n]||Math.max(NH,90),b.h)});
 l.forEach(function(b,j){if(j%cols===0){x=x0;if(j)y+=hh[j/cols-1]+GY}pos[b.o.id]={x:x,y:y};x+=w[j%cols]+40});
}
function moveBox(id,kind,x,y,c){x=Math.round(x);y=Math.round(y);if(kind==='item'||noteAway(id,c))return saveItemLay(id,c,{x:x,y:y});return patch('boardels',id,{x:x,y:y})}
function undoTidy(){var u=S.undo;if(!u)return;S.undo=null;return Promise.all(u.prev.map(function(p){return moveBox(p[0],p[1],p[2],p[3],u.c)})).then(function(){toast('Tidy undone.')})}
function tidyBar(c){var m=S.multi.length>1;return [h('button',{class:'btn',type:'button',disabled:!m,title:m?'':'Shift-click two or more boxes first',onclick:function(){groupSel(c)},text:'Group'+(m?' ('+S.multi.length+')':'')}),h('button',{class:'btn',type:'button',onclick:guard(function(){return tidy(c)}),text:m?'Tidy ('+S.multi.length+')':'Tidy up'}),]}
