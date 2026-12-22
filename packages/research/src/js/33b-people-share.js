/* ---------- named sharing: people, clients and roles (spec/37) ----------
 The store walls people off only by each person's own slot ({self}). So the owner's app keeps the grants privately,
 builds each person's copy at shares/<person>/..., and reads the changes they send to inbox/<person>/ops.
 Every change is checked (33a) and saved by the owner's app through put/patch. So the integrity rules, the version
 check and provenance (by = that person) all apply. Nothing a person sends is ever official. */
var NSH={grants:[],man:{},q:Promise.resolve(),subs:{},pub:{},g:{},roles:{},done:[]};
var NS_LIVE=6;
function nsShare(p,c){return 'shares/'+p+'/'+c}
function nsBox(p,c){return 'inbox/'+p+'/'+c}
function nsGPath(){return pPath('grants')}
function nsGrantsFor(ws){return NSH.grants.filter(function(g){return g.ws===ws})}
function nsTopic(id){return topicAny(id)}
/* The vocabulary shelves a person may see: Global, their own client's, and the local shelf of a workspace they
 receive whose client is theirs too. The vocabulary Library owns the shelf fields (shelfOf). */
function nsShelfOk(g,vt,ws){var sh=shelfOf(vt);
 if(sh==='global')return true;if(sh==='client:'+(g.client||''))return !!g.client;
 return sh==='local:'+g.ws&&wsClient(ws)===(g.client||'');
}
/* what the grant covers: the whole workspace or the chosen parts, plus the vocabularies its shelves allow */
function nsCands(g){
 var ws=nsTopic(g.ws);if(!ws)return [];
 var out=[],vok={};
 if(!g.parts||!g.parts.length)out=[{c:'topics',o:ws}].concat(topicDocs(g.ws));
 else{var was=T;T=ws;try{g.parts.forEach(function(p){out=out.concat(partDocs(p.kind,p.id))})}finally{T=was}
  out.unshift({c:'topics',o:{id:ws.id,name:ws.name,stub:true,createdAt:ws.createdAt||0}})}
 /* only the vocabularies this workspace reads, and only from shelves the person may see */
 var reads={};vocabIdsOf(ws).forEach(function(id){reads[id]=1});
 vocabList().forEach(function(vt){if(!reads[vt.id]||vt.id===g.ws||!nsShelfOk(g,vt,ws)||!vocabAllowed(vt,ws))return;
  vok[vt.id]=1;out.push({c:'topics',o:vt});topicDocs(vt.id).forEach(function(x){if(x.c==='items'||x.c==='relations')out.push(x)})});
 /* the workspace's copy names only the vocabularies that went, so no other shelf's id leaks */
 out.forEach(function(x,i){if(x.c!=='topics'||x.o.id!==g.ws||!x.o.vocabs)return;var v=vocabsOf(x.o);
  out[i]={c:'topics',o:Object.assign({},x.o,{vocabs:{home:vok[v.home]?v.home:'',refs:v.refs.filter(function(r){return vok[r.id]})}})}});
 out.vok=vok;return out;
}
function nsProjection(g){var cands=nsCands(g),ids=typeof vpHeldIds==='function'?vpHeldIds():{};
 return nsProject(g,cands,{held:function(c,o){return typeof vpHeldRec==='function'&&vpHeldRec(c,o,ids)},topicOk:function(t){return !!cands.vok[t]}})}
function nsKey(d){return d.c+'/'+d.id}
function nsHash(v){return vtHash(v).slice(0,8)}
/* Publishes one person's copy as one journaled change. Changed records are written. Records no grant of theirs
 still covers are removed. Then the manifest the person's app reads is written. Undo of a copy is to remove it: it is rebuilt
 from the owner's records on the next publish. */
