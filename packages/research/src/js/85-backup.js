/* ---------- backup and restore (spec/18). ----------
 A backup is one JSON file with every record the person can read: their private store and the shared store.
 The app also keeps a daily snapshot of the private store in data/users/<id>/rb/backup (bkKeep, 85d).
 Restore compares the backup with what is stored now and shows the plan first. It runs as one change through the
 write gateway, so it completes or is rolled back, and it can be undone. Every record is checked before it is written.
 Nothing is backed up or restored until every collection has loaded: a record not seen yet would look deleted. */
var BK={format:'thoughtknot-backup',version:1,keep:7,part:200000,max:60*1024*1024,busy:false};
function bkPath(id){return 'data/users/'+S.me+'/rb/backup/'+id}
function bkId(id){return typeof id==='string'&&/^[\w~.-]{1,160}$/.test(id)}
/* what still has to load: the person's own records, and the shared ones when the backup b holds any */
function bkNotReady(b){if(!SH.ready)return true;if(!b||!bkSeesShared()||!Object.keys(b.collections).some(function(c){return b.collections[c].some(function(r){return r.home==='s'})}))return false;
 return !SH.s.topics||(SH.s.topics.length>0&&Object.keys(COLL).some(function(k){return !SH.s[k]}))}
function bkSeesShared(){return SH.owner||SH.editor}
function bkWaitErr(what){return IntegrityError('Your data has not finished loading, so nothing was '+what+'. Try again in a moment.','stale')}
/* every record this page holds, by collection, with the store it lives in */
function bkCollect(privateOnly){
 var cols={},n=0;
 Object.keys(COLL).forEach(function(k){var c=COLL[k],rows=[];
  (SH.p[k]||[]).forEach(function(o){rows.push({id:o.id,home:'p',data:copyKeepRev(o)})});
  if(!privateOnly)(SH.s[k]||[]).forEach(function(o){rows.push({id:o.id,home:'s',data:copyKeepRev(o)})});
  if(rows.length){cols[c]=rows;n+=rows.length}});
 return {format:BK.format,version:BK.version,standard:STD_VERSION,user:S.me,createdAt:new Date().toISOString(),count:n,collections:cols};
}
function copyKeepRev(o){var c=Object.assign({},o);delete c.id;delete c._home;return c}
function bkFileName(){return 'thoughtknot-backup-'+today()+'.json'}
function bkDownload(){
 if(!SH.ready)return Promise.reject(bkWaitErr('backed up'));
 return bkhCollect().then(function(x){var t=bkhText(bkCollect(false),x);return bkSaveFile(t.text,t.note)});
}
function bkSaveFile(data,note){
 var C=window.claude;return (C&&C.use?C.use('downloads'):Promise.resolve(null)).then(function(D){
  if(!D||!D.save){xCopyBox(data,'Saving files is not available here. Copy this text into a file named '+bkFileName()+'.');return}
  return D.save({filename:bkFileName(),data:data}).then(function(){toast('Backup saved.'+note)},function(e){if(e&&e.code==='declined')return;throw e});
 });
}
/* a backup from outside is data: check its shape before anything else reads it */
function bkParse(text){
 if(typeof text!=='string'||text.length>BK.max)throw IntegrityError('That file is too big to be a backup.');
 var b;try{b=JSON.parse(text)}catch(e){throw IntegrityError('That file is not a ThoughtKnot backup (it is not JSON).')}
 if(!b||b.format!==BK.format||typeof b.collections!=='object'||!b.collections)throw IntegrityError('That file is not a ThoughtKnot backup.');
 if(b.version>BK.version)throw IntegrityError('That backup is from a newer version of the app. Update the app first.');
 var out={createdAt:String(b.createdAt||''),user:String(b.user||''),collections:{}},bad=0;
 Object.keys(b.collections).forEach(function(c){
  if(!KEYOF[c]||!Array.isArray(b.collections[c])){bad+=Array.isArray(b.collections[c])?b.collections[c].length:1;return}
  out.collections[c]=b.collections[c].filter(function(r){var ok=r&&bkId(r.id)&&(r.home==='p'||r.home==='s')&&r.data&&typeof r.data==='object'&&!Array.isArray(r.data);if(!ok)bad++;return ok});
 });
 out.bad=bad;return bkhParse(b,out);
}
/* trust labels: a restored record is official only if the person's Confirm stamp came with it */
function bkTrust(d){if(d.status==='official'&&!d.verifiedAt)d.status='not checked';if(d.fstatus==='official'&&!d.verifiedAt)d.fstatus='not checked';return d}
function bkSame(a,b){var x=Object.assign({},a),y=Object.assign({},b);['rev','updatedAt','_home','id'].forEach(function(k){delete x[k];delete y[k]});return JSON.stringify(bkSort(x))===JSON.stringify(bkSort(y))}
function bkSort(o){if(Array.isArray(o))return o.map(bkSort);if(!o||typeof o!=='object')return o;var r={};Object.keys(o).sort().forEach(function(k){r[k]=bkSort(o[k])});return r}
/* the plan: add what is missing, put back what changed, leave the rest. removeNew also deletes records made since */
function bkPlan(b,removeNew){
 var ops=[],add=0,chg=0,same=0,rem=0,bad=b.bad||0,seen={};
 if(bkNotReady(b))throw bkWaitErr('restored');
 if(b.user&&S.me&&b.user!==S.me)throw IntegrityError('That backup belongs to someone else, so it cannot be restored here.');
 Object.keys(b.collections).forEach(function(c){var k=KEYOF[c];
  b.collections[c].forEach(function(r){
   var path=storePath(c,r.home)+'/'+r.id;seen[path]=1;
   if(r.home==='s'&&!bkSeesShared()){bad++;return}
   var cur=(r.home==='s'?SH.s[k]:SH.p[k]||[]);cur=(cur||[]).find(function(o){return o.id===r.id});
   if(cur&&bkSame(cur,r.data)){same++;return}
   var data=bkTrust(Object.assign({},r.data));
   try{bkAs(function(){validateRec(c,Object.assign({id:r.id},data),c==='provenance')})}catch(e){bad++;return}
   data.rev=Math.max(cur&&cur.rev||0,+r.data.rev||0)+1;data.updatedAt=now();data.restoredAt=now();
   ops.push({set:path,data:data,check:true,undo:cur?{set:path,data:copyKeepRev(cur)}:{del:path}});
   if(cur)chg++;else add++;
  });
 });
 if(removeNew)Object.keys(COLL).forEach(function(k){var c=COLL[k];
  [['p',SH.p[k]],['s',SH.s[k]]].forEach(function(h){(h[1]||[]).forEach(function(o){
   if(h[0]==='s'&&o.sharedBy&&o.sharedBy!==S.me)return;
   var path=storePath(c,h[0])+'/'+o.id;if(seen[path])return;
   ops.push({del:path,undo:{set:path,data:copyKeepRev(o)}});rem++;
  })})});
 var hist=bkhPlan(b,ops,b.have);
 return {ops:ops,add:add,chg:chg,same:same,rem:rem,bad:bad+hist.bad,hist:hist};
}
/* the check alone, with the source a restore writes with */
function bkAs(fn){var me={src:'restore'};S.srcRuns.push(me);try{return fn()}finally{S.srcRuns.splice(S.srcRuns.indexOf(me),1)}}
/* Every step passes the gateway's checks before any is written. A step a feature refuses is left out, and the rest is
 checked again, because a record may need the one that was left out. */
