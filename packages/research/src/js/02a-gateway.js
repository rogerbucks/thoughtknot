/* ---------- write gateway (spec/12): one checked path for every save ----------
 Every write passes the same checks before anything is stored. That holds for put, patch, del and many-record
 changes (runOps). The checks are the record checks (validateRec, plus any a module adds with gw.schema), then every
 guard a module adds with gw.guard. A many-record change is checked whole before its first write, so one bad step
 stops it with nothing written. Deleting a record also deletes what depends on it, through the rules modules add
 with gw.cascade, as one change with one Undo. gw.layer tags a collection content (the default) or presentation.
 gw.put, gw.patch, gw.del and gw.run take opts {by, route, why, all}, which guards read. */
var GW={schemas:{},guards:[],cascades:{},layers:{},opts:null};
var gw={
 schema:function(c,fn){(GW.schemas[c]=GW.schemas[c]||[]).push(fn)},
 guard:function(fn){GW.guards.push(fn)},
 cascade:function(c,fn){(GW.cascades[c]=GW.cascades[c]||[]).push(fn)},
 layer:function(c,l){GW.layers[c]=l},
 layerOf:function(c){return GW.layers[c]||'content'},
 opts:function(){return GW.opts||{}},
 put:function(c,id,doc,o){return gwWith(o,function(){gwGuards({kind:'put',c:c,id:id,data:doc});return put(c,id,doc)},c+'/'+id)},
 patch:function(c,id,f,o){return gwWith(o,function(){gwGuards({kind:'patch',c:c,id:id,data:f});return patch(c,id,f)},c+'/'+id)},
 del:function(c,id,o){return gwWith(o,function(){gwGuards({kind:'del',c:c,id:id,data:null});return del(c,id)},c+'/'+id)},
 run:function(ops,label,o){return gwWith(o,function(){return runOps(ops,label)})}
};
/* The opts hold while the write's first, synchronous part runs. A wrapper, such as the recycle bin, can reach the
 store later. So a single-record write also keeps its opts by key until it settles. The gw.*
 calls run the guards first, before any wrapper does anything. */
GW.byKey={};
function gwWith(o,fn,key){
 var was=GW.opts;GW.opts=o||null;if(key&&o)GW.byKey[key]=o;
 var end=function(){if(key&&GW.byKey[key]===o)delete GW.byKey[key]};
 var r;try{r=Promise.resolve(fn())}catch(e){r=Promise.reject(e)}finally{GW.opts=was}
 return r.then(function(x){end();return x},function(e){end();throw e});
}
function gwGuards(w){w.opts=GW.opts||GW.byKey[w.c+'/'+w.id]||{};w.layer=gw.layerOf(w.c);GW.guards.forEach(function(g){g(w)})}
/* a store path ends <collection>/<id>; a shared copy's collection is shared_<collection> */
function gwPathRec(path){var s=String(path||'').split('/');return {c:(s[s.length-2]||'').replace(/^shared_/,''),id:s[s.length-1]}}
/* Every step of a many-record change, checked before any is written. The first bad step stops the check. With the
 option `all`, every step is checked, and the error names all the bad ones (e.bad), so a restore can leave them out. */
function gwCheckOps(ops){var bad=[],first=null;(ops||[]).forEach(function(op){
 try{gwCheckOp(op)}catch(e){if(!gw.opts().all)throw e;bad.push(op);first=first||e}});
 if(first){first.bad=bad;throw first}}
function gwCheckOp(op){var path=op.set||op.upd||op.del,r=gwPathRec(path);
 if(op.set||op.upd)validateRec(r.c,Object.assign({id:r.id},op.data),!!op.upd||r.c==='provenance');
 gwGuards({kind:op.del?'del':op.upd?'patch':'put',c:r.c,id:r.id,data:op.data||null,path:path});
}
var gwValidate=validateRec;
validateRec=function(c,o,partial){gwValidate.apply(this,arguments);(GW.schemas[c]||[]).forEach(function(fn){fn(o,partial)});return o};
var gwGuardWrite=guardWrite;
guardWrite=function(c,id,o,partial){
 try{gwGuards({kind:partial?'patch':'put',c:c,id:id,data:o})}catch(e){return Promise.reject(e)}
 return gwGuardWrite.apply(this,arguments);
};
var gwRunOps=runOps;
runOps=function(ops){try{gwCheckOps(ops)}catch(e){return Promise.reject(e)}return gwRunOps.apply(this,arguments)};
/* the collection's key in COLL, which the change helpers take */
function gwKey(c){return Object.keys(COLL).find(function(k){return COLL[k]===c})}
/* what a cascade rule names for deletion, as [collection, id] pairs, and what depends on those in turn */
function gwDependents(c,id,seen){
 seen=seen||{};seen[c+'/'+id]=1;var out=[],rec=recNow(c,id);
 (GW.cascades[c]||[]).forEach(function(fn){(fn(id,rec)||[]).forEach(function(d){var k=d[0]+'/'+d[1];if(seen[k])return;var o=recNow(d[0],d[1]);if(!o)return;
  out.push({k:gwKey(d[0]),o:o});out=out.concat(gwDependents(d[0],d[1],seen))})});
 return out;
}
var gwDelRaw=del;
del=function(c,id){
 try{gwGuards({kind:'del',c:c,id:id,data:null})}catch(e){return Promise.reject(e)}
 var deps=gwDependents(c,id),rec=recNow(c,id);
 if(!deps.length||!rec||!gwKey(c))return gwDelRaw.apply(this,arguments);
 var label='Delete with '+deps.length+' linked record'+(deps.length===1?'':'s');
 return runOps(dropOps([{k:gwKey(c),o:rec}].concat(deps)),label).then(function(log){WS.last={label:label,log:log};return log});
};
/* the mock runtime's scenarios reach the gateway and its Undo */
if(window.__calls&&window.__store)window.__gw={gw:gw,undo:function(){var u=WS.last;WS.last=null;return u?undoOps(u.log):null}};
/* a save that failed where nothing waits on it: logged, kept for the support view, and shown once a minute */
var WFAIL={list:[],shown:0};
function writeFailed(what,e,quiet){var m=(e&&(e.message||e.code))||'failed';WFAIL.list.push({what:what,why:String(m),at:now()});if(WFAIL.list.length>20)WFAIL.list.shift();
 if(window.console)console.warn('save failed:',what,m);if(quiet||now()-WFAIL.shown<60000)return;WFAIL.shown=now();toast(what+' could not be saved. Check the connection, then try again.')}
