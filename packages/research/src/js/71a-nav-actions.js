/* ---------- navigator actions: drag and drop, move, copy, reorder, rename and Undo (stream X, spec/07). It is 71a so it loads after 71's ctxAction ----------
 Rows in the side bar tree carry data-key: w:<workspace>, pg:<workspace> (its Pages group), p:<page>, pc:<page>:<container>.
 Drag a page onto a page to put it inside, or near a row's top or bottom edge to put it before or after.
 Hold the copy key while dropping to copy instead: Option on a Mac, Ctrl elsewhere, as file managers do.
 A page dropped on another workspace moves there, with a preview first. A container row moves to the page it is dropped on.
 The same actions are in the context menu (right-click, long-press, Menu key) and on keys while a row has focus.
 Every change is one write, or one journaled change (spec/12), and the toast offers Undo. */
var NAVX={clip:null,undo:null};
function navParse(k){var m=/^(w|pg|p|pc):([^:]+)(?::(.+))?$/.exec(k||'');return m?{t:m[1],id:m[2],cid:m[3]||''}:null}
function navPg(id){return (S.pgs||[]).find(function(p){return p.id===id})}
function navTopic(id){return S.topics.find(function(t){return t.id===id})}
function navSibs(tid,parent,ex){return (S.pgs||[]).filter(function(p){return p.topic===tid&&(p.parent||'')===(parent||'')&&p.id!==ex}).sort(function(a,b){return (a.at||0)-(b.at||0)})}
/* the order value for slot i among sorted siblings: between its neighbours, or past either end */
function navAt(sibs,i){var a=sibs[i-1],b=sibs[i];if(!sibs.length)return now();if(!a)return (b.at||0)-1000;if(!b)return Math.max((a.at||0)+1,now());return ((a.at||0)+(b.at||0))/2}
function navUnder(pid,anc){var p=navPg(pid),n=0;while(p&&n<12){if(p.id===anc)return true;p=p.parent?navPg(p.parent):null;n++}return false}
function navDone(msg,undo){NAVX.undo=undo;toastUndo(msg,function(){NAVX.undo=null;return undo()})}
function navPath(k,o){return storePath(COLL[k],o._home)+'/'+o.id}
function navUpd(k,o,f){var p=navPath(k,o);return {upd:p,data:Object.assign({},f,{updatedAt:now(),rev:(o.rev||0)+1}),undo:{set:p,data:bare(o)}}}
function navNew(k,o,nid,f){var p=storePath(COLL[k],o._home)+'/'+nid;return {set:p,check:true,data:Object.assign(copyBare(o),f,{copyOf:o.id,createdAt:now(),updatedAt:now(),rev:1}),undo:{del:p}}}
function navRun(ops,label,msg){return runOps(ops,label).then(function(log){navDone(msg,function(){return undoOps(log).then(function(){toast(label+' undone.')})})})}
/* where a drop or a paste lands: {tid, parent, i} */
function navDest(row,zone,ex){
 var k=navParse(row);if(!k)return null;
 if(k.t==='w'||k.t==='pg')return {tid:k.id,parent:'',i:navSibs(k.id,'',ex).length};
 var tp=navPg(k.id);if(!tp||tp.id===ex)return null;
 if(k.t==='pc'||zone==='in')return {tid:tp.topic,parent:tp.id,i:navSibs(tp.topic,tp.id,ex).length};
 var sibs=navSibs(tp.topic,tp.parent||'',ex),j=sibs.indexOf(tp);
 return {tid:tp.topic,parent:tp.parent||'',i:j+(zone==='after'?1:0)};
}
/* ---------- pages ---------- */
function navMovePage(pid,d){
 var pg=navPg(pid);if(!pg||!d)return Promise.resolve();
 if(d.parent&&(d.parent===pid||navUnder(d.parent,pid)))throw new Error('A page cannot go inside itself.');
 if(d.tid!==pg.topic)return navMoveAcross(pg,d);
 if(!canChange(navTopic(pg.topic)))throw new Error('Only the person who shared this workspace can rearrange it.');
 var sibs=navSibs(d.tid,d.parent,pid),was={parent:pg.parent||'',at:pg.at||0},to={parent:d.parent,at:navAt(sibs,Math.min(d.i,sibs.length))};
 if(to.parent===was.parent&&to.at===was.at)return Promise.resolve();
 return patch('pages',pid,to).then(function(){bev('You moved page "'+pg.name+'"');navDone('Moved "'+pg.name+'".',function(){return patch('pages',pid,was)})});
}
/* to another workspace: the page, its subpages, containers and what they show go together (stream F's plan) */
function navMoveAcross(pg,d){
 var to=navTopic(d.tid);if(!to||!canChange(to)||pg.topic!==T.id)throw new Error('You can move pages only out of the open workspace, into one you own.');
 var pl=splitPlan({pages:[pg.id],containers:[],items:[],notes:[]},{}),n={};pl.moves.forEach(function(m){n[m.k]=(n[m.k]||0)+1});
 var at=navAt(navSibs(d.tid,d.parent),d.i);
 var ops=moveOps(pl.moves,T.id,d.tid,to._home==='s'?'s':'p',function(x){return x.k==='pgs'&&x.o.id===pg.id?{parent:d.parent,at:at}:null}).concat(dropOps(pl.drop),patchOps(pl.patches));
 var what=[['pgs','page'],['cns','container'],['items','note'],['els','canvas note or link'],['cms','comment']].filter(function(x){return n[x[0]]}).map(function(x){return n[x[0]]+' '+x[1]+(n[x[0]]>1?'s':'')}).join(', ');
 return new Promise(function(ok){askConfirm('Move to "'+to.name+'"?','This moves '+what+' out of "'+T.name+'". Notes shown on these canvases leave this workspace\'s Master data too.'+(pl.drop.length?' '+pl.drop.length+' links or positions that would cross workspaces are removed.':'')+' Undo puts everything back.','Move',function(){return navRun(ops,'Move to workspace','Moved "'+pg.name+'" to "'+to.name+'".').then(ok)})});
}
/* a copy in the open workspace: the page, its subpages, and copies of their containers, notes, links and positions.
 Elements in Master data are shared, not copied, and so is the Main board. */
