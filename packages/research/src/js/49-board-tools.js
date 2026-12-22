/* ---------- board view controls (stream H): toolbar, rectangle and lasso select, pan, zoom,
 hide and show, edge labels and split; collapse and hide on pages ----------
 View settings only: they never change data, sharing or export. They are saved per person
 (user settings), so each person keeps their own view of each board and page. */
var BZ_STEPS=[0.1,0.25,0.33,0.5,0.67,0.8,1,1.25,1.5,2,3,4];
function bview(){return userSet('boardView')||{}}
function bkey(c){return (T?T.id:'')+'_'+((c&&c.cid)||'main')}
function bHiddenList(c){return (bview()[bkey(c)]||{}).hidden||[]}
function bHidden(c,id){return bHiddenList(c).indexOf(id)>=0}
/* view settings change only the person's own view: save, then redraw at once */
function saveView(f){var r=saveUser(f);render();return Promise.resolve(r).catch(handleErr)}
function saveBview(c,f){var all=Object.assign({},bview()),k=bkey(c);all[k]=Object.assign({},all[k]||{},f);return saveView({boardView:all})}
function bZoom(){return S.bzoom||1}
function setZoom(z){S.bzoom=Math.max(BZ_STEPS[0],Math.min(BZ_STEPS[BZ_STEPS.length-1],z));S.fit=false;render()}
function zoomStep(d){var z=bZoom(),i=BZ_STEPS.findIndex(function(x){return x>=z-1e-6});if(i<0)i=BZ_STEPS.length-1;setZoom(BZ_STEPS[Math.max(0,Math.min(BZ_STEPS.length-1,(BZ_STEPS[i]>z+1e-6&&d<0)?i-1:i+d))])}
/* shared freehand pointer capture: board lasso here, freehand drawing in stream K. Calls
 onMove(points) while drawing and onDone(points) at the end; points are in svg units. */
