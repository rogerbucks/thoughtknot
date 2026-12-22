/* ---------- notes not filed yet (spec/35, spec/36) ----------
 They live in the person's Inbox. Each person has one Inbox: a private workspace record marked inbox: true (scratch: true on older ones).
 It is kept out of the workspace lists. Its page "Notes" shows its Main canvas; .Archive holds the rest.
 So a scratch note is any board element: a note, a picture, a drawing, or a group holding several.
 File into… moves them, with their links, comments and to-dos, to a workspace, page or board.
 It is one journaled change with Undo and provenance.
 Claude may suggest a home; the person picks it. Break down sends a note to a workspace's Inbox. */
var SCR_WEEK=7*24*3600*1000,SCR_UNITS={note:1,image:1,ink:1,group:1};
function scratchTopic(){var l=((SH.p&&SH.p.topics)||[]).filter(function(t){return t.scratch||t.inbox});l.sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0)});return l[0]||null}
function isScratch(tid){var s=scratchTopic();return !!(s&&tid&&tid===s.id)}
function scrEl(id){return (S.els||[]).find(function(e){return e.id===id})}
/* the things on a scratch board a person files: notes, pictures, drawings and groups not inside another group */
function scrUnits(cid){var s=scratchTopic();if(!s)return [];var els=(S.els||[]).filter(function(e){return e.topic===s.id&&(e.container||'main')===(cid||'main')});
 var inGroup={};els.forEach(function(e){if(e.type==='group')(e.members||[]).forEach(function(m){inGroup[m]=1})});
 return els.filter(function(e){return SCR_UNITS[e.type]&&!inGroup[e.id]})}