function navCopyOps(pid,d){
 var map={},sub={},ops=[];
 function cont(cid){
  if(cid==='main'||map[cid])return map[cid]||cid;var c=CN.find(function(x){return x.id===cid});if(!c)return null;
  var nc=uid();map[cid]=nc;ops.push(navNew('cns',c,nc,{}));
  EL.filter(function(e){return e.container===cid&&e.type!=='link'}).forEach(function(e){map[e.id]=uid()});
  EL.filter(function(e){return e.container===cid}).forEach(function(e){var f={container:nc};if(e.type==='link'){f.from=map[e.from]||e.from;f.to=map[e.to]||e.to}if(e.members)f.members=e.members.map(function(m){return map[m]||m});ops.push(navNew('els',e,map[e.id]||uid(),f))});
  LY.filter(function(l){return l.container===cid}).forEach(function(l){ops.push(navNew('lay',l,T.id+'_'+nc+'_'+l.item,{container:nc}))});
  return nc;
 }
 function page(p,parent,at,root,dep){if(dep>8)return;var np=uid(),old=p.id;sub[old]=np;
  var pf={parent:parent,at:at,name:root?p.name+' (copy)':p.name,containers:(p.containers||[]).map(cont).filter(Boolean)};
  if(p.note)pf.note=map[p.note]||''; /* a note's page follows the copy of its note, or stands alone */
  ops.push(navNew('pgs',p,np,pf));
  kidsOf(p.id).forEach(function(k){page(k,np,k.at||0,false,dep+1)});return np}
 var src=PG.find(function(p){return p.id===pid});if(!src)return null;
 var nid=page(src,d.parent,navAt(navSibs(T.id,d.parent),d.i),true,0);
 /* links and cards that name a section or a sub-page name its copy, whichever of them was copied first */
 var to=function(id){return map[id]||sub[id]||id};
 ops.forEach(function(op){var d=op.data;if(d.type==='link'){d.from=to(d.from);d.to=to(d.to)}else if(d.type==='card'){d.page=to(d.page);d.refId=to(d.refId)}});
 return {ops:ops,id:nid,name:src.name};
}
function navCopyPage(pid,d){
 if(!d||d.tid!==T.id)throw new Error('Copies stay in the open workspace. Move a page to take it to another one.');
 if(!canChange(T))throw new Error('Only the person who shared this workspace can add to it.');
 var c=navCopyOps(pid,d);if(!c)return Promise.resolve();
 return navRun(c.ops,'Copy','Copied "'+c.name+'".').then(function(){bev('You copied page "'+c.name+'"')});
}
function navStep(pid,dir){var pg=navPg(pid);if(!pg)return Promise.resolve();var sibs=navSibs(pg.topic,pg.parent||''),j=sibs.indexOf(pg)+dir;if(j<0||j>=sibs.length)return Promise.resolve();
 return navMovePage(pid,{tid:pg.topic,parent:pg.parent||'',i:j})}