function nsPublish(g){
 var run=NSH.q.then(function(){
  var pr=nsProjection(g),man=NSH.man[g.id]||{},old=man.h||{},h={},ops=[],keepOther={};
  NSH.grants.forEach(function(o){if(o.person===g.person&&o.id!==g.id)Object.keys((NSH.man[o.id]||{}).h||{}).forEach(function(k){keepOther[k]=1})});
  pr.docs.forEach(function(d){var k=nsKey(d),hv=nsHash(d.data);h[k]=hv;if(old[k]===hv)return;
   var path=nsShare(g.person,d.c)+'/'+d.id;ops.push({set:path,data:Object.assign({},d.data,{grant:g.id}),undo:{del:path}})});
  Object.keys(old).forEach(function(k){if(h[k]||keepOther[k])return;var i=k.indexOf('/');ops.push({del:nsShare(g.person,k.slice(0,i))+'/'+k.slice(i+1)})});
  var lk=pr.docs.filter(function(d){return d.data.locked}).map(nsKey);
  var mdoc={grant:g.id,ws:g.ws,name:(nsTopic(g.ws)||{}).name||'',role:g.role,client:g.client||'',parts:(g.parts||[]).length,at:now(),h:h,lk:lk,
   left:{held:pr.held,internal:pr.internal,walled:pr.walled,locked:pr.locked}};
  var mpath=nsShare(g.person,'meta')+'/'+g.id;ops.push({set:mpath,data:mdoc,undo:{del:mpath}});
  return nsOwnRun(ops,'Share with '+(S.names[g.person]||'a person')).then(function(){NSH.man[g.id]=mdoc;return pr});
 });
 NSH.q=run.catch(function(){});return run;
}
/* removes a person's access to one workspace: their copy of it, its manifest, then the grant */
function nsRevoke(g){
 var run=NSH.q.then(function(){var man=NSH.man[g.id]||{},keepOther={},ops=[];
  NSH.grants.forEach(function(o){if(o.person===g.person&&o.id!==g.id)Object.keys((NSH.man[o.id]||{}).h||{}).forEach(function(k){keepOther[k]=1})});
  Object.keys(man.h||{}).forEach(function(k){if(keepOther[k])return;var i=k.indexOf('/');ops.push({del:nsShare(g.person,k.slice(0,i))+'/'+k.slice(i+1)})});
  ops.push({del:nsShare(g.person,'meta')+'/'+g.id},{del:nsGPath()+'/'+g.id,undo:{set:nsGPath()+'/'+g.id,data:bare(g)}});
  return nsOwnRun(ops,'Stop sharing with '+(S.names[g.person]||'a person')).then(function(){delete NSH.man[g.id]});
 });
 NSH.q=run.catch(function(){});return run;
}
/* only the app owner's own click names a person: a tool, a sync or a change from a share is refused */
function nsSaveGrant(g){
 if(!SH.owner||writeSrc()!=='you')return Promise.reject(IntegrityError('Only the app owner can share with a person.','trust'));
 var why=nsGrantOk(g);if(why)return Promise.reject(IntegrityError(why));
 g=Object.assign({},g,{by:S.me,at:now()});if(!g.id)g.id=uid();
 var path=nsGPath()+'/'+g.id,ex=NSH.grants.find(function(x){return x.id===g.id});
 return runOps([{set:path,data:bare(g),check:true,undo:ex?{set:path,data:bare(ex)}:{del:path}}],'Share settings').then(function(){
  NSH.grants=NSH.grants.filter(function(x){return x.id!==g.id}).concat([g]);return nsPublish(g)});
}
/* ---------- the owner's side: grants, manifests and changes sent back ---------- */
function nsOwnerStart(){
 watch(SH.raw.collection(nsGPath()),'sharing',function(snap){
  NSH.grants=snap.docs.map(function(d){return Object.assign({},d.data()||{},{id:d.id})}).filter(function(g){return !nsGrantOk(g)});
  NSH.grants.forEach(function(g){if(NSH.man[g.id])return;SH.raw.doc(nsShare(g.person,'meta')+'/'+g.id).get().then(function(sn){if(sn&&sn.exists)NSH.man[g.id]=sn.data()||{}}).catch(function(){})});
  nsListen();render();
 },function(){});
}
/* one live listener per person, up to NS_LIVE; the rest are read when the owner presses Check for changes.
 A listener the store refused was read once instead: it is cleared, so the next grant change or check tries again. */
