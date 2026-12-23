/* ---------- data integrity (spec/12): record versions, schema checks, change journal ----------
 Every save goes through guardWrite: it checks the record against the schema and stamps a
 version number (rev). A save made from an old copy (someone else saved a newer rev since this
 page loaded the record) is refused, and the page shows the newer copy.
 Multi-step changes (split, merge, move, sync) run as a journal: the whole plan, with how to
 undo each step, is saved first; on success the journal is removed. A journal whose page
 is gone means the change was cut off, so it is rolled back (every undo is safe to repeat). */
var TRUST=['not checked','my link','official'];
var LONG_FIELDS={text:1,body:1,detail:1,note:1,definition:1,why:1,summary:1,content:1,md:1,result:1};
function IntegrityError(msg,kind){var e=new Error(msg);e.integrity=kind||'schema';return e}
/* The source of the write being made: 'you' (a person's click), 'ai' (a Claude tool) or 'sync'. It is 'restore' when a
 person puts back an earlier copy. What that person decided then comes back only with its stamp. */
/* Runs can overlap, because Claude may call several tools at once.
 So each run adds its own entry and removes only that entry when done. The newest open entry wins.
 Restoring a saved value would leave 'ai' stuck, and a person's later Confirm would be refused. */
S.srcRuns=[];
function writeSrc(){var r=S.srcRuns;return S.writeSrc||(r.length?r[r.length-1].src:'you')}
/* a person is making this write, by a click or by putting back an earlier copy */
function byPerson(){return /^(you|restore)$/.test(writeSrc())}
function asSrc(src,fn){var me={src:src};S.srcRuns.push(me);var done=function(){var i=S.srcRuns.indexOf(me);if(i>=0)S.srcRuns.splice(i,1)};
 try{var r=fn();return Promise.resolve(r).then(function(x){done();return x},function(e){done();throw e})}catch(e){done();return Promise.reject(e)}}