/* ---------- containers on pages ---------- */
function navMoveCont(cid,from,d,copy){
 var fp=navPg(from),tp=d&&d.parent?navPg(d.parent):null;if(!tp)throw new Error('Drop a section on a page.');
 if(tp.topic!==T.id||(fp&&fp.topic!==T.id))throw new Error('Sections move between pages of the open workspace.');
 var c=cById(cid);if(!c)return Promise.resolve();
 if(copy)return navCopyCont(c,tp);
 if(fp&&fp.id===tp.id)return Promise.resolve();
 var ops=[];if(fp)ops.push(navUpd('pgs',fp,{containers:(fp.containers||[]).filter(function(x){return x!==cid})}));
 if((tp.containers||[]).indexOf(cid)<0)ops.push(navUpd('pgs',tp,{containers:(tp.containers||[]).concat([cid])}));
 var go2=function(){return navRun(ops,'Move section','Moved "'+c.name+'" to "'+tp.name+'".')};
 if(!cPublic(cid)&&!/^\./.test(tp.name))
  return new Promise(function(ok){askConfirm('Make it public?','"'+c.name+'" is only on internal pages. On "'+tp.name+'" it becomes publishable.','Move it anyway',function(){return go2().then(ok)})});
 return go2();
}
function navCopyCont(c,tp){
 if(c.id==='main')throw new Error('The Main canvas is one canvas. Show it on the page instead.');
 var nc=uid(),map={},ops=[navNew('cns',c,nc,{name:c.name+' (copy)'})];
 EL.filter(function(e){return e.container===c.id&&e.type!=='link'}).forEach(function(e){map[e.id]=uid()});
 EL.filter(function(e){return e.container===c.id}).forEach(function(e){var f={container:nc};if(e.type==='link'){f.from=map[e.from]||e.from;f.to=map[e.to]||e.to}if(e.members)f.members=e.members.map(function(m){return map[m]||m});ops.push(navNew('els',e,map[e.id]||uid(),f))});
 LY.filter(function(l){return l.container===c.id}).forEach(function(l){ops.push(navNew('lay',l,T.id+'_'+nc+'_'+l.item,{container:nc}))});
 ops.push(navUpd('pgs',tp,{containers:(tp.containers||[]).concat([nc])}));
 return navRun(ops,'Copy section','Copied "'+c.name+'" to "'+tp.name+'".');
}
function navStepCont(pid,cid,dir){var pg=navPg(pid);if(pg)moveBlock(pg,cid,dir)}
/* ---------- clipboard inside the navigator: Cut, Copy, Paste ---------- */
function navClip(mode,k){NAVX.clip={mode:mode,k:k};toast((mode==='cut'?'Cut':'Copied')+'. Choose where, then Paste (or press '+(MAC?'\u2318':'Ctrl')+'+V).')}
function navPaste(row){
 var c=NAVX.clip,d=c&&navDest(row,'in',c.k.t==='p'?c.k.id:'');if(!c||!d)return Promise.resolve();
 if(c.k.t==='p'){if(c.mode==='cut'){NAVX.clip=null;return navMovePage(c.k.id,d)}return navCopyPage(c.k.id,d)}
 if(c.k.t==='pc'){var cut=c.mode==='cut';if(cut)NAVX.clip=null;return navMoveCont(c.k.cid,c.k.id,d,!cut)}
 return Promise.resolve();
}
/* pick a place from a list, for Move to and Copy to without dragging (touch, keyboard, screen readers) */
function navPick(title,pages,onlyMine,fn){
 var opts=[];S.topics.forEach(function(t){if(onlyMine&&t.id!==T.id)return;if(pages)opts.push(['w:'+t.id,t.name+' (top level)']);
  var walk=function(pid,dep){navSibs(t.id,pid).forEach(function(p){opts.push(['p:'+p.id,'\u00a0\u00a0'.repeat(dep+1)+p.name]);if(dep<8)walk(p.id,dep+1)})};walk('',0)});
 openForm(title,[{id:'to',label:'To',type:'select',options:opts}],title.replace(/\u2026$/,''),function(v){return fn(v.to)});
}
/* ---------- the tree rows: menu marks, dragging, dropping and keys ---------- */
function navRowKind(k){return k.t==='p'?'navpage':k.t==='pc'?'navcont':'navws'}
function navCanDrag(k){var p=navPg(k.id);return (k.t==='p'||k.t==='pc')&&p&&p.topic===T.id&&canChange(T)}
function navZone(row,e){var r=row.getBoundingClientRect(),y=(e.clientY-r.top)/(r.height||1);return y<0.28?'before':y>0.72?'after':'in'}
function navCopyKey(e){return MAC?e.altKey:e.ctrlKey}
function navClear(){[].forEach.call(document.querySelectorAll('#sidebody .trow.dropin,#sidebody .trow.dropbefore,#sidebody .trow.dropafter'),function(r){r.classList.remove('dropin','dropbefore','dropafter')})}
function navDecorate(){
 var body=$('#sidebody');if(!body||!T)return;
 [].forEach.call(body.querySelectorAll('.trow[data-key]'),function(row){
  var k=navParse(row.getAttribute('data-key'));if(!k||k.t==='p'&&!navPg(k.id))return;
  ctxMark(row,navRowKind(k),k.t==='pc'?k.cid:k.id,k.t==='pc'?k.id:'');
  if(navCanDrag(k)){row.draggable=true;var a=row.querySelector('a');if(a)a.draggable=false;row.setAttribute('aria-roledescription','draggable row')}
 });
 if(S.navFocus){var fr=body.querySelector('.trow[data-key="'+S.navFocus+'"] a');S.navFocus=null;if(fr)fr.focus()}
 if(body.dataset.navx)return;body.dataset.navx='1';
 body.addEventListener('dragstart',function(e){var row=e.target.closest&&e.target.closest('.trow[draggable="true"]');if(!row)return;
  S.navDrag=row.getAttribute('data-key');e.dataTransfer.effectAllowed='copyMove';e.dataTransfer.setData('text/plain',row.textContent.trim());row.classList.add('dragging')});
 body.addEventListener('dragend',function(){S.navDrag=null;navClear();[].forEach.call(body.querySelectorAll('.dragging'),function(r){r.classList.remove('dragging')})});
 body.addEventListener('dragover',function(e){var row=e.target.closest&&e.target.closest('.trow[data-key]'),src=navParse(S.navDrag);if(!row||!src)return;
  var k=navParse(row.getAttribute('data-key'));if(!k||k.t==='pc'||(src.t==='pc'&&k.t!=='p'))return;
  var z=src.t==='pc'||k.t!=='p'?'in':navZone(row,e);if(src.t==='p'&&!navDest(row.getAttribute('data-key'),z,src.id))return;
  e.preventDefault();e.dataTransfer.dropEffect=navCopyKey(e)?'copy':'move';navClear();row.classList.add('drop'+z)});
 body.addEventListener('dragleave',function(e){var row=e.target.closest&&e.target.closest('.trow');if(row&&!row.contains(e.relatedTarget))row.classList.remove('dropin','dropbefore','dropafter')});
 body.addEventListener('drop',function(e){var row=e.target.closest&&e.target.closest('.trow[data-key]'),src=navParse(S.navDrag);navClear();if(!row||!src)return;e.preventDefault();S.navDrag=null;
  var key=row.getAttribute('data-key'),k=navParse(key),copy=navCopyKey(e);
  navGuard(function(){if(src.t==='pc')return navMoveCont(src.cid,src.id,navDest(key,'in'),copy);
   var d=navDest(key,k.t==='p'?navZone(row,e):'in',src.id);return copy?navCopyPage(src.id,d):navMovePage(src.id,d)})});
 body.addEventListener('keydown',navKeys);
}
function navGuard(fn){try{var r=fn();if(r&&r.catch)r.catch(function(e){toast((e&&e.message)||'That did not save.')})}catch(e){toast(e.message||String(e))}}
/* keys while a row has focus: the usual edit keys, plus Alt+arrows to reorder */
function navKeys(e){
 var row=e.target.closest&&e.target.closest('.trow[data-key]');if(!row)return;var key=row.getAttribute('data-key'),k=navParse(key),mod=MAC?e.metaKey:e.ctrlKey,low=(e.key||'').toLowerCase(),run=null;
 if(!k)return;
 if(mod&&low==='c'&&navCanDrag(k))run=function(){navClip('copy',k)};
 else if(mod&&low==='x'&&navCanDrag(k))run=function(){navClip('cut',k)};
 else if(mod&&low==='v'&&NAVX.clip)run=function(){return navPaste(key)};
 else if(mod&&low==='d'&&k.t==='p'&&navCanDrag(k))run=function(){return navCopyPage(k.id,navDest('p:'+k.id,'after'))};
 else if(mod&&low==='z'&&NAVX.undo)run=function(){var u=NAVX.undo;NAVX.undo=null;return u()};
 else if(e.key==='F2'&&navCanDrag(k))run=function(){navRename(k)};
 else if(e.altKey&&(e.key==='ArrowUp'||e.key==='ArrowDown')&&navCanDrag(k)){var dir=e.key==='ArrowUp'?-1:1;run=function(){if(k.t==='pc')return navStepCont(k.id,k.cid,dir);return navStep(k.id,dir)}}
 if(!run)return;e.preventDefault();S.navFocus=key;navGuard(run);
}
function navRename(k){if(k.t==='p'){var p=navPg(k.id);if(p)pageForm(p)}else if(k.t==='pc'){var c=cById(k.cid);if(c&&!c.builtin)cForm(c)}}
var navDSorig=drawSide;
/* The row in use keeps the keyboard each time the list is drawn again, so its keys go on working. It does so without a
   scroll, as a scroll closes an open menu (71). */