function nsPeople(){var seen={};return NSH.grants.map(function(g){return g.person}).filter(function(p){if(seen[p])return false;seen[p]=1;return true})}
function nsListen(){nsPeople().slice(0,NS_LIVE).forEach(function(p){if(NSH.subs[p])return;var fell=false,drop=function(){fell=true;delete NSH.subs[p]};
 NSH.subs[p]=watch(SH.raw.collection(nsBox(p,'ops')),'changes from people',function(snap){snap.docs.forEach(function(d){nsTake(p,d.id,d.data()||{})})},drop,drop);if(fell)delete NSH.subs[p]})}
function nsCheckAll(){nsListen();return Promise.all(nsPeople().map(function(p){return SH.raw.collection(nsBox(p,'ops')).get().then(function(snap){snap.docs.forEach(function(d){nsTake(p,d.id,d.data()||{})})})})).then(function(){return NSH.q})}
var NS_SEEN={};
function nsTake(p,opId,op){if(NS_SEEN[p+'/'+opId])return;NS_SEEN[p+'/'+opId]=1;NSH.q=NSH.q.then(function(){return new Promise(whenReady)}).then(function(){return nsApply(p,opId,op)}).catch(function(){})}
function nsHave(g){var man=NSH.man[g.id]||{},have={},lk={};(man.lk||[]).forEach(function(k){lk[k]=1});
 Object.keys(man.h||{}).forEach(function(k){var i=k.indexOf('/'),c=k.slice(0,i),id=k.slice(i+1);have[k]=lk[k]?{locked:true}:(recNow(c,id)||{id:id})});return have}
/* a field changed since the person last saw it, and they changed it too: refused, named, never overwritten */
function nsClash(ex,op){var was=op.was||{};return Object.keys(op.fields||{}).filter(function(k){return ex&&k in was&&!same(ex[k],was[k])})}
function nsApply(p,opId,op){
 var g=NSH.grants.find(function(x){return x.id===op.grant&&x.person===p});
 var res=g?nsCheckOp(op,g,nsHave(g)):{ok:false,why:'You no longer have access to that workspace.'};
 var name=S.names[p]||'A person',act='Shared change by '+name+(g?' ('+g.role+')':'');
 var go=!res.ok?Promise.resolve():(function(){var ex=recNow(res.c,res.id),clash=res.kind==='edit'?nsClash(ex,op):[];
  if(clash.length){res={ok:false,why:'The owner changed '+clash.join(', ')+' since you saw it. Look again and redo your change.'};return Promise.resolve()}
  return asSrc('guest:'+p,function(){return withAct(act,null,function(){
   return nsSaveChecked(p,res,act)})})})();
 return go.catch(function(e){res={ok:false,why:(e&&e.message)||'It could not be saved.'}})
  .then(function(){return SH.raw.doc(nsBox(p,'done')+'/'+opId).set({ok:!!res.ok,why:res.ok?'':String(res.why||''),c:op.c||'',id:op.id||'',at:now()})})
  .then(function(){return SH.raw.doc(nsBox(p,'ops')+'/'+opId).delete()})
  .then(function(){if(res.ok&&g)nsSoon(g.ws)});
}
/* changes to a shared workspace reach its people shortly after, in one publish */
function nsSoon(ws){if(!SH.owner||!nsGrantsFor(ws).length)return;clearTimeout(NSH.pub[ws]);
 NSH.pub[ws]=setTimeout(function(){delete NSH.pub[ws];nsGrantsFor(ws).forEach(function(g){nsPublish(g).catch(function(e){toast('Could not update a share: '+((e&&e.message)||e))})})},4000)}