function checkVal(k,v,path){
 if(v===undefined)return;
 if(typeof v==='function'||typeof v==='symbol'||typeof v==='bigint')throw IntegrityError(path+k+' cannot be saved.');
 if(typeof v==='number'&&!isFinite(v))throw IntegrityError(path+k+' must be a number.');
 if(typeof v==='string'){
  if(v.length>(LONG_FIELDS[k]?200000:20000))throw IntegrityError(path+k+' is too long.');
  if(/(^url$|Url$|^href$)/.test(k)&&v&&!/^https:\/\//.test(v)&&!/^#[\w-]*$/.test(v))throw IntegrityError(path+k+' must be an https:// link.');
 }
 if(v&&typeof v==='object'){var keys=Object.keys(v);if(keys.length>2000)throw IntegrityError(path+k+' has too many entries.');keys.forEach(function(kk){checkVal(kk,v[kk],path+k+'.')})}
}
/* partial: a patch (only the fields given are checked) */
function validateRec(c,o,partial){
 if(!o||typeof o!=='object'||Array.isArray(o))throw IntegrityError('A '+c+' record must be an object.');
 var size;try{size=JSON.stringify(o).length}catch(e){throw IntegrityError('A '+c+' record cannot be saved: '+e.message)}
 if(size>900000)throw IntegrityError('That '+c+' record is too big to save.');
 Object.keys(o).forEach(function(k){checkVal(k,o[k],'')});
 if(c!=='topics'&&!partial&&KEYOF[c]&&typeof o.topic!=='string')throw IntegrityError('A '+c+' record must belong to a workspace.');
 if('topic' in o&&o.topic!=null&&typeof o.topic!=='string')throw IntegrityError('Workspace id must be text.');
 if('status' in o&&(c==='items'||c==='relations')&&o.status&&TRUST.indexOf(o.status)<0)throw IntegrityError('Unknown trust label: '+o.status);
 /* only a person's Confirm makes something official (spec/01 principle 2) */
 if(o.status==='official'&&(c==='items'||c==='relations')&&writeSrc()!=='you'&&!(/^(sync|restore)$/.test(writeSrc())&&o.verifiedAt)){
  var ex=recNow(c,o.id||'');if(!ex||ex.status!=='official')throw IntegrityError('Only a person can mark something official.','trust')}
 if('name' in o&&o.name!=null&&typeof o.name!=='string')throw IntegrityError('Name must be text.');
 return o;
}
function recNow(c,id){var k=KEYOF[c];return k?(S[k]||[]).find(function(x){return x.id===id}):null}
/* What this page itself last wrote to a record, and the copy it started from. Two quick edits can both start
 before the first one comes back. The second must not take the first for someone else's. */
var OWNW={};
function ownWrite(c,id,o,from){OWNW[c+'/'+id]={rev:o.rev,at:o.updatedAt,from:from};return o}
function ownCopy(c,id,cur,held){var w=OWNW[c+'/'+id];return !!w&&w.at!==undefined&&w.rev===cur.rev&&w.at===cur.updatedAt&&w.from<=held}
/* The stored copy is not the one held: it has a higher rev, or the same rev from another save in the same moment. */
function copyNewer(cur,base,held){return (cur.rev||0)>held||!!base&&(cur.rev||0)===held&&cur.updatedAt!==undefined&&base.updatedAt!==undefined&&cur.updatedAt!==base.updatedAt}
/* version check: compare the copy this page holds with the stored one */
function guardWrite(c,id,o,partial){
 try{validateRec(c,Object.assign({id:id},o),partial)}catch(e){return Promise.reject(e)}
 delete o.id;
 if(!KEYOF[c])return Promise.resolve(o);
 var ex=recNow(c,id),held=ex?(ex.rev||0):0;
 /* An earlier save of this record from this page ends first (saveTurn, 48a). A record the page does not hold is new,
  so nothing is read. A position is the exception: another window can make one with the same id. */
 var ref=S.db&&S.db.doc(c+'/'+id),wait=TURN.on&&TURN.on.after;
 if(!ref||!ref.get||(!ex&&!wait&&!OWNW[c+'/'+id]&&!(FIXED_ID[c]&&o.by!=='auto'))){o.rev=held+1;return Promise.resolve(ownWrite(c,id,o,held))}
 return Promise.resolve(wait).then(function(){return ref.get()}).then(function(sn){
  var cur=sn&&sn.exists?(sn.data()||{}):null,out=o,from=held;
  if(partial&&!cur)throw IntegrityError('That record was deleted elsewhere.','stale');
  if(cur&&copyNewer(cur,ex,held)){var own=ownCopy(c,id,cur,held);out=mergeStale(c,ex||(own?cur:{}),cur,o,partial,own);if(own)from=OWNW[c+'/'+id].from;else from=cur.rev}
  else o.rev=held+1;
  RACE.prep[c+'/'+id]=raceNote(c,id,cur||raceNone(c,out),out,partial);return ownWrite(c,id,out,from);
 },function(e){if(e&&e.integrity)throw e;o.rev=held+1;return o});
}
/* a save made from an older copy: merge field by field when the two sets of edits don't touch
 the same field (three-way: the copy this page held, the stored newer copy, and this edit).
 Refused, with the fields named, only when both sides changed the same field differently. */
var META={updatedAt:1,rev:1,_home:1,id:1};
function same(a,b){return JSON.stringify(a===undefined?null:a)===JSON.stringify(b===undefined?null:b)}
function mergeStale(c,base,cur,mine,partial,own){
 var keys={};Object.keys(mine).forEach(function(k){keys[k]=1});if(!partial)Object.keys(base).forEach(function(k){keys[k]=1});
 var changed=Object.keys(keys).filter(function(k){return !META[k]&&((own&&partial)||!same(mine[k],base[k]))});
 var clash=own?[]:changed.filter(function(k){return !same(cur[k],base[k])&&!same(cur[k],mine[k])});
 /* a Confirm is for the copy the person saw, so it never lands on a newer one with other content */
 if(!own&&changed.some(function(k){return raceTrust(k,mine[k])})&&raceDiff(base,cur).length){render();throw IntegrityError('It changed since you opened it. You are now seeing the newer copy: check it, then confirm again.','stale')}
 if(clash.length){render();throw IntegrityError('Someone else changed '+clash.join(', ')+' at the same time. You are now seeing their copy: make your change again.','stale')}
 var out;
 if(partial){out={};changed.forEach(function(k){out[k]=mine[k]})}
 else{out=Object.assign({},cur);delete out._home;delete out.id;changed.forEach(function(k){if(mine[k]===undefined)delete out[k];else out[k]=mine[k]})}
 out.updatedAt=mine.updatedAt||now();out.rev=(cur.rev||0)+1;
 if(changed.length&&!own)toast('Saved, and merged with a newer change someone else made.');
 return out;
}
/* ---------- change journal ---------- */
/* journal lives in the person's private store as an extra collection (a collection path has an odd number of parts) */
function jPath(id){return pPath('journal')+'/'+(id||'')}
/* one stored part holds at most 60 steps and about 200 KB, since the store takes at most 256 KiB in one document */
var JCHUNK=60,JBYTES=200*1024;
function jSize(text){return new TextEncoder().encode(text).length}
function jParts(ops){var parts=[],size=0;
 (ops||[]).forEach(function(op){var n=jSize(JSON.stringify(op)),last=parts[parts.length-1];
  if(!last||last.length>=JCHUNK||size+n>JBYTES){parts.push(last=[]);size=0}last.push(op);size+=n});
 return parts}
/* Whose change is it? A second tab or device must not undo a change that is still running here. So the page making a
 change holds a browser lock named after its journal, and writes the time to the journal every few seconds (beat).
 Another page undoes the change only when the page that made it is gone. In the same browser the lock tells at once.
 Elsewhere the journal must stay silent for a while. That page first writes its claim to the journal. The page making
 the change looks for a claim between steps and before it reports success, for it may only have been asleep. */
var JR={beat:5000,quiet:90000,old:600000,live:{},seen:{},cur:'',timer:0};
function jDev(){try{var d=localStorage.getItem('rb.dev');if(!d){d=uid();localStorage.setItem('rb.dev',d)}return d}catch(e){return ''}}
/* resolves to the function that lets the lock go, or to null where the browser has no locks or does not answer */
function jLock(jid){return new Promise(function(ok){var late=false,t=setTimeout(function(){late=true;ok(null)},1000),no=function(){clearTimeout(t);ok(null)};
 try{navigator.locks.request('rb.'+jid,function(){clearTimeout(t);return late?null:new Promise(function(free){ok(free)})}).catch(no)}catch(e){no()}})}
function jHead(jid){return SH.raw.doc(jPath(jid))}
/* fails when another page took the change for cut off. A journal that cannot be read counts as still ours */
function jOurs(jid){return jHead(jid).get().then(function(sn){return !!(sn&&sn.exists)&&!(sn.data()||{}).claim},function(){return true})
 .then(function(ok){if(!ok)throw IntegrityError('This page was silent for so long that another window undid the change. Try again.','stale')})}
function journaled(label,ops,run){
 /* ops: runOps-style list; run(ops) performs them and resolves to a log. When it fails it has stopped writing, and
  rejects with e.log (steps saved) and e.unsure (steps that failed). Every step that was saved is undone here. */
 if(!SH.raw||!S.me)return run(ops);
 var jid='j'+now().toString(36)+Math.random().toString(36).slice(2,6),parts=jParts(ops),head=jHead(jid),free=null;
 function end(){clearInterval(JR.live[jid]);delete JR.live[jid];if(free)free()}
 function clear(){clearInterval(JR.live[jid]);return clearJournal(jid,parts.length)}
 return jLock(jid).then(function(f){free=f;return Promise.all(parts.map(function(p,n){return SH.raw.doc(jPath(jid+'_'+n)).set({job:jid,n:n,ops:p})}))})
  .then(function(){return head.set({label:label,parts:parts.length,state:'running',at:now(),beat:now(),dev:free?jDev():''})})
  .then(function(){JR.live[jid]=setInterval(function(){head.update({beat:now()}).catch(function(){})},JR.beat);
   JR.cur=jid;try{return run(ops)}finally{JR.cur=''}})
  .then(function(log){return jOurs(jid).then(function(){return clear()},function(e){e.log=log;throw e}).then(function(){return log})})
  .catch(function(e){return savedSteps(e.unsure).then(function(more){return rollbackOps((e.log||[]).concat(more))})
    .then(function(bad){if(bad)return;e.log=[];e.undone=true;return clear()}).then(function(){throw e})})
  .then(function(log){end();return log},function(e){end();throw e});
}
/* The steps that failed here but were saved all the same, as when the answer is lost on the way back. The stored
 copy carries the step's own stamp then. A copy that cannot be read counts as saved, because every undo is safe to
 repeat. A step that was not saved is left alone: its undo could bring back a record deleted elsewhere. */
function savedSteps(ops){
 return Promise.all((ops||[]).map(function(op){return SH.raw.doc(op.set||op.upd||op.del).get().then(function(sn){
  if(op.del)return !(sn&&sn.exists);var cur=sn&&sn.exists?sn.data()||{}:null;
  return !!cur&&['rev','updatedAt','at'].every(function(k){return same(cur[k],op.data[k])})},function(){return true})}))
  .then(function(on){return (ops||[]).filter(function(op,i){return on[i]})});
}
function clearJournal(jid,n){var jobs=[SH.raw.doc(jPath(jid)).delete()];for(var i=0;i<n;i++)jobs.push(SH.raw.doc(jPath(jid+'_'+i)).delete());return Promise.all(jobs).catch(function(){})}
/* Multi-record changes raise rev too (rule 3), so a page holding an older copy merges or is refused.
 A step gets one more than the rev this page holds. Its undo gets one more than the step or the old copy had. */
function revPath(path){var s=String(path||'').split('/'),id=s.pop(),c=(s.pop()||'').replace(/^shared_/,'');return KEYOF[c]?{c:c,id:id}:null}
function revUp(path,data,floor){var r=revPath(path);if(!r||!data||typeof data!=='object')return data;
 var held=recNow(r.c,r.id),h=Math.max(floor||0,(held&&held.rev)||0);return (data.rev||0)>h?data:Object.assign({},data,{rev:h+1})}
function revOps(ops){(ops||[]).forEach(function(op){if(op.set)op.data=revUp(op.set,op.data);else if(op.upd)op.data=revUp(op.upd,op.data)});return ops}
function revUndo(op,top){var u=op&&op.undo;if(!u||!u.set)return u;var id=String(u.set).split('/').pop();
 return {set:u.set,data:revUp(u.set,u.data,Math.max((op.data&&op.data.rev)||0,(u.data&&u.data.rev)||0,(top&&top[id])||0))}}
/* undos of a whole log, in reverse. A restored record also gets past the rev of any step that moved it elsewhere. */
function revUndos(log,got){var top={};Object.keys(got||{}).forEach(function(p){if(got[p])top[p.split('/').pop()]=got[p].rev||0});(log||[]).forEach(function(op){var p=op.set||op.upd;if(p&&op.data&&op.data.rev){var id=String(p).split('/').pop();top[id]=Math.max(top[id]||0,op.data.rev)}});
 return (log||[]).slice().reverse().map(function(op){return revUndo(op,top)})}
/* ---------- Undo never writes over a later change. ---------- */
/* Each record a change touched must still be as the change left it, or the Undo is refused before anything is written.
   A newer version that matches in every field is fine, and so is a copy this page has not had back yet. An Undo built
   from the copy there is now (the canvas merges by field) passes too. A Confirm or an edit since makes it refuse. */
var UNDO_META={rev:1,updatedAt:1,_home:1,id:1};
function undoSame(a,b){var ks=Object.keys(Object.assign({},a,b));return ks.every(function(k){return UNDO_META[k]||JSON.stringify(a[k])===JSON.stringify(b[k])})}
function undoCopy(p){var k=KEYOF[p.c];return k?(S[k]||[]).find(function(x){return x.id===p.id&&(x._home||'p')===p.home}):null}
function undoClash(log,got){
 var by={},order=[];
 (log||[]).forEach(function(op){var path=op.set||op.upd||op.del,p=binPathParts(path);if(!p||p.c==='bin'||!KEYOF[p.c])return;
  var x=by[path];if(!x){x=by[path]={p:p,before:op.undo&&op.undo.set?op.undo.data:null};x.after=x.before;order.push(path)}
  x.after=op.del?null:op.upd?Object.assign({},x.after,op.data):op.data;x.undo=op.undo});
 var bad=order.map(function(path){var x=by[path],cur=got&&path in got?got[path]:undoCopy(x.p),fwd=x.after,r=(cur&&cur.rev)||0;
  if(x.undo&&x.undo.data&&cur&&(x.undo.data.rev||0)>=r)return null;
  if(!fwd)return cur&&r>((x.before&&x.before.rev)||0)?cur:null;
  if(!cur)return x.before?Object.assign({gone:1},x.before):null;
  return copyNewer(cur,fwd,fwd.rev||0)&&!undoSame(bare(cur),fwd)?cur:null}).filter(Boolean)[0];
 if(!bad)return null;
 var what=String(bad.name||bad.label||bad.text||'').split('\n')[0].slice(0,60),e=new Error((what?'"'+what+'"':'Something it changed')+(bad.gone?' was deleted since, and Undo would bring it back.':' has changed since, for example by an edit or a Confirm, and Undo would lose that.')+' Nothing was undone.');
 e.clash=true;return e;
}
/* undo of every op, in reverse. Each undo is safe to repeat and safe for steps that never ran.
   Every step is tried even when one fails. The result is how many failed, so a half-undone change keeps its journal. */
function rollbackOps(ops){var back=revUndos(ops).filter(Boolean),bad=0;
 return inChunks(back,function(u){return (u.del?SH.raw.doc(u.del).delete():SH.raw.doc(u.set).set(u.data)).then(function(){ownUndo(u)}).catch(function(e){bad++;writeFailed('Undo of a cut-off change',e,true)})}).then(function(){return bad})}
/* Has the page that was making this change gone? False when it may still be at work. In the same browser, this page
 then waits for the lock too, so it looks again the moment the other page closes. */
function jGone(jid,x){
 if(JR.live[jid])return Promise.resolve(false);
 return new Promise(function(ok){if(!x.dev||x.dev!==jDev())return ok(null);
  try{navigator.locks.request('rb.'+jid,{ifAvailable:true},function(l){ok(!!l)}).catch(function(){ok(null)})}catch(e){ok(null)}}).then(function(free){
  if(free===false&&!JR.seen[jid]){JR.seen[jid]={};navigator.locks.request('rb.'+jid,function(){setTimeout(recoverJournals,0)}).catch(function(){})}
  if(free!==null)return free;
  var beat=x.beat||x.at||0,s=JR.seen[jid];if(now()-beat>JR.old)return true;
  if(!s||s.beat!==beat){JR.seen[jid]={beat:beat,at:now()};return false}
  return now()-s.at>=JR.quiet});
}
/* take the change over: true only when the journal is still there, still silent, and the claim on it is this page's */
function jClaim(jid,x){var me=uid(),head=jHead(jid);
 return Promise.resolve().then(function(){return head.update({claim:me})}).then(function(){return head.get()}).then(function(sn){
  var y=sn&&sn.exists?sn.data()||{}:null;if(!y||y.claim!==me)return false;if(y.beat===x.beat)return true;
  return head.update({claim:''}).then(function(){return false})}).catch(function(){return false})}
/* Undo one cut-off change. Only records that are still as the change left them are put back. One that someone edited,
 or deleted, since then is left alone. */
function recoverOne(jid,x){
 var reads=[];for(var i=0;i<(x.parts||0);i++)reads.push(SH.raw.doc(jPath(jid+'_'+i)).get());
 return Promise.all(reads).then(function(rs){var ops=[],at=function(op){return op.set||op.upd||op.del};rs.forEach(function(r){if(r&&r.exists)ops=ops.concat((r.data()||{}).ops||[])});
  return savedSteps(ops).then(function(did){var on={};did.forEach(function(op){on[at(op)]=1});return rollbackOps(ops.filter(function(op){return on[at(op)]}))})})
 .then(function(bad){var what='A change that was cut off ('+(x.label||'change')+') ';
  if(bad){toast(what+'could not be fully undone yet. It is tried again when the app next opens.');return}
  return clearJournal(jid,x.parts||0).then(function(){toast(what+'was undone, so nothing is half-done.')})});
}
/* resolves to how many changes were taken over. One that may still be running is looked at again later. */
function recoverJournals(){
 if(!SH.raw||!S.me)return Promise.resolve(0);
 var q,n=0,wait=false;try{q=SH.raw.collection(pPath('journal')).where('state','==','running').get()}catch(e){return Promise.resolve(0)}
 return q.then(function(snap){
  return (snap.docs||[]).reduce(function(pr,d){var x=d.data(),jid=d.id;return pr.then(function(){return jGone(jid,x)}).then(function(gone){
   if(!gone){if(!JR.live[jid])wait=true;return}
   return jClaim(jid,x).then(function(mine){if(!mine){wait=true;return}n++;return recoverOne(jid,x)})})},Promise.resolve());
 }).catch(function(){}).then(function(){clearTimeout(JR.timer);if(wait)JR.timer=setTimeout(recoverJournals,JR.quiet);return n});
}

/* Claude's tools write as 'ai', so they can never mark anything official (spec/12 security 7) */
function aiSample(sm){
 var f=function(msgs,o){if(o&&o.tools)o=Object.assign({},o,{tools:o.tools.map(function(t){if(!t||typeof t.execute!=='function')return t;var ex=t.execute;return Object.assign({},t,{execute:function(a){var args=arguments,self=this;return asSrc('ai',function(){return typeof withAct==='function'?withAct('Claude: '+(t.name||'tool'),null,function(){return ex.apply(self,args)}):ex.apply(self,args)})}})})});return sm(msgs,o)};
 Object.keys(sm).forEach(function(k){f[k]=typeof sm[k]==='function'?sm[k].bind(sm):sm[k]});
 return f;
}
/* test hook: only when the test runtime (tests/mock.js) is loaded */
if(window.__calls&&window.__store)window.__rb={put:put,patch:patch,asSrc:asSrc,recover:recoverJournals,journal:JR,parts:jParts};