function freehand(svg,e,onMove,onDone){
 var pts=[svgPt(svg,e)],id=e.pointerId;
 function mv(ev){if(ev.pointerId!==id)return;var p=svgPt(svg,ev),l=pts[pts.length-1];if(Math.abs(p.x-l.x)+Math.abs(p.y-l.y)<2)return;pts.push(p);onMove&&onMove(pts)}
 function up(ev){if(ev.pointerId!==id)return;S.dropDrag=null;window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);onDone&&onDone(ev.type==='pointercancel'?[]:pts)}
 window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
 /* a second finger turns the gesture into a pan: this drops what the first one began */
 S.dropDrag=function(){up({pointerId:id,type:'pointercancel'})};
}
function inPoly(x,y,pts){var ins=false;for(var i=0,j=pts.length-1;i<pts.length;j=i++){var a=pts[i],b=pts[j];if(((a.y>y)!==(b.y>y))&&(x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x))ins=!ins}return ins}
/* background press on the board: rectangle select, lasso select or pan, by tool */
function bgDown(svg,e,c){
 if(e.button&&e.button!==0)return;
 var tool=S.btool||'select',wrap=svg.closest('.boardwrap');
 if(tool==='pan'){if(!wrap)return;var x0=e.clientX,y0=e.clientY,sl=wrap.scrollLeft,st=wrap.scrollTop;wrap.classList.add('panning');
  freehand(svg,e,function(){},function(){wrap.classList.remove('panning');S.skipClick=true});
  var mv=function(ev){wrap.scrollLeft=sl-(ev.clientX-x0);wrap.scrollTop=st-(ev.clientY-y0)};window.addEventListener('pointermove',mv);
  window.addEventListener('pointerup',function rm(){window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',rm)});return}
 var shape=s(tool==='lasso'?'path':'rect',{class:'marq'});svg.append(shape);S.dragging=true; /* no redraw under the shape */var add=e.shiftKey||e.metaKey||e.ctrlKey;
 freehand(svg,e,function(pts){var a=pts[0],b=pts[pts.length-1];
  if(tool==='lasso')shape.setAttribute('d','M'+pts.map(function(p){return p.x+' '+p.y}).join(' L')+' Z');
  else{shape.setAttribute('x',Math.min(a.x,b.x));shape.setAttribute('y',Math.min(a.y,b.y));shape.setAttribute('width',Math.abs(b.x-a.x));shape.setAttribute('height',Math.abs(b.y-a.y))}},
 function(pts){shape.remove();S.dragging=false;if(pts.length<3){render();return}S.skipClick=true;
  var a=pts[0],b=pts[pts.length-1],x0=Math.min(a.x,b.x),x1=Math.max(a.x,b.x),y0=Math.min(a.y,b.y),y1=Math.max(a.y,b.y);
  var hit=boardBoxes(c).filter(function(q){if(bHidden(c,q.o.id))return false;var cx=q.x+q.w/2,cy=q.y+q.h/2;return tool==='lasso'?inPoly(cx,cy,pts):(q.x<x1&&q.x+q.w>x0&&q.y<y1&&q.y+q.h>y0)}).map(function(q){return q.o.id});
  /* round ink alone, it picks those strokes; boxes come first when there are any (88o) */
  if(!hit.length&&!(add&&S.multi.length)&&inkCaught(c,function(x,y){return tool==='lasso'?inPoly(x,y,pts):x>=x0&&x<=x1&&y>=y0&&y<=y1},add))return;
  S.multi=add?S.multi.concat(hit.filter(function(id){return S.multi.indexOf(id)<0})):hit;S.sel='';render()});
}
/* the toolbar over the board; minimised to one button when the person wants the space */
function boardBar(c,svg){
 var mini=userSet('boardBar')==='mini',z=bZoom(),hid=bHiddenList(c).length;
 if(svg&&!S.fit){var w=+svg.getAttribute('width'),hh=+svg.getAttribute('height');svg.style.width=Math.round(w*z)+'px';svg.style.height=Math.round(hh*z)+'px'}
 var tb=function(label,tip,on,fn,pressed){return h('button',{type:'button',class:'btn small'+(on?' primary':''),title:tip,'aria-label':tip,'aria-pressed':pressed==null?null:(on?'true':'false'),onclick:fn,text:label})};
 if(mini)return h('div',{class:'bbar mini'},tb('\u2630','Show the canvas toolbar',false,function(){saveView({boardBar:'open'})}));
 var t=S.btool||'select',pick=function(x){return function(){S.btool=x;render()}};
 return h('div',{class:'bbar',role:'toolbar','aria-label':'Canvas tools'},
  tb('\u25ad','Select: drag on empty space to pick boxes in a rectangle',t==='select',pick('select'),1),
  tb('\u27b0','Lasso: draw around the boxes to pick',t==='lasso',pick('lasso'),1),
  tb('\u270b','Pan: drag to move around the canvas',t==='pan',pick('pan'),1),
  h('span',{class:'bsep'}),
  tb('\u2212','Zoom out',false,function(){zoomStep(-1)}),
  h('span',{class:'small bz',text:S.fit?'Fit':Math.round(z*100)+'%'}),
  tb('+','Zoom in',false,function(){zoomStep(1)}),
  tb('Fit','Fit everything on screen',!!S.fit,function(){S.fit=!S.fit;render()},1),
  tb('100%','Actual size',false,function(){S.fit=false;setZoom(1)}),
  h('span',{class:'bsep'}),
  S.multi.length?tb('Hide '+S.multi.length,'Hide the picked boxes from your view (nothing is deleted)',false,function(){var ids=S.multi.slice();S.multi=[];saveBview(c,{hidden:bHiddenList(c).concat(ids.filter(function(i){return !bHidden(c,i)}))}).then(function(){toastUndo('Hidden '+ids.length+' from your view.',function(){return saveBview(c,{hidden:bHiddenList(c).filter(function(i){return ids.indexOf(i)<0})})})})}):null,
  hid?tb(hid+' hidden, show','Show the boxes you hid on this canvas',false,function(){saveBview(c,{hidden:[]})}):null,
  tb('\u2013','Minimise the toolbar',false,function(){saveView({boardBar:'mini'})}));
}
/* ---------- edges: edit the label in place, or split the link around a new note ---------- */
function edgeEdit(e,c){
 var L=EL.find(function(x){return x.id===e});if(!L)return;
 openForm('Link',[{id:'label',label:'Label',value:L.label||'',hint:'How the two are related, such as maps to or depends on. Leave empty for no label.'},
  linkArrowField(L,linkEnd(L.from),linkEnd(L.to)),
  {id:'split',type:'check',label:'Split this link: put a new note in the middle, to add more detail'},
  {id:'note',label:'Note text, if you split',type:'textarea',rows:2,value:''}],'Save',function(v){
  var way=linkTurn(L,v.arrow),was=Object.assign({},L);
  if(!v.split)return patch('boardels',L.id,Object.assign({label:String(v.label||'').trim()},way)).then(function(){linkTurned('boardels',was,way);bev('You relabelled a link'+(v.label?' as '+v.label:''))});
  return splitEdge(Object.assign({},L,linkTurn(L,v.arrow)),String(v.label||'').trim(),String(v.note||'').trim()||'Detail',c);
 });
}
function splitEdge(L,label,text,c){
 var a=boxOf(L.from,c),b=boxOf(L.to,c);if(!a||!b)return Promise.reject(new Error('Both ends of the link must be on this canvas.'));
 var home=T._home||'p',P_=function(k,id){return storePath(COLL[k],home)+'/'+id},nid=uid(),l1=uid(),l2=uid(),t0=now();
 var x=Math.round((a.x+a.w/2+b.x+b.w/2)/2-TW/2),y=Math.round((a.y+a.h/2+b.y+b.h/2)/2-30);
 var base={topic:T.id,container:L.container||c.cid,by:'you',createdAt:t0,updatedAt:t0,rev:1};
 var note=Object.assign({type:'note',uid:S.me||'',text:text,x:x,y:y},base),
  way=linkArrow(L)?{arrow:linkArrow(L)}:{},
  e1=Object.assign({type:'link',from:L.from,to:nid,label:label},way,base),e2=Object.assign({type:'link',from:nid,to:L.to,label:label},way,base);
 try{if(typeof validateRec==='function'){validateRec('boardels',note);validateRec('boardels',e1);validateRec('boardels',e2)}}catch(err){return Promise.reject(err)}
 var orig=bare(EL.find(function(x){return x.id===L.id})||L),ops=[{set:P_('els',nid),data:note,undo:{del:P_('els',nid)}},{set:P_('els',l1),data:e1,undo:{del:P_('els',l1)}},{set:P_('els',l2),data:e2,undo:{del:P_('els',l2)}},{del:P_('els',L.id),undo:{set:P_('els',L.id),data:orig}}];
 return runOps(ops,'split a link').then(function(log){bev('You split a link with a new note');toastUndo('Link split.',function(){return undoOps(log)})});
}
/* ---------- pages: collapse or hide a container in your own view ---------- */
function pview(pid){return (userSet('pageView')||{})[pid]||{}}
function savePview(pid,f){var all=Object.assign({},userSet('pageView')||{});all[pid]=Object.assign({},all[pid]||{},f);return saveView({pageView:all})}
function pCollapsed(pid,cid){return (pview(pid).collapsed||[]).indexOf(cid)>=0}
function pHidden(pid,cid){return (pview(pid).hidden||[]).indexOf(cid)>=0}
function toggleIn(list,id){list=(list||[]).slice();var i=list.indexOf(id);if(i>=0)list.splice(i,1);else list.push(id);return list}