function navRowLink(key){return document.querySelector('#sidebody .trow[data-key="'+key+'"] a')}
drawSide=function(){var a=document.activeElement,row=!S.navFocus&&a&&a.matches('#sidebody .trow[data-key] a')&&a.closest('.trow'),key=row&&row.getAttribute('data-key');
 var r=navDSorig.apply(this,arguments);try{navDecorate();var l=key&&navRowLink(key);if(l&&l!==document.activeElement)l.focus({preventScroll:true})}catch(e){}return r};
/* ---------- context menu entries for tree rows ---------- */
function navK(t){return t.kind==='navcont'?{t:'pc',id:t.page,cid:t.id}:t.kind==='navpage'?{t:'p',id:t.id}:{t:'w',id:t.id}}
function navRowKey(t){var k=navK(t);return k.t==='pc'?'pc:'+k.id+':'+k.cid:k.t+':'+k.id}
function navMine(t){return (t.kind==='navpage'||t.kind==='navcont')&&navCanDrag(navK(t))}
var NAVKEY=MAC?'\u2318':'Ctrl+';
ctxAction({id:'nav.open',group:'a',label:'Open',when:function(t){return t.kind==='navpage'||t.kind==='navcont'},run:function(t){var p=navPg(t.kind==='navcont'?t.page:t.id);if(!p)return;if(p.topic!==S.topicId){S.topicId=p.topic;save();pick()}openPage(p.id);if(t.kind==='navcont')focusOn(t.id)}});
ctxAction({id:'nav.rename',group:'a',label:'Rename\u2026  (F2)',when:navMine,run:function(t){navRename(navK(t))}});
ctxAction({id:'nav.sub',group:'a',label:'New subpage',when:function(t){return t.kind==='navpage'&&navMine(t)},run:function(t){S.page=t.id;pageForm(null)}});
ctxAction({id:'nav.cut',group:'b',label:'Cut  ('+NAVKEY+'X)',when:navMine,run:function(t){navClip('cut',navK(t))}});
ctxAction({id:'nav.copy',group:'b',label:'Copy  ('+NAVKEY+'C)',when:navMine,run:function(t){navClip('copy',navK(t))}});
ctxAction({id:'nav.paste',group:'b',label:function(){return 'Paste '+(NAVX.clip&&NAVX.clip.mode==='cut'?'(move) ':'')+'inside  ('+NAVKEY+'V)'},when:function(t){return !!NAVX.clip&&(t.kind==='navpage'||t.kind==='navws')&&!(NAVX.clip.k.t==='pc'&&t.kind==='navws')},run:function(t){return navPaste(navRowKey(t))}});
ctxAction({id:'nav.dup',group:'b',label:'Duplicate  ('+NAVKEY+'D)',when:function(t){return t.kind==='navpage'&&navMine(t)},run:function(t){return navCopyPage(t.id,navDest('p:'+t.id,'after'))}});
ctxAction({id:'nav.moveto',group:'c',label:'Move to\u2026',when:navMine,run:function(t){var k=navK(t);navPick('Move to\u2026',k.t==='p',k.t==='pc',function(v){return k.t==='pc'?navMoveCont(k.cid,k.id,navDest(v,'in'),false):navMovePage(k.id,navDest(v,'in',k.id))})}});
ctxAction({id:'nav.copyto',group:'c',label:'Copy to\u2026',when:navMine,run:function(t){var k=navK(t);navPick('Copy to\u2026',k.t==='p',true,function(v){return k.t==='pc'?navMoveCont(k.cid,k.id,navDest(v,'in'),true):navCopyPage(k.id,navDest(v,'in'))})}});
ctxAction({id:'nav.up',group:'c',label:'Move up  (Alt+\u2191)',when:navMine,run:function(t){var k=navK(t);return k.t==='pc'?navStepCont(k.id,k.cid,-1):navStep(k.id,-1)}});
ctxAction({id:'nav.down',group:'c',label:'Move down  (Alt+\u2193)',when:navMine,run:function(t){var k=navK(t);return k.t==='pc'?navStepCont(k.id,k.cid,1):navStep(k.id,1)}});
ctxAction({id:'nav.unshow',group:'z',danger:true,label:'Remove from page',when:function(t){return t.kind==='navcont'&&navMine(t)},run:function(t){var p=navPg(t.page);if(p)hideBlock(p,t.id)}});
ctxAction({id:'nav.undo',group:'z',label:'Undo last navigator change  ('+NAVKEY+'Z)',when:function(t){return !!NAVX.undo&&/^nav/.test(t.kind)},run:function(){var u=NAVX.undo;NAVX.undo=null;return u()}});
