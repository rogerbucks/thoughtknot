/* ---------- recycle bin (spec/31) ----------
 Deleted records are kept for 30 days and can be put back.
 Every delete first writes a copy of the record to the bin, in the same store as the record.
 Deletes made close together form one batch, restored or removed as a whole.
 An example is a note with its links, or a whole workspace.
 A delete inside runOps adds its bin copies to the same journaled change.
 So a change cut off midway leaves no stray copies, and Undo removes them.
 A move (share, make private, split, merge) sets the record elsewhere in the same change: not a delete.
 Restore runs as one journaled change with Undo. A restored record is official only with its
 Confirm stamp (verifiedAt). Only a person can delete from the bin for good. */
var BIN={keep:30*24*3600*1000,join:3000,skip:{presence:1,provenance:1,journal:1},open:null,rows:null,busy:false};
function binOn(c){return !!(KEYOF[c]&&!BIN.skip[c])}
function binPath(home,id){return (home==='s'?sPath('bin'):pPath('bin'))+'/'+(id||'')}
function binNewBatch(){return 'b'+now().toString(36)+Math.random().toString(36).slice(2,6)}
function binLabel(){var a=typeof curAct==='function'?curAct().act:'';return a||S.opsLabel||'Delete'}
function binTopicName(tid){var t=(S.topics||[]).find(function(x){return x.id===tid});return t?str(t.name):''}
/* the bin copy of one record */
function binDoc(batch,label,c,id,home,data){
 var tid=c==='topics'?id:data.topic;
 return {id:batch+'.'+c+'~'+id,doc:{inBin:true,batch:batch,label:label,at:now(),by:typeof provAgent==='function'?provAgent():(S.me||'you'),src:writeSrc(),c:c,rid:id,home:home,topic:tid||'',topicName:c==='topics'?str(data.name):binTopicName(tid),data:data}};
}
/* the batch a single delete joins: one opened in the last few seconds with the same label */
function binBatchFor(label){var b=BIN.open;if(b&&b.label===label&&now()<b.until){b.until=now()+BIN.join;return b.id}
 BIN.open={id:binNewBatch(),label:label,until:now()+BIN.join};return BIN.open.id}
/* a position is kept only when its element or block is deleted with it */
function binLayoutOk(l,gone){return !!(l&&(gone[l.item]||gone[l.container]))}
/* ---------- deletes through del() ---------- */
(function(){var orig=del;del=function(c,id){var a=arguments,self=this,ex=recNow(c,id);
 if(!binOn(c)||!ex||!SH.raw||!S.me||S.binOff)return orig.apply(self,a);
 if(c==='layout'&&!(BIN.open&&now()<BIN.open.until))return orig.apply(self,a);
 // A delete that takes linked records runs as one journaled change, which keeps its own copies (below).
 if(typeof gwDependents==='function'&&gwDependents(c,id).length)return orig.apply(self,a);
 /* the stored copy is kept, since another window can have changed it since this page read it */
 var label=binLabel(),batch=binBatchFor(label),home=ex._home==='s'?'s':'p',ref,src=binDoc(batch,label,c,id,home,{}).doc;
 return delCopy(c,id,home,bare(ex)).then(function(data){var d=binDoc(batch,label,c,id,home,data);d.doc.by=src.by;d.doc.src=src.src;ref=SH.raw.doc(binPath(home,d.id));return ref.set(d.doc)}).then(function(){return ref.get()}).then(function(sn){if(!sn||!sn.exists)throw new Error('no copy')},function(){throw IntegrityError('A copy could not be kept in the recycle bin, so nothing was deleted.')})
  .then(function(){BIN.rows=null;return orig.apply(self,a)})}})();
/* ---------- deletes inside runOps: the copies join the same journaled change ---------- */
function binPathParts(path){var seg=String(path||'').split('/'),id=seg.pop(),cs=seg.pop()||'';
 if(cs.indexOf('shared_')===0)return {c:cs.slice(7),id:id,home:'s'};
 if(S.me&&seg.join('/')==='data/users/'+S.me+'/rb')return {c:cs,id:id,home:'p'};return null}
