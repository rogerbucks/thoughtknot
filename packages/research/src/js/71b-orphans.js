/* ---------- Orphans view: elements no page shows, loose containers and broken records (stream Y, spec/07) ----------
 It is 71b so it loads after 71's ctxAction. The view lists three groups for the open workspace.
 Broken records are links, relationships, positions and comments whose other end is gone.
 Then come containers on no page, and elements placed on no page's board.
 Each row can be opened, placed on a page or deleted. Deletes run as one journaled change
 with everything that hangs off them (spec/12), and the toast offers Undo. */
var ORPH={pick:{}};
function orIds(){var ids={main:1};Object.keys(COLL).forEach(function(k){(S[k]||[]).forEach(function(o){if(o.topic===T.id||k==='topics')ids[o.id]=1})});return ids}
function orOnPage(){var on={};PG.forEach(function(p){(p.containers||[]).forEach(function(c){on[c]=1})});return on}
/* what the view lists, worked out fresh from the loaded records */
function orFind(){
 var item={},el={},on=orOnPage(),all=orIds();I.forEach(function(i){item[i.id]=1});EL.forEach(function(e){el[e.id]=1});
 var cn={},place={};CN.forEach(function(c){cn[c.id]=place[c.id]=1});PG.forEach(function(p){place[p.id]=1}); /* a link can end at a section or a page (89zzyx) */
 var broken=[];
 EL.filter(function(e){return e.type==='link'&&(!(item[e.from]||el[e.from]||place[e.from])||!(item[e.to]||el[e.to]||place[e.to]))}).forEach(function(e){broken.push({k:'els',o:e,label:'Canvas link "'+(e.label||'link')+'"',why:'one end is gone'})});
 R.filter(function(r){return !item[r.from]||!item[r.to]}).forEach(function(r){broken.push({k:'rels',o:r,label:'Relationship "'+(r.label||'relates to')+'"',why:'one end is gone'})});
 LY.filter(function(l){return !(item[l.item]||el[l.item])||(l.container&&l.container!=='main'&&!cn[l.container])}).forEach(function(l){broken.push({k:'lay',o:l,label:'Position of '+(item[l.item]?nameCode(itemById(l.item)):el[l.item]?'a note':'a deleted note'),why:item[l.item]||el[l.item]?'its section is gone':'its note is gone'})});
 CM.filter(function(c){return c.target&&!all[c.target]&&!c.pin}).forEach(function(c){broken.push({k:'cms',o:c,label:'Comment "'+trunc(c.text||'',50)+'"',why:'what it was on is gone'})});
 var loose=CN.filter(function(c){return !on[c.id]}).map(function(c){var n=EL.filter(function(e){return e.container===c.id&&e.type==='note'}).length;return {k:'cns',o:c,label:c.name,why:(VIEWKINDS[c.kind]||c.kind)+(c.kind==='board'?', '+n+' note'+(n===1?'':'s'):'')}});
 var placed={};LY.forEach(function(l){if(l.container&&on[l.container])placed[l.item]=1});
 var noteOn={};EL.forEach(function(e){if(e.type==='note'&&e.container&&on[e.container])noteOn[e.id]=1});I.forEach(function(i){if(i.fromNote&&noteOn[i.fromNote])placed[i.id]=1});
 var nr={},nc={};R.forEach(function(r){nr[r.from]=(nr[r.from]||0)+1;if(r.to!==r.from)nr[r.to]=(nr[r.to]||0)+1});CM.forEach(function(c){nc[c.target]=(nc[c.target]||0)+1});
 var items=I.filter(function(i){return !placed[i.id]}).map(function(i){
  var rels=nr[i.id]||0,cms=nc[i.id]||0,why=[];
  why.push(rels?rels+' relationship'+(rels>1?'s':''):'no relationships');if(cms)why.push(cms+' comment'+(cms>1?'s':''));
  return {k:'items',o:i,label:nameCode(i),why:why.join(', '),st:i.status,alone:!rels&&!cms}}).sort(function(a,b){return (b.alone?1:0)-(a.alone?1:0)||String(a.label).localeCompare(String(b.label))});
 return {broken:broken,loose:loose,items:items};
}
function orCount(){if(!T)return 0;var f=orFind();return f.broken.length+f.loose.length+f.items.filter(function(x){return x.alone}).length}
/* a delete takes what hangs off the record with it, so nothing new is left broken */
function orDelOps(list){
 var seen={},ops=[];function add(k,o){var key=k+'|'+o.id;if(seen[key])return;seen[key]=1;var p=storePath(COLL[k],o._home)+'/'+o.id;ops.push({del:p,undo:{set:p,data:bare(o)}})}
 list.forEach(function(x){
  if(x.k==='items'){R.forEach(function(r){if(r.from===x.o.id||r.to===x.o.id)add('rels',r)});LY.forEach(function(l){if(l.item===x.o.id)add('lay',l)});EL.forEach(function(e){if(e.type==='link'&&(e.from===x.o.id||e.to===x.o.id))add('els',e)});CM.forEach(function(c){if(c.target===x.o.id)add('cms',c)})}
  if(x.k==='cns'){noteKeepOps(x.o.id).forEach(function(op){var r=gwPathRec(op.upd||op.del);seen[(op.upd?'els':'lay')+'|'+r.id]=1;ops.push(op)});EL.forEach(function(e){if(e.container===x.o.id)add('els',e)});LY.forEach(function(l){if(l.container===x.o.id)add('lay',l)});CM.forEach(function(c){if(c.target===x.o.id)add('cms',c)})}
  if(x.k==='cns'||x.k==='pgs')cdlLinks(x.o.id).forEach(function(e){add('els',e)});
  add(x.k,x.o);
 });
 return ops;
}
function orDelete(list,what){
 if(!list.length)throw new Error('Tick what to delete first.');
 if(!canChange(T))throw new Error('Only the person who shared this workspace can delete from it.');
 var ops=orDelOps(list),extra=ops.length-list.length;
 return new Promise(function(ok){askConfirm('Delete '+what+'?','This deletes '+list.length+' record'+(list.length>1?'s':'')+(extra>0?', and '+extra+' link'+(extra>1?'s':'')+', position'+(extra>1?'s':'')+' or comment'+(extra>1?'s':'')+' that hang off them':'')+'. Undo puts everything back.','Delete',function(){
  return runOps(ops,'Delete orphans').then(function(log){ORPH.pick={};bev('You deleted '+list.length+' orphan records');toastUndo('Deleted '+list.length+'.',function(){return undoOps(log).then(function(){toast('Delete undone.')})});ok()})})});
}
/* place elements on a page's board, or show a container on a page */
function orBoards(){var out=[];PG.forEach(function(p){(p.containers||[]).forEach(function(cid){var c=cById(cid);if(c&&c.kind==='board'&&cid!=='main')out.push({p:p,c:c})})});return out}
function orPlace(list){
 var its=list.filter(function(x){return x.k==='items'}),cs=list.filter(function(x){return x.k==='cns'});
 if(!its.length&&!cs.length)throw new Error('Tick notes or sections to place.');
 var opts=its.length?orBoards().map(function(b,i){return [String(i),b.p.name+' \u203a '+b.c.name]}):PG.map(function(p,i){return [String(i),p.name]});
 if(!opts.length)throw new Error(its.length?'No page has a canvas yet. Make a page first.':'Make a page first.');
 openForm('Place on a page',[{id:'to',label:its.length?'Canvas on a page':'Page',type:'select',options:opts,hint:its.length?'Notes go on that canvas; ticked sections stay as they are.':'A section on a page without a dot in its name becomes publishable.'}],'Place',function(v){
  var ops=[];
  if(its.length){var b=orBoards()[+v.to],ctx={cid:b.c.id},base=allBoxes(null,ctx).length;
   its.forEach(function(x,n){var k=lkey(x.o.id,ctx),pt=freeSlot(allBoxes(null,ctx),null)||{x:40,y:40+base*24},p=storePath(COLL.lay,T._home==='s'?'s':'p')+'/'+k;
    ops.push({set:p,check:true,data:{topic:T.id,item:x.o.id,container:b.c.id,x:pt.x+n*30,y:pt.y+n*30,by:'you',createdAt:now(),updatedAt:now(),rev:1},undo:{del:p}})})}
  var pg=its.length?null:PG[+v.to];
  if(pg){var was=bare(pg),p=storePath(COLL.pgs,pg._home)+'/'+pg.id,list=(pg.containers||[]).concat(cs.map(function(x){return x.o.id}).filter(function(id){return (pg.containers||[]).indexOf(id)<0}));
   ops.push({upd:p,data:{containers:list,updatedAt:now(),rev:(pg.rev||0)+1},undo:{set:p,data:was}})}
  return runOps(ops,'Place orphans').then(function(log){ORPH.pick={};toastUndo('Placed '+(its.length||cs.length)+'.',function(){return undoOps(log).then(function(){toast('Place undone.')})})});
 });
}
/* ---------- the view ---------- */
function orRow(x,acts){
 var key=x.k+'|'+x.o.id,cb=h('input',{type:'checkbox','aria-label':'Pick '+x.label});cb.checked=!!ORPH.pick[key];
 cb.addEventListener('change',function(){if(cb.checked)ORPH.pick[key]=x;else delete ORPH.pick[key]});
 return ctxMark(h('li',{class:'orrow'},cb,' ',acts.open?h('a',{href:'#',onclick:function(e){e.preventDefault();acts.open()},text:x.label}):h('span',{text:x.label}),' ',x.st?pill(x.st):null,h('span',{class:'small mute',text:'  '+x.why})),'orphan',x.k+'|'+x.o.id);
}
function orGroup(title,hint,list,open,tools){
 return sec(title+' ('+list.length+')',h('p',{class:'sowhat',text:hint}),list.length?h('div',null,
  h('div',{class:'frow'},btn('Pick all',function(){list.forEach(function(x){ORPH.pick[x.k+'|'+x.o.id]=x});render()}),btn('Pick none',function(){list.forEach(function(x){delete ORPH.pick[x.k+'|'+x.o.id]});render()}),tools),
  h('ul',{class:'navl orlist'},growList('orphans:'+title,list,function(x){return orRow(x,{open:open&&function(){open(x)}})}))):h('p',{class:'empty',text:'None.'}));
}
function orPicked(list){return list.filter(function(x){return ORPH.pick[x.k+'|'+x.o.id]})}
regView('orphans',{label:'Orphans'});
VIEWS.orphans=function(){
 if(!T)return noTopic();
 var f=orFind(),g=guard;
 return h('div',{class:'stack'},
  sec('Orphans',h('p',{class:'sowhat',text:'Notes and records that no page shows, or whose other end is gone. Open one to look, place it on a page, or delete it. Deletes take their links, positions and comments along, and Undo puts everything back.'})),
  orGroup('Broken records','Links, relationships, positions and comments that point at something deleted. Safe to clean up.',f.broken,null,btn('Delete picked',g(function(){return orDelete(orPicked(f.broken),'broken records')}),'danger')),
  orGroup('Sections on no page','Canvases, tables and lists that no page shows. Show one on a page, or delete it with its notes.',f.loose,function(){go('containers')},h('span',null,btn('Show on a page\u2026',g(function(){return orPlace(orPicked(f.loose))})),' ',btn('Delete picked',g(function(){return orDelete(orPicked(f.loose),'containers')}),'danger'))),
  orGroup('Notes on no page','In Master data and the Main canvas, but placed on no page\'s canvas. Those with no relationships and no comments come first.',f.items,function(x){openTarget(x.o.id)},h('span',null,btn('Place on a page\u2026',g(function(){return orPlace(orPicked(f.items))})),' ',btn('Delete picked',g(function(){return orDelete(orPicked(f.items),'notes')}),'danger'))));
};
ctxAction({id:'orph.del',group:'z',danger:true,label:'Delete with its links\u2026',when:function(t){return t.kind==='orphan'},run:function(t){var f=orFind(),x=f.items.concat(f.loose,f.broken).find(function(y){return y.k+'|'+y.o.id===t.id});if(x)return orDelete([x],'"'+x.label+'"')}});