function scratchCount(){return scrUnits('main').length}
function scrStale(){return scrUnits('main').filter(function(e){return now()-(e.createdAt||now())>SCR_WEEK})}
function scrLabel(e){return e.type==='group'?'group "'+trunc(e.label||'',40)+'"':e.type==='image'?'picture':e.type==='ink'?'drawing':'"'+trunc(String(e.text||'').replace(/\s+/g,' '),40)+'"'}
function scrPlural(n,w){return n+' '+w+(n===1?'':'s')}
/* ---------- the Scratch record: made the first time it is opened ---------- */
function ensureScratch(){
 var s=scratchTopic();if(s)return Promise.resolve(s);
 if(!S.loaded||!S.loaded.topics||!SH.raw)return Promise.reject(new Error('Your store has not opened yet. Try again in a moment.'));
 var tid=uid(),pid=uid(),apid=uid(),acid=uid(),t={name:'Inbox',scratch:true,inbox:true,uid:S.me||'',page:pid,archive:acid,archivePage:apid,w5:{},rules:[],reviewers:[],createdAt:now()};
 var p=function(c,id){return pPath(c)+'/'+id},ops=[];
 [['topics',tid,t],['pages',pid,{topic:tid,name:'Notes',parent:'',at:now(),containers:['main'],createdAt:now()}],
  ['containers',acid,{topic:tid,name:'Archive',kind:'board',filter:{},createdAt:now()}],
  ['pages',apid,{topic:tid,name:'.Archive',parent:pid,at:now()+1,containers:[acid],createdAt:now()}]].forEach(function(x){
  var d=Object.assign({},x[2],{updatedAt:now(),rev:1});validateRec(x[0],d);ops.push({set:p(x[0],x[1]),data:d,check:true,undo:{del:p(x[0],x[1])}})});
 return runOps(ops,'Make the Inbox').then(function(){var rec=Object.assign({},t,{id:tid,_home:'p'});SH.p.topics=(SH.p.topics||[]).concat([rec]);return rec});
}
function openScratch(archive){
 return ensureScratch().then(function(s){S.topicId=s.id;S.wantTopic='';S.sel='';S.multi=[];S.focus='';S.page=archive?s.archivePage:s.page;go('pages')}).catch(handleErr);
}
/* ---------- keep the Scratch record out of the workspace lists; open it when it is the current one ---------- */
var pickBeforeScratch=pick;
pick=function(){
 var s=scratchTopic();
 S.topics=(S.topics||[]).filter(function(t){return !t.scratch&&!t.inbox});
 if(s&&(S.topicId===s.id||S.wantTopic===s.id)){
  S.topicId=s.id;S.wantTopic='';T=s;applyTopicModel(T);
  var mine=function(a){return (a||[]).filter(function(o){return o.topic===s.id})};
  I=mine(S.items);R=mine(S.rels);Q=mine(S.qs);P=mine(S.plans);SR=mine(S.srcs);RV=mine(S.revs);EL=mine(S.els);LY=mine(S.lay);PG=mine(S.pgs);CN=mine(S.cns);CM=mine(S.cms);
  applyWsSettings();return;
 }
 return pickBeforeScratch.apply(this,arguments);
};
/* scratch notes are private until filed: no sharing of the Scratch area itself */
function scrNoShare(){toast('Your Inbox is private. File notes into a workspace to share them.')}
var shareWorkspaceBeforeScratch=shareWorkspace;
shareWorkspace=function(){if(T&&isScratch(T.id))return Promise.reject(new Error('Your Inbox is private. File notes into a workspace to share them.'));return shareWorkspaceBeforeScratch.apply(this,arguments)};
var sharePartsBeforeScratch=shareParts;
shareParts=function(){if(T&&isScratch(T.id))return Promise.reject(new Error('Your Inbox is private. File notes into a workspace to share them.'));return sharePartsBeforeScratch.apply(this,arguments)};
document.addEventListener('click',function(e){var b=e.target&&e.target.closest&&e.target.closest('#shareBtn');if(b&&T&&isScratch(T.id)){e.preventDefault();e.stopImmediatePropagation();scrNoShare()}},true);
/* ---------- what moves with the picked notes ---------- */
function scrClosure(ids){
 var s=scratchTopic(),tid=s?s.id:'',set={},n=0;
 var add=function(id,d){if(set[id]||d>8)return;var e=scrEl(id),it=(S.items||[]).find(function(x){return x.id===id&&x.topic===tid});
  if(e&&e.topic===tid&&e.type!=='link'){set[id]='els';n++;if(e.type==='group')(e.members||[]).forEach(function(m){add(m,d+1)})}else if(it){set[id]='items';n++}};
 ids.forEach(function(id){add(id,0)});
 var move=[],drop=[],fix=[];
 (S.els||[]).forEach(function(e){if(e.topic!==tid)return;
  if(set[e.id])move.push({k:'els',o:e});
  else if(e.type==='link'&&(set[e.from]||set[e.to])){if(set[e.from]&&set[e.to])move.push({k:'els',o:e});else drop.push({k:'els',o:e})}
  else if(e.type==='group'&&(e.members||[]).some(function(m){return set[m]})){var rest=(e.members||[]).filter(function(m){return !set[m]});if(rest.length)fix.push({k:'els',o:e,f:{members:rest}});else drop.push({k:'els',o:e})}});
 (S.items||[]).forEach(function(i){if(i.topic===tid&&set[i.id])move.push({k:'items',o:i})});
 (S.lay||[]).forEach(function(l){if(l.topic===tid&&set[l.item])move.push({k:'lay',o:l})});
 (S.rels||[]).forEach(function(r){if(r.topic!==tid)return;if(set[r.from]&&set[r.to])move.push({k:'rels',o:r});else if(set[r.from]||set[r.to])drop.push({k:'rels',o:r})});
 (S.cms||[]).forEach(function(c){if(c.topic===tid&&set[c.target])move.push({k:'cms',o:c})});
 (S.plans||[]).forEach(function(p){if(p.topic===tid&&p.at&&p.at.k==='el'&&set[p.at.id])move.push({k:'plans',o:p})});
 return {set:set,n:n,move:move,drop:drop,fix:fix};
}
/* ---------- where things can go ---------- */
function scrDests(){
 var out=[];
 S.topics.filter(function(t){return !t.scratch&&canChange(t)}).sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0)}).forEach(function(t){
  out.push(['w:'+t.id,t.name+' \u203a Main canvas']);
  var walk=function(pid,dep){(S.pgs||[]).filter(function(p){return p.topic===t.id&&(p.parent||'')===(pid||'')}).sort(function(a,b){return (a.at||0)-(b.at||0)}).forEach(function(p){
   var pad='\u00a0\u00a0'.repeat(dep+1);out.push(['p:'+p.id,pad+p.name]);
   (p.containers||[]).forEach(function(cid){var c=(S.cns||[]).find(function(x){return x.id===cid&&x.topic===t.id&&x.kind==='board'});if(c)out.push(['c:'+cid,pad+'\u00a0\u00a0\u25b8 '+c.name])});
   if(dep<8)walk(p.id,dep+1)})};walk('',0)});
 return out;
}
function scrDest(key){
 var m=/^(w|p|c|a):(.+)$/.exec(key||'');if(!m)throw new Error('Pick where the notes go.');
 var s=scratchTopic(),tp=function(id){return S.topics.concat(s?[s]:[]).find(function(t){return t.id===id})};
 if(m[1]==='a'){return {t:s,cid:m[2],name:m[2]==='main'?'the Inbox':'the archive'}}
 if(m[1]==='w'){var t=tp(m[2]);if(!t)throw new Error('That workspace is gone.');return {t:t,cid:'main',name:t.name}}
 if(m[1]==='c'){var c=(S.cns||[]).find(function(x){return x.id===m[2]});var t2=c&&tp(c.topic);if(!t2)throw new Error('That canvas is gone.');return {t:t2,cid:c.id,name:c.name}}
 var pg=(S.pgs||[]).find(function(x){return x.id===m[2]}),t3=pg&&tp(pg.topic);if(!t3)throw new Error('That page is gone.');
 var cid=(pg.containers||[]).find(function(id){return id==='main'||(S.cns||[]).some(function(x){return x.id===id&&x.topic===pg.topic&&x.kind==='board'})});
 return {t:t3,cid:cid||'',page:pg,name:pg.name};
}
/* place the moved things below what the target board already holds, keeping their layout */
function scrOffset(move,tid,cid){
 var minX=1e9,minY=1e9,maxY=0;
 var pts=function(o,fn){if(o.type==='ink'&&Array.isArray(o.pts)){for(var i=0;i+1<o.pts.length;i+=2)fn(o.pts[i],o.pts[i+1],0)}else if(typeof o.x==='number'&&typeof o.y==='number')fn(o.x,o.y,o.h||80)};
 move.forEach(function(x){if(x.k==='els'||x.k==='lay')pts(x.o,function(px,py){minX=Math.min(minX,px);minY=Math.min(minY,py)})});
 (S.els||[]).forEach(function(e){if(e.topic===tid&&(e.container||'main')===cid)pts(e,function(px,py,hh){maxY=Math.max(maxY,py+hh)})});
 (S.lay||[]).forEach(function(l){if(l.topic===tid&&l.container===cid)pts(l,function(px,py,hh){maxY=Math.max(maxY,py+hh)})});
 if(minX>1e8)return {dx:0,dy:0};
 return {dx:40-minX,dy:(maxY?maxY+40:40)-minY};
}
function scrPath(k,home,id){return storePath(COLL[k],home)+'/'+id}
/* the ops for one filing: sets first, then the old copies removed, so a cut-off run is rolled back whole */
function scrFileOps(ids,d){
 var cl=scrClosure(ids);if(!cl.n)throw new Error('Nothing to file: pick a note in your Inbox.');
 if(!canChange(d.t))throw new Error('You cannot change "'+d.t.name+'".');
 var home=d.t._home==='s'?'s':'p',tid=d.t.id,cid=d.cid,ops=[],dels=[],pre=[];
 if(!cid){/* a page with no board yet: give it one, as a new page gets */
  cid=uid();var cd={topic:tid,name:d.page.name+' canvas',kind:'board',filter:{},createdAt:now(),updatedAt:now(),rev:1};validateRec('containers',cd);
  pre.push({set:scrPath('cns',home,cid),data:cd,check:true,undo:{del:scrPath('cns',home,cid)}});
  var pp=scrPath('pgs',d.page._home,d.page.id);pre.push({upd:pp,data:{containers:(d.page.containers||[]).concat([cid]),updatedAt:now(),rev:(d.page.rev||0)+1},undo:{set:pp,data:bare(d.page)}});
 }
 var off=scrOffset(cl.move,tid,cid);
 cl.move.forEach(function(x){var o=x.o,from=scrPath(x.k,o._home,o.id),nid=x.k==='lay'?tid+'_'+cid+'_'+o.item:o.id,to=scrPath(x.k,home,nid);
  var data=Object.assign(bare(o),{topic:tid,updatedAt:now(),rev:(o.rev||0)+1});if(home==='p'){delete data.sharedBy;delete data.sharedAt}
  if(x.k==='els'||x.k==='lay'){data.container=cid;
   if(o.type==='ink'&&Array.isArray(o.pts))data.pts=o.pts.map(function(v,i){return Math.max(0,Math.round((v+(i%2?off.dy:off.dx))*10)/10)});
   else if(typeof o.x==='number'&&typeof o.y==='number'){data.x=Math.max(0,Math.round(o.x+off.dx));data.y=Math.max(0,Math.round(o.y+off.dy))}}
  validateRec(COLL[x.k],data);
  ops.push({set:to,data:data,check:true,undo:from===to?{set:from,data:bare(o)}:{del:to}});
  if(from!==to)dels.push({del:from,undo:{set:from,data:bare(o)}})});
 cl.fix.forEach(function(x){var p=scrPath(x.k,x.o._home,x.o.id);ops.push({upd:p,data:Object.assign({},x.f,{updatedAt:now(),rev:(x.o.rev||0)+1}),undo:{set:p,data:bare(x.o)}})});
 cl.drop.forEach(function(x){var p=scrPath(x.k,x.o._home,x.o.id);dels.push({del:p,undo:{set:p,data:bare(x.o)}})});
 return {ops:pre.concat(ops,dels),n:ids.length,dropped:cl.drop.length};
}
function scrFile(ids,key){
 var d=scrDest(key),plan=scrFileOps(ids,d),what=scrPlural(plan.n,'note');
 return runOps(plan.ops,'File scratch notes').then(function(log){
  S.multi=[];S.sel='';if(typeof bev==='function')bev('You filed '+what+' into "'+d.name+'"');
  var msg=(d.t.scratch?(d.cid==='main'?'Moved '+what+' back to the Inbox.':'Archived '+what+'.'):'Filed '+what+' into "'+d.name+'".')+(plan.dropped?' '+scrPlural(plan.dropped,'link')+' to notes left behind removed.':'');
  toastUndo(msg,function(){return undoOps(log)});render();return log});
}
/* ---------- File into…: the picker, with Claude's suggestion as a proposal only ---------- */
function scratchFileInto(ids){
 ids=(ids||[]).filter(Boolean);if(!ids.length){toast('Pick a note first.');return}
 var opts=scrDests();if(!opts.length){toast('Make a workspace first: notes are filed into one.');return}
 openForm('File into\u2026',[{id:'to',label:'Where it goes',type:'select',options:opts,hint:'A workspace, a page or a canvas. Links between the notes, their comments and to-dos go with them. They stay not checked.'}],'File '+(ids.length>1?ids.length+' notes':'it'),function(v){return scrFile(ids,v.to)});
 var sel=dlg.querySelector('#f_to'),box=h('div',{class:'scrSuggest',id:'scrSuggest'});
 if(S.sample){var b=h('button',{class:'btn small',type:'button',id:'scrAsk',text:'Ask Claude where it belongs'});
  b.addEventListener('click',function(){b.disabled=true;box.replaceChildren(h('p',{class:'small mute',text:'Asking Claude\u2026'}));
   scrSuggest(ids,opts).then(function(r){
    if(!r){box.replaceChildren(h('p',{class:'small mute',text:'Claude had no suggestion. Pick a place yourself.'}));return}
    var lab=(opts.find(function(o){return o[0]===r.to})||['',''])[1].replace(/^\u00a0+/,'');
    box.replaceChildren(h('p',{class:'small'},h('b',{text:'Claude suggests: '}),lab+(r.why?' \u2014 '+r.why:'')),h('p',{class:'small mute',text:'A suggestion only. Nothing moves until you press File.'}),
     h('button',{class:'btn small',type:'button',id:'scrUse',text:'Use this',onclick:function(){if(sel)sel.value=r.to}}));
   }).catch(function(e){box.replaceChildren(h('p',{class:'small mute',text:(e&&e.message)||'Claude could not answer.'}))}).then(function(){b.disabled=false});
  });
  box.append(b);
 }
 var form=dlg.querySelector('form');if(form)form.insertBefore(box,form.querySelector('.ferr'));
}
function scrSuggest(ids,opts){
 var cl=scrClosure(ids),texts=[];Object.keys(cl.set).forEach(function(id){var e=scrEl(id);if(e&&(e.text||e.label||e.alt))texts.push(trunc(String(e.text||e.label||e.alt),400))});
 var places=opts.slice(0,300).map(function(o){return o[0]+' = '+o[1].replace(/\u00a0/g,' ').trim()});
 var prompt='You suggest where loose research notes belong. Answer with JSON only: {"to":"<one key from the list>","why":"<one short sentence>"}. Use "" for to when nothing fits.\nNotes: '+JSON.stringify(texts.slice(0,20))+'\nPlaces (key = name):\n'+places.join('\n');
 return ask(prompt,{cache:false}).then(function(r){var d=r.data;if(!d||typeof d.to!=='string')return null;return opts.some(function(o){return o[0]===d.to})?{to:d.to,why:trunc(str(d.why),200)}:null});
}
/* ---------- Break down: send note text to a workspace's Inbox instead ---------- */
function scratchBreakDown(ids){
 var cl=scrClosure(ids||[]),texts=[];
 Object.keys(cl.set).forEach(function(id){var e=scrEl(id);if(e&&e.type==='note'&&e.text)texts.push(String(e.text))});
 var other=Object.keys(cl.set).filter(function(id){var e=scrEl(id);return !e||(e.type!=='note'&&e.type!=='group')}).length;
 if(other||!texts.length){toast('Only text notes can be broken down. File pictures, drawings and items instead, or pick only the notes.');return}
 var ws=S.topics.filter(function(t){return !t.scratch&&canChange(t)});if(!ws.length){toast('Make a workspace first: the note is broken down into one.');return}
 openForm('Break down',[{id:'to',label:'Into the workspace',type:'select',options:ws.map(function(t){return [t.id,t.name]}),hint:'Claude takes the text apart into pages, items, questions and to-dos there. The note becomes a thought in your Inbox; Undo brings it back.'}],'Break down',function(v){
  var t=ws.find(function(x){return x.id===v.to});if(!t)throw new Error('Pick a workspace.');
  var text=texts.join('\n\n');if(text.length>CAP_MAX)throw new Error('That is longer than '+CAP_MAX+' characters. Break it into smaller notes first.');
  var ops=[],cid=uid(),pid=uid();
  capNew(ops,'captures',cid,{topic:scratchTopic().id,fromTopic:t.id,text:text,via:'scratch',by:'you',uid:S.me||'',state:'new',plan:pid,made:[],createdAt:now()});
  capNew(ops,'plans',pid,{topic:t.id,pri:'Medium',action:'Break down: "'+trunc(text.replace(/\s+/g,' '),60)+'"',why:'Note from the Inbox to break down',where:'Inbox',when:'',status:'Open',note:'Claude breaks it down in the background while that workspace is open.',capture:cid,at:{k:'el',id:cid},createdAt:now()});
  ops.forEach(function(op){validateRec(op.set.split('/').slice(-2)[0],op.data)});
  cl.move.concat(cl.drop).forEach(function(x){var p=scrPath(x.k,x.o._home,x.o.id);ops.push({del:p,undo:{set:p,data:bare(x.o)}})});
  cl.fix.forEach(function(x){var p=scrPath(x.k,x.o._home,x.o.id);ops.push({upd:p,data:Object.assign({},x.f,{updatedAt:now(),rev:(x.o.rev||0)+1}),undo:{set:p,data:bare(x.o)}})});
  return runOps(ops,'Break down a note').then(function(log){S.multi=[];S.sel='';toastUndo('Waiting in your Inbox to be broken down into "'+t.name+'".',function(){return undoOps(log)})});
 });
}
function scratchArchive(ids){var s=scratchTopic();if(!s)return Promise.resolve();return scrFile(ids,'a:'+s.archive)}
/* ---------- quick scratch notes: from + Thought, and a capture kept as a scratch note ---------- */
function scrSpot(){var s=scratchTopic(),y=0;(S.els||[]).forEach(function(e){if(s&&e.topic===s.id&&(e.container||'main')==='main'&&typeof e.y==='number')y=Math.max(y,e.y+(e.h||80))});return {x:40,y:y?y+24:40}}
function saveScratchNote(text,extra){
 text=String(text||'').trim();if(!text)return Promise.reject(new Error('Nothing to keep yet.'));
 return ensureScratch().then(function(s){var id=uid(),p=scrSpot(),o=Object.assign({topic:s.id,type:'note',container:'main',uid:S.me||'',text:text,x:p.x,y:p.y,by:'you',createdAt:now(),updatedAt:now(),rev:1},extra||{});
  validateRec('boardels',o);var path=pPath('boardels')+'/'+id;
  return runOps([{set:path,data:o,check:true,undo:{del:path}}],'Keep a note in the Inbox').then(function(log){return {id:id,log:log}})});
}
var captureDialogBeforeScratch=captureDialog;
captureDialog=function(){
 var r=captureDialogBeforeScratch.apply(this,arguments),sv=dlg.querySelector('#capSave');
 if(sv&&!dlg.querySelector('#capScratch')){var b=h('button',{class:'btn',type:'button',id:'capScratch',text:'Keep as a note',title:'Keep it as a note in your Inbox, to file later'});
  b.addEventListener('click',guard(function(){var ta=dlg.querySelector('#capText');return saveScratchNote(ta?ta.value:'').then(function(x){dlg.close();toastUndo('Kept as a note in your Inbox.',function(){return undoOps(x.log)})})}));
  sv.parentNode.insertBefore(b,sv)}
 return r;
};
function scrKeepCapture(c){
 if((c.made||[]).length)return Promise.reject(new Error('Undo its breakdown first.'));
 return ensureScratch().then(function(s){var id=uid(),p=scrSpot(),o={topic:s.id,type:'note',container:'main',uid:S.me||'',text:String(c.text||''),x:p.x,y:p.y,by:'you',fromCapture:c.id,createdAt:now(),updatedAt:now(),rev:1};
  validateRec('boardels',o);var path=pPath('boardels')+'/'+id,ops=[{set:path,data:o,check:true,undo:{del:path}}];
  var cp=scrPath('caps',c._home,c.id);ops.push({del:cp,undo:{set:cp,data:bare(c)}});
  var pl=c.plan&&(S.plans||[]).find(function(x){return x.id===c.plan});if(pl){var pp=scrPath('plans',pl._home,pl.id);ops.push({del:pp,undo:{set:pp,data:bare(pl)}})}
  return runOps(ops,'Keep a thought as a note').then(function(log){S.caps=(S.caps||[]).filter(function(x){return x.id!==c.id});toastUndo('Kept as a note instead of breaking it down.',function(){return undoOps(log)});render()})});
}
var inboxBeforeScratch=VIEWS.inbox;
VIEWS.inbox=function(){
 var root=inboxBeforeScratch.apply(this,arguments);
 if(root&&root.querySelectorAll)[].forEach.call(root.querySelectorAll('section.cap'),function(sec){
  var st=sec.getAttribute('data-state'),c=capById(sec.getAttribute('data-id'));if(!c||['new','failed','undone'].indexOf(st)<0||(c.made||[]).length)return;
  var acts=sec.querySelector('.acts');if(acts)acts.prepend(btn('Keep as a note',guard(function(){return scrKeepCapture(c)})))});
 return root;
};
/* ---------- the note dialog and the context menu offer File into… on a scratch board ---------- */
function scrIds(id){return S.multi.length>1&&S.multi.indexOf(id)>=0?S.multi.slice():[id]}
var noteFormBeforeScratch=noteForm;
noteForm=function(n){
 var r=noteFormBeforeScratch.apply(this,arguments);
 /* in the dialog's title bar, so it does not hang on any row of the form */
 var hd=n&&T&&isScratch(T.id)&&dlg.querySelector('.dhead');
 if(hd&&!hd.querySelector('#scrFileBtn'))hd.insertBefore(h('button',{class:'btn small primary',type:'button',id:'scrFileBtn',text:'File into\u2026',onclick:function(){scratchFileInto([n.id])}}),hd.lastElementChild);
 return r;
};
function scrCtxOn(t){return T&&isScratch(T.id)&&(t.kind==='note'||t.kind==='item'||t.kind==='group')&&!!t.id}
ctxAction({id:'scratch.file',group:'a',label:function(t){var n=scrIds(t.id).length;return n>1?'File '+n+' into\u2026':'File into\u2026'},when:scrCtxOn,run:function(t){scratchFileInto(scrIds(t.id))}});
ctxAction({id:'scratch.break',group:'a',label:'Break down\u2026',when:function(t){var e=scrEl(t.id);return scrCtxOn(t)&&e&&(e.type==='note'||e.type==='group')},run:function(t){scratchBreakDown(scrIds(t.id))}});
ctxAction({id:'scratch.archive',group:'b',label:function(t){var e=scrEl(t.id),s=scratchTopic();return e&&s&&e.container===s.archive?'Back to the Inbox':'Archive'},when:scrCtxOn,run:function(t){var e=scrEl(t.id),s=scratchTopic();return e&&s&&e.container===s.archive?scrFile(scrIds(t.id),'a:main'):scratchArchive(scrIds(t.id))}});
/* ---------- the side bar: Scratch at the top, with the count of unfiled notes ---------- */
var drawSideBeforeScratch=drawSide;
drawSide=function(){
 var r=drawSideBeforeScratch.apply(this,arguments),body=$('#sidebody');
 if(!body||!sideOpen()||body.querySelector('#scrSide'))return r;
 var nq=(S.navq||'').trim().toLowerCase();if(nq&&!navMatch(nq,'Inbox')&&!navMatch(nq,'Notes'))return r;
 var s=scratchTopic(),here=T&&s&&T.id===s.id,n=s?scratchCount():0;
 var a=h('a',{href:'#',class:here&&S.page===s.page?'here':null,onclick:function(e){e.preventDefault();openScratch();if(S.sideMode!=='wide'&&typeof toggleSide==='function')toggleSide(false)},text:'Notes'});
 var kids=here?h('ul',null,h('li',null,h('div',{class:'trow','data-key':'scr:archive'},h('span',{class:'caret nc'}),h('a',{href:'#',class:S.page===s.archivePage?'here':null,onclick:function(e){e.preventDefault();openScratch(true)},text:'Archive'}),h('span',{class:'small mute',text:' '+scrUnits(s.archive).length})))):null;
 body.prepend(h('div',{id:'scrSide'},h('h4',{text:'Inbox'}),h('ul',{class:'navl tree stree'},h('li',null,h('div',{class:'trow','data-key':'scr:'},h('span',{class:'caret nc'}),a,h('span',{class:'small mute',id:'scrCount',text:n?' '+n+' not filed':' empty'})),kids))));
 return r;
};
/* ---------- the 7-day nudge: file, break down or archive (the Ephemeral note lifecycle) ---------- */
var drawBeforeScratch=draw;
draw=function(){
 drawBeforeScratch.apply(this,arguments);
 var s=scratchTopic(),ban=$('#banner');if(!s||!ban||ban.querySelector('#scrNudge'))return;
 if(s.nudgeAt&&now()-s.nudgeAt<SCR_WEEK)return;
 var old=scrStale();if(!old.length)return;
 var ids=old.map(function(e){return e.id});
 ban.append(h('div',{class:'banner',id:'scrNudge',role:'status',style:'margin-bottom:12px'},
  h('span',{text:scrPlural(old.length,'note')+' in your Inbox over a week old. File, break down or archive '+(old.length===1?'it':'them')+'. '}),
  btn('Show',function(){openScratch().then(function(){S.multi=ids.slice();render()})}),
  btn('File into\u2026',function(){scratchFileInto(ids)}),
  btn('Break down\u2026',function(){scratchBreakDown(ids)}),
  btn('Archive',guard(function(){return scratchArchive(ids)})),
  btn('Next week',guard(function(){return patch('topics',s.id,{nudgeAt:now()}).then(function(){s.nudgeAt=now();render()})}))));
};
