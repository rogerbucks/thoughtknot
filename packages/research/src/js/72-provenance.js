/* ---------- provenance (spec/15): every change kept until a person signs it off ----------
 One log per record, in the `provenance` collection, id `<collection>~<record id>`, kept in the same store
 (private or shared) as its record so it moves with it. Each saved change appends an entry: when, the
 record version (rev), the agent (the person's user id, claude, sync, import), the activity, what it was
 derived from (record ids and https sources), and each changed field's value before and after.
 A person's sign-off (Confirm, Decide, or Sign off in the History dialog) condenses the entries into a
 signed summary that keeps who created it, every agent, every source and derivation, and the signer;
 only the per-field values are dropped. W3C PROV: entry = prov:Activity, agent = prov:Agent, rev = prov:Entity. */
var PROV_SKIP={layout:1,presence:1,provenance:1,journal:1};
var PROV_META={updatedAt:1,rev:1,_home:1,id:1,createdAt:1};
var PROV_MAX=2000,PROV_KEEP_SIGNED=20;
S.provPend={};S.provCache={};S.provQ={};
function provId(c,id){return c+'~'+id}
function provOn(c){return !!(KEYOF[c]&&!PROV_SKIP[c])}
/* the activity and what it comes from, for writes made inside fn (like asSrc) */
S.actRuns=[];
function curAct(){var r=S.actRuns;return r.length?r[r.length-1]:{act:'',from:null}}
function withAct(act,from,fn){var me={act:act,from:from||null};S.actRuns.push(me);var done=function(){var i=S.actRuns.indexOf(me);if(i>=0)S.actRuns.splice(i,1)};
 try{return Promise.resolve(fn()).then(function(x){done();return x},function(e){done();throw e})}catch(e){done();return Promise.reject(e)}}