function bkWrite(ops,label,left){
 return gw.run(ops,label,{route:'restore',all:true}).then(function(log){return {log:log,left:left}},function(e){
  var keep=e&&e.bad?ops.filter(function(op){return e.bad.indexOf(op)<0}):ops;
  if(!keep.length||keep.length===ops.length)throw e;return bkWrite(keep,label,left+ops.length-keep.length)})}
function bkRun(plan,label){
 if(writeSrc()!=='you')return Promise.reject(IntegrityError('Only a person can restore a backup.','trust'));
 if(!SH.ready)return Promise.reject(bkWaitErr('restored'));
 if(BK.busy)return Promise.reject(IntegrityError('A restore is already running.'));
 var rows=plan.hist?plan.hist.rows:[],added=[];
 if(!plan.ops.length&&!rows.length){toast('Nothing to restore: everything already matches.');return Promise.resolve()}
 BK.busy=true;
 return asSrc('restore',function(){return (plan.ops.length?bkhAsStored(plan.ops,function(){return bkWrite(plan.ops,label,0)}):Promise.resolve({log:[],left:0})).then(function(r){return bkhWrite(rows).then(function(h){added=h.done;r.late=h.bad;return r})})}).then(function(r){var log=r.log;
  BK.busy=false;toastUndo(r.left?'Restored, but '+r.left+' record'+(r.left===1?'':'s')+' broke a rule of the app and stayed as '+(r.left===1?'it was.':'they were.'):'Restored '+(plan.add+plan.chg)+' records'+(plan.rem?', removed '+plan.rem:'')+'.'+(added.length?' Added '+added.length+(added.length===1?' copy':' copies')+' to the recycle bin and version history.':'')+(r.late?' '+r.late+' could not be saved: restore again to add them.':''),function(){return asSrc('restore',function(){return (log.length?bkhAsStored(log,function(){return undoOps(log)}):Promise.resolve()).then(function(){return bkhBack(added)})})});
 },function(e){BK.busy=false;throw e});
}
function bkSummary(p){return [p.add+' to add',p.chg+' to put back as they were',p.same+' already the same',p.rem?p.rem+' made since the backup to remove':'',p.bad?p.bad+' that fail the checks (skipped)':'',p.hist&&p.hist.bin?p.hist.bin+' to add to the recycle bin':'',p.hist&&p.hist.versions?p.hist.versions+' earlier versions to add':'',p.hist&&p.hist.left.length?bkhNames(p.hist.left)+' could not be read, so nothing is added there':''].filter(Boolean).join(', ')+'.'}
function bkConfirm(b,from){
 var rm=h('input',{type:'checkbox',id:'bkRemove'}),sum=h('p',{role:'status'}),go;
 var plan=function(){return bkPlan(b,rm.checked)};
 var show=function(){if(b.wait){sum.textContent='Reading the recycle bin and earlier versions\u2026';go.disabled=true;return}
  try{sum.textContent=bkSummary(plan());go.disabled=false}catch(e){sum.textContent=e.message;go.disabled=e.integrity!=='stale'}};
 go=h('button',{class:'btn primary',type:'button',text:'Restore',onclick:function(){var p;try{p=plan()}catch(e){return handleErr(e)}
  closeModal();bkRun(p,'restore from '+from).catch(handleErr)}});
 rm.addEventListener('change',show);
 modal('Restore',h('div',null,h('p',{text:'Backup from '+(b.createdAt||'an unknown date').slice(0,16).replace('T',' ')+'.'}),sum,
  h('label',{class:'small'},rm,' Also remove records made since this backup (only yours)'),
  h('p',{class:'small mute',text:'Restore runs as one change: it finishes or nothing changes, and you can undo it. Items keep "official" only if your Confirm came with them.'}),
  h('div',{class:'frow'},go)));
 /* what the bin and the history hold now, so the plan can say what a restore adds to them */
 if(b.bin.length||b.versions.length){b.wait=true;bkhHave().then(function(x){b.have=x;b.wait=false;show()})}
 show();if(!SH.ready)whenReady(show);
}
function closeModal(){if(dlg.open)dlg.close()}
function bkFromFile(file){
 if(!file)return Promise.resolve();
 if(file.size>BK.max)return Promise.reject(IntegrityError('That file is too big to be a backup.'));
 return file.text().then(function(t){bkConfirm(bkParse(t),file.name)});
}
/* ---------- daily snapshots inside the person's own store ---------- */
/* the list of snapshots. It fails when it cannot be read: a new snapshot writes the list again, and would lose the rest */
function bkSnaps(){return SH.raw.doc(bkPath('index')).get().then(function(sn){var x=sn&&sn.exists?sn.data()||{}:{};return Array.isArray(x.snaps)?x.snaps:[]})}
function bkIndex(){return bkSnaps().catch(function(){return []})}
/* a cheap signature of the private store: a snapshot is skipped when nothing changed since the last one */
function bkSig(b){var n=0,t=0;Object.keys(b.collections).forEach(function(c){b.collections[c].forEach(function(r){n++;var u=r.data.updatedAt||0;if(u>t)t=u})});return n+':'+t}
function bkSnapshot(ifChanged){
 if(!SH.raw||!S.me)return Promise.resolve(null);
 if(!SH.ready)return Promise.reject(bkWaitErr('backed up'));
 var b=bkCollect(true),sig=bkSig(b),recs=[],id='s'+today().replace(/-/g,''),parts,z;
 Object.keys(b.collections).forEach(function(c){b.collections[c].forEach(function(r){recs.push({c:c,id:r.id,home:r.home,data:r.data})})});
 return bkSnaps().then(function(snaps){
  var last=snaps[snaps.length-1];if(ifChanged&&last&&last.sig===sig)return snaps;
  return bkPack(recs).then(function(pk){parts=pk.parts;z=pk.z;
   return Promise.all(parts.map(function(p,n){return SH.raw.doc(bkPath(id+'_'+n)).set(z?{snap:id,n:n,z:z,b64:p}:{snap:id,n:n,recs:p})})).then(function(){return pk})}).then(function(pk){
   var keep=bkKeep(snaps.filter(function(s){return s.id!==id}).concat([{id:id,at:b.createdAt,parts:parts.length,count:b.count,sig:sig,z:z||'',bytes:pk.bytes}]));
   var drop=snaps.filter(function(s){return !keep.some(function(k){return k.id===s.id})});
   return SH.raw.doc(bkPath('index')).set({snaps:keep,updatedAt:now()}).then(function(){
    var jobs=[];drop.forEach(function(s){for(var i=0;i<(s.parts||0);i++)jobs.push(SH.raw.doc(bkPath(s.id+'_'+i)).delete().catch(function(e){writeFailed('Removing an old backup',e,true)}))});
    return Promise.all(jobs)}).then(function(){return keep});
  });
 });
}
function bkLoadSnap(s){
 var reads=[];for(var i=0;i<(s.parts||0);i++)reads.push(SH.raw.doc(bkPath(s.id+'_'+i)).get());
 return Promise.all(reads).then(function(rs){var cols={};
  rs.forEach(function(r){if(!r||!r.exists)throw IntegrityError('Part of that snapshot is missing, so it cannot be restored.')});
  return bkUnpack(rs.map(function(r){return r.data()||{}})).then(function(recs){
   recs.forEach(function(x){(cols[x.c]=cols[x.c]||[]).push({id:x.id,home:x.home,data:x.data})});
  return bkParse(JSON.stringify({format:BK.format,version:BK.version,user:S.me,createdAt:s.at,collections:cols}))});
 });
}
/* once a day, after the stores have loaded */
function bkDaily(){
 var tries=0;(function wait(){if(!SH.ready||!S.me){if(tries++<60)setTimeout(wait,2000);return}
  bkIndex().then(function(snaps){var last=snaps[snaps.length-1];if(last&&last.id==='s'+today().replace(/-/g,''))return;return bkSnapshot(true)}).catch(function(){});
 })();
}
function backupDialog(){
 var list=h('ul',{class:'navl'},h('li',{class:'mute',text:'Loading snapshots…'})),file=h('input',{type:'file',accept:'.json,application/json','aria-label':'Backup file to restore'});
 file.addEventListener('change',function(){closeModal();bkFromFile(file.files&&file.files[0]).catch(handleErr)});
 var b=function(label,fn,primary){return h('button',{class:'btn'+(primary?' primary':''),type:'button',text:label,onclick:function(){Promise.resolve().then(fn).catch(handleErr)}})};
 modal('Backup and restore',h('div',null,
  h('p',{text:'A backup holds everything you can read in this app, with the recycle bin and earlier versions, as one JSON file you keep.'}),
  h('div',{class:'row'},b('Download a backup',bkDownload,true),b('Take a snapshot now',function(){return bkSnapshot().then(function(){toast('Snapshot saved.');closeModal()})})),
  h('h3',{text:'Restore from a file'}),file,
  h('h3',{text:'Daily snapshots (your private data: the newest '+BK.keep+' days, then one a week and one a month)'}),list));
 if(!SH.raw){list.replaceChildren(h('li',{class:'mute',text:'Snapshots need the app database.'}));return}
 bkIndex().then(function(snaps){list.replaceChildren();if(!snaps.length)list.append(h('li',{class:'mute',text:'No snapshots yet.'}));
  snaps.slice().reverse().forEach(function(s){list.append(h('li',null,String(s.at||s.id).slice(0,16).replace('T',' ')+' \u00b7 '+(s.count||0)+' records ',
   b('Restore',function(){return bkLoadSnap(s).then(function(x){closeModal();bkConfirm(x,'snapshot '+s.id)})})))});
 });
}
(function(){var b=h('button',{class:'btn',id:'backupBtn',type:'button',onclick:function(){backupDialog()},text:'Backup'});var at=$('#shareBtn')||$('#newTopic');if(at)at.after(document.createTextNode(' '),b);bkDaily()})();
if(window.__calls&&window.__store)window.__bk={collect:bkCollect,parse:bkParse,plan:bkPlan,run:bkRun,snapshot:bkSnapshot,index:bkIndex,load:bkLoadSnap,have:bkhHave,raw:function(){return SH.raw}};