function binOpsFor(ops){
 var setIds={},gone={},dels=[];
 ops.forEach(function(op){var p=binPathParts(op.set||op.upd);if(p)setIds[p.c+'/'+p.id]=1});
 ops.forEach(function(op){if(!op.del)return;var p=binPathParts(op.del);if(!p||!binOn(p.c)||setIds[p.c+'/'+p.id])return;
  var data=op.undo&&op.undo.set?op.undo.data:null,ex=recNow(p.c,p.id);if(!data&&ex)data=bare(ex);if(!data)return;
  p.data=Object.assign({},data);delete p.data._home;delete p.data.id;dels.push(p);if(p.c!=='layout')gone[p.id]=1});
 var keep=dels.filter(function(p){return p.c!=='layout'||binLayoutOk(p.data,gone)});
 if(!keep.some(function(p){return p.c!=='layout'}))return [];
 var batch=binNewBatch(),label=binLabel();
 return keep.map(function(p){var d=binDoc(batch,label,p.c,p.id,p.home,p.data),path=binPath(p.home,d.id);return {set:path,data:d.doc,check:true,undo:{del:path}}});
}
(function(){var orig=runOpsNow;runOpsNow=function(ops){
 if(!SH.raw||!S.me||S.binOff||!Array.isArray(ops))return orig.apply(this,arguments);
 var extra=[];try{extra=binOpsFor(ops)}catch(e){extra=[]}if(extra.length)BIN.rows=null;
 return orig.call(this,extra.concat(ops))}})();
/* ---------- reading the bin: every workspace, both stores ---------- */
function binLoad(){
 if(!SH.raw||!S.me)return Promise.resolve([]);
 var q=function(path,home){try{return SH.raw.collection(path).where('inBin','==',true).get().then(function(sn){return (sn.docs||[]).map(function(d){return Object.assign({id:d.id,_home:home},d.data())})},function(){return []})}catch(e){return Promise.resolve([])}};
 return Promise.all([q(pPath('bin'),'p'),q(sPath('bin'),'s')]).then(function(r){return r[0].concat(r[1])});
}
/* batches newest first; a copy whose record exists again (after an Undo) is not shown */
function binBatches(rows){
 var by={};rows.forEach(function(r){if(recNow(r.c,r.rid))return;(by[r.batch]=by[r.batch]||[]).push(r)});
 return Object.keys(by).map(function(k){var rs=by[k];return {id:k,rows:rs,at:rs[0].at,by:rs[0].by,label:rs[0].label,topic:rs[0].topic,topicName:rs[0].topicName}})
  .filter(function(b){return b.rows.some(function(r){return r.c!=='layout'})}).sort(function(a,b){return b.at-a.at});
}
function binName(r){var d=r.data||{};return str(d.name||d.title||d.question||d.text||d.action||d.label||r.rid)}
var BIN_ORDER=['topics','pages','containers','items','boardels','questions','decisions','outputs','plans','sources','relations','comments'];
function binRank(c){var i=BIN_ORDER.indexOf(c);return i<0?99:i}
function binWhat(b){var main=b.rows.filter(function(r){return r.c!=='layout'}).sort(function(x,y){return binRank(x.c)-binRank(y.c)}),top=main.find(function(r){return r.c==='topics'});
 if(top)return 'Workspace "'+trunc(binName(top),60)+'" ('+main.length+' records)';
 return trunc(binName(main[0]),60)+(main.length>1?' ('+main.length+' records)':'')}
/* everything one deletion took, by name */
function binHolds(b){var main=b.rows.filter(function(r){return r.c!=='layout'}).sort(function(x,y){return binRank(x.c)-binRank(y.c)});
 return main.length>1?h('details',{open:true},h('summary',{class:'small',text:'What it holds'}),fullList('What it holds',h('ul',{class:'small'},growList('bin:'+b.id,main,function(r){return h('li',{text:binName(r)})})))):null}