/* ---------- the person's side: their copy, read-only below their role, and changes sent to the owner ---------- */
var NS_READ=Object.keys(COLL).filter(function(k){return !NS_SKIP[COLL[k]]});
function nsGuestStart(){
 var me=S.me;
 watch(SH.raw.collection(nsShare(me,'meta')),'what is shared with you',function(snap){NSH.roles={};snap.docs.forEach(function(d){var m=d.data()||{};if(m.ws)NSH.roles[m.ws]={role:m.role,grant:d.id,name:m.name}});render()},function(){});
 NS_READ.forEach(function(k){watch(SH.raw.collection(nsShare(me,COLL[k])),'shared '+COLL[k],function(snap){
  SH.g[k]=snap.docs.map(function(d){return Object.assign({},d.data()||{},{id:d.id,_home:'g'})});mergeStores(k);render()},function(){})});
 watch(SH.raw.collection(nsBox(me,'done')),'answers to your changes',function(snap){snap.docs.forEach(function(d){var r=d.data()||{};
  if(NSH.done.indexOf(d.id)>=0)return;NSH.done.push(d.id);if(!r.ok)toast('The owner\'s app did not save your change: '+(r.why||'no reason given'));
  SH.raw.doc(nsBox(me,'done')+'/'+d.id).delete().catch(function(e){writeFailed('Clearing a done share note',e,true)})})},function(){});
}
function nsRoleOf(ws){var r=NSH.roles[ws];return r?r.role:''}
var NS_META={updatedAt:1,rev:1,_home:1,id:1,grant:1};
function nsSend(kind,c,id,fields){
 var ex=(S[KEYOF[c]]||[]).find(function(x){return x.id===id}),ws=c==='topics'?id:((ex&&ex.topic)||(fields&&fields.topic)),r=NSH.roles[ws];
 if(!r)return Promise.reject(IntegrityError('You no longer have access to that workspace.'));
 var act=kind==='remove'?(c==='comments'?'comment':'remove'):c==='comments'?'comment':kind;
 if(!nsCan(r.role,act)&&!(kind==='remove'&&c==='comments'&&ex&&ex.uid===S.me))
  return Promise.reject(IntegrityError(r.role==='viewer'?'You can view this workspace, not change it.':r.role==='commenter'?'You can comment on this workspace, not change it.':'Your role cannot do that here.','role'));
 var f={},was={};Object.keys(fields||{}).forEach(function(k){if(NS_META[k])return;if(ex&&same(ex[k],fields[k]))return;f[k]=fields[k];if(ex)was[k]=ex[k]===undefined?null:ex[k]});
 if(kind==='edit'&&!Object.keys(f).length)return Promise.resolve();
 var op={grant:r.grant,kind:kind,c:c,id:id,fields:f,was:was,baseRev:(ex&&ex.rev)||0,at:now()};
 return SH.raw.doc(nsBox(S.me,'ops')+'/'+uid()).set(op).then(function(){toast('Sent to the owner. It shows here once their app saves it.')});
}
/* a record in a share is written as a change for the owner, never straight into the copy */
function nsGuestDoc(c,id){var path=nsShare(S.me,c)+'/'+id;
 function exists(){return (S[KEYOF[c]]||[]).some(function(x){return x.id===id&&x._home==='g'})}
 return {get:function(){return SH.raw.doc(path).get()},
  set:function(o){return nsSend(exists()?'edit':'add',c,id,o)},
  update:function(f){return nsSend('edit',c,id,f)},
  delete:function(){return nsSend('remove',c,id,null)}};
}
/* the share's copy keeps no log of its own: the owner's app logs each change it saves (spec/15) */
var nsProvWrite=provWrite;provWrite=function(c,id,home){if(home==='g')return Promise.resolve();return nsProvWrite.apply(this,arguments)};
var nsProvOp=provOp;provOp=function(op){var p=String(op.set||op.upd||op.del||'');if(/^(shares|inbox)\//.test(p))return Promise.resolve();return nsProvOp.apply(this,arguments)};
var nsProvAgent=provAgent;provAgent=function(src){var s=src||writeSrc();return /^guest:/.test(s)?s.slice(6):nsProvAgent.apply(this,arguments)};
/* a saved change in a shared workspace reaches its people */
var nsPut=put,nsPatch=patch,nsDel=del;
function nsAfter(c,id,o){if(!SH.owner||!NSH.grants.length)return;var ex=recNow(c,id),ws=c==='topics'?id:((o&&o.topic)||(ex&&ex.topic));if(ws)nsSoon(ws)}
put=function(c,id,o){return nsPut.apply(this,arguments).then(function(r){nsAfter(c,id,o);return r})};
patch=function(c,id,f){return nsPatch.apply(this,arguments).then(function(r){nsAfter(c,id,f);return r})};
del=function(c,id){var ex=recNow(c,id);return nsDel.apply(this,arguments).then(function(r){nsAfter(c,id,ex);return r})};
function nsStart(){if(!S.me||!SH.raw)return;if(SH.owner)nsOwnerStart();else nsGuestStart()}
/* ---------- the Share dialog: people and clients ---------- */
function nsGuestNote(){var r=NSH.roles[T.id];return h('div',null,h('h3',{text:'Shared with you'}),
 h('p',{text:'The owner shared "'+T.name+'" with you as '+r.role+'. '+({viewer:'You can look, not change.',commenter:'You can read and comment.',editor:'You can add and change things. The owner\'s app saves each change, and only the owner can mark anything official.',owner:'You can change things and approve terms. Only the owner can mark anything official.'}[r.role]||'')}))}
function nsRow(g){
 var role=h('select',{'aria-label':'Role'},NS_ROLES.map(function(x){return h('option',{value:x,text:x})}));role.value=g.role;
 role.onchange=guard(function(){return nsSaveGrant(Object.assign({},g,{role:role.value})).then(function(){toast('Role changed.')})});
 var m=NSH.man[g.id]||{},left=m.left||{};
 return h('tr',null,td(h('b',{text:S.names[g.person]||'Someone'})),td(g.client?clientName(g.client):'\u2013'),td(role),
  td((g.parts&&g.parts.length?g.parts.length+' parts':'Whole workspace')+(left.held?', '+left.held+' from Obsidian kept back':'')+(left.locked?', '+left.locked+' shown locked':'')),
  td(btn('Update now',guard(function(){return nsPublish(g).then(function(){toast('Their copy is up to date.')})})),' ',
   btn('Remove',function(){askConfirm('Stop sharing','They lose their copy of "'+T.name+'" now. Anything they already saw on their device may stay in its cache.','Stop sharing',function(){return nsRevoke(g)})})));
}
function nsAddForm(){
 var pick={id:''},q=h('input',{type:'search',id:'ns_q',placeholder:'Name or email','aria-label':'Find a person'}),hits=h('div',{class:'stack fulllist',role:'list'});
 function find(){if(!S.user||!S.user.search){hits.replaceChildren(h('p',{class:'small mute',text:'Finding people is not available here.'}));return}
  Promise.resolve(S.user.search(q.value.trim())).then(function(list){hits.replaceChildren.apply(hits,growList('people:'+q.value,list||[],function(p){
   return h('button',{class:'btn small',type:'button',role:'listitem','aria-pressed':String(pick.id===p.id),onclick:function(){pick.id=p.id;S.names[p.id]=p.name||'';find()},text:(p.name||'Someone')+(p.guest?' (guest)':'')})},{end:h('span')}))}).catch(function(){})}
 q.addEventListener('input',find);q.addEventListener('focus',find);
 var role=h('select',{id:'ns_role'},NS_ROLES.map(function(x){return h('option',{value:x,text:x})}));role.value='viewer';
 var cl=h('select',{id:'ns_client'},[h('option',{value:'',text:'No client'})].concat(clientList().map(function(c){return h('option',{value:c.id,text:c.name})})));cl.value=wsClient(T);
 var newCl=h('input',{id:'ns_newclient',placeholder:'Or a new client name'});
 var whole=h('input',{type:'checkbox',id:'ns_whole'});whole.checked=true;
 var pages=PG.filter(function(p){return !/^\./.test(p.name||'')}).map(function(p){var cb=h('input',{type:'checkbox',id:'ns_pg_'+p.id});return {p:p,cb:cb}});
 return h('div',{class:'stack'},h('div',{class:'fld'},h('label',{for:'ns_q',text:'Person'}),q),hits,
  h('div',{class:'fld'},h('label',{for:'ns_role',text:'Role'}),role),
  h('div',{class:'fld'},h('label',{for:'ns_client',text:'Client'}),cl,newCl),
  h('label',{class:'chk',for:'ns_whole'},whole,'The whole workspace'),
  pages.length?h('div',null,h('p',{class:'small',text:'Or only these pages:'}),pages.map(function(x){return h('label',{class:'chk',for:x.cb.id},x.cb,x.p.name||'(untitled)')})):null,
  h('div',{class:'frow'},h('button',{class:'btn primary',type:'button',onclick:guard(function(){
   if(!pick.id)throw new Error('Pick a person first.');
   var parts=whole.checked?null:pages.filter(function(x){return x.cb.checked}).map(function(x){return {kind:'page',id:x.p.id}});
   if(parts&&!parts.length)throw new Error('Tick the whole workspace or at least one page.');
   var client=cl.value,nm=newCl.value.trim(),first=Promise.resolve();
   if(nm)first=addClient(nm).then(function(id){client=id});
   return first.then(function(){return nsSaveGrant({person:pick.id,ws:T.id,role:role.value,client:client,parts:parts})}).then(function(){toast('Shared. Their copy is ready.');shareDialog()})}),text:'Share with this person'})));
}
function nsSection(){
 if(T._home==='g'&&NSH.roles[T.id])return nsGuestNote();
 if(!SH.owner)return null;
 var gs=nsGrantsFor(T.id);
 return h('div',null,h('h3',{text:'People and clients'}),
  h('p',{class:'small',text:'Each person sees only what you share with them here. Clients never see each other\'s work. Links to anything not shared show as a locked item.'}),
  h('p',{class:'small mute',text:'They also need this app shared with them in Claude: Contributor for editors and commenters, Viewer for viewers. Never make a client an Editor there: Editors can change the app itself.'}),
  gs.length?tbl(['Person','Client','Role','What','' ],gs.map(nsRow)):h('p',{class:'empty',text:'Not shared with anyone by name yet.'}),
  gs.length?h('div',{class:'row'},btn('Check for changes',guard(function(){return nsCheckAll().then(function(){toast('Checked for changes.')})}))):null,
  h('h4',{text:'Share with a person'}),nsAddForm());
}
/* ---------- one gate for every write named sharing makes (spec/37, spec/12 rule 7) ----------
 Only the owner's own publish writes a person's copy. A change routed from a share is saved only after its check
 passed, and only for the record that check named. The gateway runs this guard on every save, delete and step. */
NSH.pass=null;NSH.own=false;
function nsOwnRun(ops,label){NSH.own=true;try{return runOps(ops,label)}finally{NSH.own=false}}
/* The single place a checked change from a share is saved. Changes run one at a time (the queue).
 So the pass stays until the save settles, as a wrapper such as the recycle bin may reach the store later. */
function nsSaveChecked(p,res,act){var o={by:p,route:'guest',why:act},ps={c:res.c,id:res.id,kind:res.kind};NSH.pass=ps;
 var done=function(){if(NSH.pass===ps)NSH.pass=null};
 var r;try{r=res.kind==='remove'?gw.del(res.c,res.id,o):res.kind==='add'?gw.put(res.c,res.id,res.data,o):gw.patch(res.c,res.id,res.data,o)}catch(e){r=Promise.reject(e)}
 return Promise.resolve(r).then(function(x){done();return x},function(e){done();throw e})}
function nsGuard(w){
 var path=String(w.path||'');
 if(/^(shares|inbox)\//.test(path)&&!(SH.owner&&NSH.own))throw IntegrityError('Only the owner\'s app writes a person\'s share.','role');
 if(w.opts&&w.opts.route==='guest'){var ps=NSH.pass;
  if(!ps)throw IntegrityError('A change from a share must pass its check first.','role');
  if(!(ps.c===w.c&&ps.id===w.id)&&!(ps.kind==='remove'&&w.kind==='del'))throw IntegrityError('A change from a share may touch only the record it was checked for.','role')}
}
gw.guard(nsGuard);