/* the context at the moment a save is asked for (guardWrite resolves later, when other runs may have started) */
function provCtx(){var a=curAct();return {src:writeSrc(),act:a.act,from:a.from}}
function provAgent(src){src=src||writeSrc();return src==='ai'?'claude':src==='sync'?'sync':(S.provAgent||S.me||'you')}
function provClip(v){if(v===undefined)return null;var s;try{s=JSON.stringify(v)}catch(e){return '(not readable)'}return s.length>PROV_MAX?s.slice(0,PROV_MAX)+'\u2026':JSON.parse(s)}
function provUrls(o){var u=[];if(!o)return u;['url','sourceUrl'].forEach(function(k){if(/^https:\/\//.test(o[k]||''))u.push(o[k])});
 if(o.ext&&/^https:\/\//.test(o.ext.ref||''))u.push(o.ext.ref);((o.result&&o.result.sources)||[]).forEach(function(x){if(x&&/^https:\/\//.test(x.url||''))u.push(x.url)});return u}
function provEmpty(v){return v==null||v===''||v===false||(Array.isArray(v)&&!v.length)||(typeof v==='object'&&!Array.isArray(v)&&!Object.keys(v).length)}
function provDiff(before,after){var f={},keys={};Object.keys(before||{}).forEach(function(k){keys[k]=1});Object.keys(after||{}).forEach(function(k){keys[k]=1});
 Object.keys(keys).forEach(function(k){if(PROV_META[k])return;var a=before?before[k]:undefined,b=after?after[k]:undefined;if(provEmpty(a)&&provEmpty(b))return;if(JSON.stringify(a===undefined?null:a)!==JSON.stringify(b===undefined?null:b))f[k]=[provClip(a),provClip(b)]});return f}
/* called at the end of guardWrite with the held copy and the data about to be written */
function provNote(c,id,ex,final,partial,ctx){if(!provOn(c))return;ctx=ctx||provCtx();
 var before=ex?bare(ex):null,after=partial?Object.assign({},before||{},final):Object.assign({},final);
 S.provPend[c+'/'+id]={c:c,id:id,home:(ex&&ex._home)||topicHome(c==='topics'?id:after.topic),topic:c==='topics'?id:after.topic,before:before,after:after,src:ctx.src,act:ctx.act||'',from:ctx.from}}
/* called once the write has succeeded */
function provCommit(c,id){var p=S.provPend[c+'/'+id];if(!p)return Promise.resolve();delete S.provPend[c+'/'+id];
 return provAppend(p,{at:now(),rev:p.after.rev||null,by:provAgent(p.src),src:p.src,act:p.act||(p.before?'edit':'create'),from:p.from&&p.from.ids||[],urls:provUrls(p.after).concat((p.from&&p.from.urls)||[]),f:provDiff(p.before,p.after)})
  .then(function(){if(p.src!=='you')return;var b=p.before||{},a=p.after;
   var signs=(a.status==='official'&&b.status!=='official')||(c==='questions'&&a.fstatus==='official'&&b.fstatus!=='official')||(c==='decisions'&&a.status==='decided'&&b.status!=='decided');
   if(signs)return provSignOff(c,id,c==='decisions'?'Decided':'Confirmed')})}
/* a raw runOps step: the path ends in <collection>/<id> (shared_<collection> in the shared store) */
function provOp(op,undo){var path=op.set||op.upd||op.del;if(!path)return Promise.resolve();var seg=String(path).split('/'),id=seg.pop(),c=seg.pop().replace(/^shared_/,'');if(!provOn(c))return Promise.resolve();
 var ex=recNow(c,id),before=undo?(ex?bare(ex):null):(op.undo&&op.undo.set?op.undo.data:(ex?bare(ex):null)),after=op.del?null:(op.upd?Object.assign({},before||{},op.data):op.data);
 var topic=(after&&after.topic)||(before&&before.topic)||(c==='topics'?id:'');if(!topic)return Promise.resolve();
 return provAppend({c:c,id:id,home:String(path).indexOf('shared_')===0?'s':'p',topic:topic},{at:now(),rev:(after&&after.rev)||null,by:provAgent(),src:writeSrc(),act:undo?'Undo':(curAct().act||S.opsLabel||'change'),from:(curAct().from&&curAct().from.ids)||[],urls:provUrls(after),f:provDiff(before,after),gone:op.del?true:undefined})}
function provDel(c,id,ex){if(!provOn(c)||!ex)return Promise.resolve();
 return provAppend({c:c,id:id,home:ex._home,topic:c==='topics'?id:ex.topic},{at:now(),rev:ex.rev||null,by:provAgent(),src:writeSrc(),act:curAct().act||'delete',from:[],urls:[],f:{},gone:true})}
function provDoc(c,id){var k=provId(c,id);return S.provCache[k]||(S.prov||[]).find(function(x){return x.id===k})||null}
function provPath(home,c,id){return storePath('provenance',home)+'/'+provId(c,id)}
/* one write at a time per log, from the newest copy this page has */
function provWrite(c,id,home,mk){var k=provId(c,id),q=S.provQ[k]||Promise.resolve();
 var next=q.then(function(){var cur=provDoc(c,id),d=mk(cur?bare(cur):null);if(!d)return;d.updatedAt=now();S.provCache[k]=Object.assign({},d,{id:k,_home:(cur&&cur._home)||home});
  if(!SH.raw||!S.me)return;return SH.raw.doc(provPath((cur&&cur._home)||home,c,id)).set(d)});
 S.provQ[k]=next.catch(function(){});return next}
function provAppend(p,e){Object.keys(e).forEach(function(k){if(e[k]===undefined)delete e[k]});
 return provWrite(p.c,p.id,p.home,function(cur){var d=cur||{topic:p.topic,c:p.c,rid:p.id,entries:[],signed:[]};d.topic=p.topic||d.topic;d.entries=(d.entries||[]).concat([e]);d.open=true;return d}).catch(function(){})}
function provSummary(d,prevSum){var es=d.entries||[],ag={},ur={},fr={},fl={};
 if(prevSum){(prevSum.agents||[]).forEach(function(a){ag[a]=1});(prevSum.urls||[]).forEach(function(u){ur[u]=1});(prevSum.from||[]).forEach(function(x){fr[x]=1})}
 es.forEach(function(e){if(e.by)ag[e.by]=1;(e.urls||[]).forEach(function(u){ur[u]=1});(e.from||[]).forEach(function(x){fr[x]=1});Object.keys(e.f||{}).forEach(function(k){fl[k]=1})});
 var first=prevSum&&prevSum.created||(es[0]?{by:es[0].by,at:es[0].at,act:es[0].act}:null);
 return {created:first,agents:Object.keys(ag),urls:Object.keys(ur),from:Object.keys(fr),fields:Object.keys(fl),changes:es.length+(prevSum?prevSum.changes||0:0),ai:es.some(function(e){return e.src==='ai'})||!!(prevSum&&prevSum.ai)}}
/* only a person signs off; the entries become a signed summary */
function provSignOff(c,id,how){if(writeSrc()!=='you')return Promise.reject(IntegrityError('Only a person can sign off.','trust'));
 var r=recNow(c,id);return provWrite(c,id,(r&&r._home)||'p',function(cur){if(!cur||!(cur.entries||[]).length)return null;var last=(cur.signed||[]).slice(-1)[0];
  var sum=provSummary(cur,last&&last.summary);cur.signed=(cur.signed||[]).concat([{by:S.me||'you',at:now(),rev:r?r.rev||null:null,how:how||'Signed off',summary:sum}]).slice(-PROV_KEEP_SIGNED);cur.entries=[];cur.open=false;return cur})}
function provOpen(){return (S.prov||[]).map(function(d){return S.provCache[d.id]||d}).concat(Object.keys(S.provCache).filter(function(k){return !(S.prov||[]).some(function(d){return d.id===k})}).map(function(k){return S.provCache[k]}))
 .filter(function(d){return T&&d.topic===T.id&&(d.entries||[]).length&&!d.entries.slice(-1)[0].gone})}
function provLabel(d){var k=KEYOF[d.c],r=k?(S[k]||[]).find(function(x){return x.id===d.rid}):null;if(!r)return d.c+' '+d.rid;return str(r.name||r.question||r.text||r.action||r.title||r.label||d.rid)}
function provWho(by){return by==='claude'?'Claude':by==='sync'?'Sync':/^import/.test(by||'')?'Import':whoName(by)}
function provVal(v){if(v==null||v==='')return '\u2013';return trunc(typeof v==='string'?v:JSON.stringify(v),80)}
function provPanel(c,id,name){var d=provDoc(c,id);var es=d?(d.entries||[]).slice().reverse():[],sg=d?(d.signed||[]).slice().reverse():[];
 var srcs=function(us){return (us||[]).length?h('div',{class:'small'},'Sources: ',us.map(function(u,i){return [i?' \u00b7 ':'',ext(u,trunc(u,50))]})):null};
 modal('History: '+(name||provLabel(d||{c:c,rid:id})),h('div',{class:'stack'},
  h('p',{class:'small mute',text:'Every change is kept here until a person signs it off. Signing off keeps who made it, the sources and what it came from, and drops the field-by-field detail.'}),
  es.length?h('div',null,h('h3',{text:es.length+' change'+(es.length===1?'':'s')+' waiting for sign-off'}),
   h('ul',{class:'provl'},es.map(function(e){return h('li',null,h('div',null,h('b',{text:fmtWhen(e.at)}),' \u00b7 ',provWho(e.by),e.src==='ai'?h('span',{class:'pill gov',text:'AI'}):null,' \u00b7 ',e.act||'',e.gone?' (deleted)':''),
    Object.keys(e.f||{}).length?h('ul',{class:'small'},Object.keys(e.f).map(function(k){return h('li',null,h('span',{class:'mono',text:k}),': ',provVal(e.f[k][0]),' \u2192 ',provVal(e.f[k][1]))})):null,
    (e.from||[]).length?h('div',{class:'small mute',text:'From: '+e.from.join(', ')}):null,srcs(e.urls))})),
   btn('Sign off',guard(function(){return provSignOff(c,id,'Signed off').then(function(){toast('Signed off.');provPanel(c,id,name)})}),'primary')):h('p',{class:'empty',text:'No changes waiting for sign-off.'}),
  sg.length?h('div',null,h('h3',{text:'Signed off'}),h('ul',{class:'provl'},sg.map(function(s){var m=s.summary||{};return h('li',null,h('div',null,h('b',{text:s.how||'Signed off'}),' by ',whoName(s.by),' \u00b7 ',fmtWhen(s.at)),
   h('div',{class:'small',text:(m.created?'Created by '+provWho(m.created.by)+' \u00b7 ':'')+m.changes+' change'+(m.changes===1?'':'s')+' by '+(m.agents||[]).map(provWho).join(', ')+(m.ai?' (includes AI changes)':'')+((m.fields||[]).length?' \u00b7 fields: '+m.fields.join(', '):'')}),
   (m.from||[]).length?h('div',{class:'small mute',text:'From: '+m.from.join(', ')}):null,srcs(m.urls))}))):null))}
function fmtWhen(t){if(!t)return '';var d=new Date(t);return isNaN(d)?String(t):d.toISOString().slice(0,16).replace('T',' ')}
function provBtn(c,id,name){var d=provDoc(c,id),n=d?(d.entries||[]).length:0;return btn(n?'History ('+n+')':'History',function(){provPanel(c,id,name)})}
/* everything in this workspace still waiting for sign-off */
function provList(){var ds=provOpen();modal('Changes to sign off',h('div',{class:'stack'},
 h('p',{class:'small mute',text:'Records with changes no person has signed off yet. Open one to see who changed what, from which sources, then sign it off.'}),
 ds.length?tbl(['Record','Kind','Changes','Last change',''],ds.map(function(d){var l=d.entries.slice(-1)[0];return h('tr',null,td(provLabel(d)),td(d.c),td(String(d.entries.length)),td(fmtWhen(l.at)+' \u00b7 '+provWho(l.by)),td(btn('Open',function(){provPanel(d.c,d.rid)})))})):h('p',{class:'empty',text:'Nothing waiting for sign-off.'})))}