/* ---------- restore ---------- */
function binRestoreOps(b,all){
 var rows=b.rows.slice(),tids={};rows.forEach(function(r){if(r.c==='topics')tids[r.rid]=1});
 /* a record whose workspace is also in the bin brings the workspace back with it */
 rows.forEach(function(r){var t=r.topic;if(!t||r.c==='topics'||tids[t]||recNow('topics',t))return;
  var tr=all.find(function(x){return x.c==='topics'&&x.rid===t});if(!tr)throw new Error('Its workspace is gone, so it cannot be put back.');tids[t]=1;rows.push(tr)});
 var ops=[];
 rows.forEach(function(r){if(recNow(r.c,r.rid))return;var path=storePath(r.c,r.home)+'/'+r.rid,data=bkTrust(Object.assign({},r.data));
  data.rev=(data.rev||0)+1;data.updatedAt=now();data.restoredAt=now();
  validateRec(r.c,Object.assign({id:r.rid},data),false);ops.push({set:path,data:data,check:true,undo:{del:path}})});
 rows.forEach(function(r){var p=binPath(r._home,r.id);ops.push({del:p,undo:{set:p,data:bare(r)}})});
 return ops;
}
function binRestore(b){
 if(writeSrc()!=='you')return Promise.reject(IntegrityError('Only a person can restore from the recycle bin.','trust'));
 return binLoad().then(function(all){
  return asSrc('restore',function(){var ops=binRestoreOps(b,all);return withAct('Restore from recycle bin',null,function(){return runOps(ops,'Restore from recycle bin')})}).then(function(log){
   toastUndo('Restored '+binWhat(b)+'.',function(){return undoOps(log).then(function(){toast('Restore undone.');binShow()})});binShow()})});
}
/* ---------- delete for good: a person only; old copies go after 30 days ---------- */
function binPurge(rows){
 if(writeSrc()!=='you')return Promise.reject(IntegrityError('Only a person can delete from the recycle bin for good.','trust'));
 return binDropRows(rows);
}
function binDropRows(rows){
 return inChunks(rows,function(r){return SH.raw.doc(binPath(r._home,r.id)).delete().then(function(){return typeof verDrop==='function'&&!recNow(r.c,r.rid)?verDrop(r.c,r.rid,r.home):null}).catch(function(e){writeFailed('Emptying the recycle bin',e,true)})});
}
function binExpire(){if(!SH.raw||!S.me)return Promise.resolve(0);
 return binLoad().then(function(rows){var old=rows.filter(function(r){return r._home==='p'&&now()-(r.at||0)>BIN.keep});return binDropRows(old).then(function(){return old.length})})}
/* ---------- the view ---------- */
function binShow(){BIN.rows=null;if(S.view==='bin')render();else go('bin')}
function binRow(b){
 var days=Math.max(0,Math.ceil((BIN.keep-(now()-b.at))/86400000));
 return h('li',{class:'binrow'},h('div',null,h('b',{text:binWhat(b)}),binHolds(b)),
  h('div',{class:'small mute',text:fmtWhen(b.at)+' \u00b7 '+(typeof provWho==='function'?provWho(b.by):whoName(b.by))+' \u00b7 '+b.label+(b.topicName?' \u00b7 in '+b.topicName:'')+' \u00b7 kept '+days+' more day'+(days===1?'':'s')}),
  h('div',{class:'frow'},btn('Restore',guard(function(){return binRestore(b)}),'primary'),
   btn('Delete for good',function(){askConfirm('Delete for good','Delete '+binWhat(b)+' for good? This cannot be undone.','Delete for good',function(){return binPurge(b.rows).then(function(){toast('Deleted for good.');binShow()})})},'danger ghost')));
}
regView('bin',{label:'Recycle bin',place:'app'});
VIEWS.bin=function(){
 var root=h('div',{class:'stack'});
 if(!BIN.rows){if(!BIN.busy){BIN.busy=true;binLoad().then(function(r){BIN.rows=r;BIN.busy=false;if(S.view==='bin')render()},function(){BIN.rows=[];BIN.busy=false})}
  root.append(sec('Recycle bin',h('p',{class:'mute',text:'Loading\u2026'})));return root}
 var bs=binBatches(BIN.rows);
 root.append(sec('Recycle bin',h('p',{class:'sowhat',text:'Deleted things stay here for 30 days. Restore puts a deletion back as a whole, with its links, positions and comments, and can be undone.'}),
  bs.length?h('div',null,h('ul',{class:'navl binlist'},growList('bin',bs,binRow)),
   h('div',{class:'frow'},btn('Empty the recycle bin',function(){askConfirm('Empty the recycle bin','Delete everything in the recycle bin for good? This cannot be undone.','Empty',function(){return binPurge(BIN.rows).then(function(){toast('Recycle bin emptied.');binShow()})})},'danger ghost'))):h('p',{class:'empty',text:'The recycle bin is empty.'})));
 return root;
};
/* the whole workspace's delete is one batch */
(function(){var orig=deleteTopic;deleteTopic=function(){var a=arguments,self=this,n=T?str(T.name):'';return withAct('Delete workspace "'+trunc(n,60)+'"',null,function(){return orig.apply(self,a)})}})();
setTimeout(function(){binExpire().catch(function(){})},8000);
