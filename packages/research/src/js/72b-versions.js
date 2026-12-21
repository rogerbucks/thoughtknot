/* ---------- version history (spec/31) ----------
 Earlier versions of a record, compared side by side.
 Each save keeps a full copy of the record as a version, in the same store as the record.
 A version's id is <collection>~<record id>~<rev mod 50>, so each record keeps its newest 50.
 Quick edits by the same agent with the same activity, one after another within two minutes,
 fold into one version. A move of a note on the board (position or size only) makes no version.
 Compare shows two versions field by field, with changed words marked. Restore saves an older
 version as a new one, so nothing is lost and Undo works. Only a person can restore. A restored
 record is official only with its Confirm stamp (verifiedAt). History never blocks a save. */
var VER={keep:50,join:120000,last:{},q:{},skip:{layout:1,presence:1,provenance:1,journal:1},
 quiet:{x:1,y:1,w:1,h:1,z:1,updatedAt:1,rev:1,_home:1,id:1,restoredAt:1}};
function verOn(c){return !!(KEYOF[c]&&!VER.skip[c])}
function verKey(c,id){return c+'~'+id}
function verStore(home){return home==='s'?sPath('versions'):pPath('versions')}
function verPath(home,c,id,rev){return verStore(home)+'/'+verKey(c,id)+'~'+((rev||0)%VER.keep)}
function verClean(o){var c=Object.assign({},o||{});delete c._home;delete c.id;return c}
function verVal(v){return provEmpty(v)?null:v}
function verChanged(a,b,all){var keys={};Object.keys(a||{}).concat(Object.keys(b||{})).forEach(function(k){keys[k]=1});
 return Object.keys(keys).filter(function(k){return (all||!VER.quiet[k])&&k!=='_home'&&k!=='id'&&JSON.stringify(verVal((a||{})[k]))!==JSON.stringify(verVal((b||{})[k]))}).sort()}
/* one write at a time per record; never fails the save it follows */
function verAdd(c,id,home,before,after,meta){
 if(!verOn(c)||!after||!SH.raw||!S.me||S.verOff)return Promise.resolve();
 var k=verKey(c,id),q=VER.q[k]||Promise.resolve();
 var next=q.then(function(){return verWrite(c,id,home==='s'?'s':'p',before,after,meta||{})}).catch(function(e){if(window.console)console.warn('versions',e&&e.message)});
 VER.q[k]=next;return next;
}
function verWrite(c,id,home,before,after,meta){
 var k=verKey(c,id),fields=verChanged(before,after,false);if(before&&!fields.length)return;
 var rev=after.rev||((before&&before.rev)||0)+1,by=provAgent(meta.src),act=meta.act||(before?'edit':'create'),last=VER.last[k];
 var base={ver:true,key:k,c:c,rid:id,topic:after.topic||(c==='topics'?id:'')};
 var first=Promise.resolve();
 /* the copy before the first save this page makes, unless that version is already kept */
 if(before&&!last){var bp=SH.raw.doc(verPath(home,c,id,before.rev));
  first=bp.get().then(function(sn){var d=sn&&sn.exists?sn.data():null;if(d&&d.rev===(before.rev||0))return;
   return bp.set(Object.assign({},base,{rev:before.rev||0,at:before.updatedAt||now(),by:'',src:'',act:'Earlier version',fields:[],data:verClean(before)}))})}
 var fold=last&&last.by===by&&last.act===act&&rev===last.rev+1&&now()-last.at<VER.join&&!last.restore;
 return first.then(function(){return SH.raw.doc(verPath(home,c,id,rev)).set(Object.assign({},base,{rev:rev,at:now(),by:by,src:meta.src||'you',act:act,fields:fold?verUnion(last.fields,fields):fields,data:verClean(after),restore:meta.restore||undefined}))})
  .then(function(){var drop=fold&&(last.rev%VER.keep)!==(rev%VER.keep)?SH.raw.doc(verPath(last.home,c,id,last.rev)).delete():null;
   VER.last[k]={rev:rev,at:now(),by:by,act:act,home:home,fields:fold?verUnion(last.fields,fields):fields,restore:!!meta.restore};return drop});
}
function verUnion(a,b){var o={};(a||[]).concat(b||[]).forEach(function(x){o[x]=1});return Object.keys(o).sort()}
/* ---------- hooks: every save provenance sees, after it succeeded ---------- */
(function(){var orig=provCommit;provCommit=function(c,id){var p=S.provPend[c+'/'+id],r=orig.apply(this,arguments);
 if(p)verAdd(p.c,p.id,p.home,p.before,p.after,{src:p.src,act:p.act,restore:S.verRestoring});return r}})();
(function(){var orig=provOp;provOp=function(op,undo){
 try{var p=binPathParts(op.set||op.upd);if(p&&verOn(p.c)){var ex=recNow(p.c,p.id),before=undo?(ex?bare(ex):null):(op.undo&&op.undo.set?op.undo.data:(ex?bare(ex):null));
  var after=op.upd?Object.assign({},before||{},op.data):op.data;verAdd(p.c,p.id,p.home,before,after,{src:writeSrc(),act:undo?'Undo':(curAct().act||S.opsLabel||'change')})}}catch(e){}
 return orig.apply(this,arguments)}})();
/* ---------- reading ---------- */
function verLoad(c,id){
 if(!SH.raw||!S.me)return Promise.resolve([]);
 var k=verKey(c,id),q=function(home){try{return SH.raw.collection(verStore(home)).where('key','==',k).get().then(function(sn){return (sn.docs||[]).map(function(d){return Object.assign({id:d.id,_home:home},d.data())})},function(){return []})}catch(e){return Promise.resolve([])}};
 return Promise.all([q('p'),q('s')]).then(function(r){var by={};r[0].concat(r[1]).forEach(function(v){var o=by[v.rev];if(!o||(v.at||0)>(o.at||0))by[v.rev]=v});
  return Object.keys(by).map(function(x){return by[x]}).sort(function(a,b){return b.rev-a.rev})});
}
/* a record moved to the other store takes its versions; a record deleted for good loses them */
function verMove(c,id,from,to){return verLoad(c,id).then(function(vs){return inChunks(vs.filter(function(v){return v._home===from}),function(v){
 var d=bare(v);return SH.raw.doc(verStore(to)+'/'+v.id).set(d).then(function(){return SH.raw.doc(verStore(from)+'/'+v.id).delete()})})})}
function verDrop(c,id){return verLoad(c,id).then(function(vs){return inChunks(vs,function(v){return SH.raw.doc(verStore(v._home)+'/'+v.id).delete().catch(function(e){writeFailed('Clearing old versions',e,true)})})})}
(function(){var orig=runOpsNow;runOpsNow=function(ops){var self=this,a=arguments;return orig.apply(self,a).then(function(log){
 try{var sets={};(ops||[]).forEach(function(op){var p=binPathParts(op.set);if(p&&verOn(p.c))sets[p.c+'/'+p.id]=p.home});
  (ops||[]).forEach(function(op){var p=binPathParts(op.del);var to=p&&sets[p.c+'/'+p.id];if(to&&to!==p.home)verMove(p.c,p.id,p.home,to).catch(function(){})})}catch(e){}
 return log})}})();
/* ---------- restore ---------- */
function verRestore(c,id,v,name){
 if(writeSrc()!=='you')return Promise.reject(IntegrityError('Only a person can restore a version.','trust'));
 var cur=recNow(c,id);if(!cur)return Promise.reject(new Error('It has been deleted. Restore it from the recycle bin first.'));
 var was=verClean(cur),data=bkTrust(verClean(v.data));delete data.rev;delete data.updatedAt;
 if(data.status==='official'&&cur.status!=='official'&&!data.verifiedAt)data.status='not checked';
 S.verRestoring=true;
 return withAct('Restore version '+v.rev,null,function(){return put(c,id,data)}).then(function(r){S.verRestoring=false;
  toastUndo('Restored version '+v.rev+(data.status!==v.data.status?'. Confirm it again to make it official':'')+'.',function(){delete was.rev;delete was.updatedAt;return withAct('Undo restore',null,function(){return put(c,id,was)}).then(function(){toast('Restore undone.')})});
  render();return r},function(e){S.verRestoring=false;throw e});
}
/* ---------- compare: changed words marked ---------- */
function verText(v){if(v==null||v==='')return '';return typeof v==='string'?v:JSON.stringify(v,null,1)}
function verWords(a,b){
 var x=a.split(/(\s+)/),y=b.split(/(\s+)/);if(x.length*y.length>2500000)return null;
 var n=x.length,m=y.length,L=[];for(var i=0;i<=n;i++)L.push(new Uint16Array(m+1));
 for(i=n-1;i>=0;i--)for(var j=m-1;j>=0;j--)L[i][j]=x[i]===y[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
 var l=[],r=[];i=0;j=0;
 while(i<n&&j<m){if(x[i]===y[j]){l.push(x[i]);r.push(y[j]);i++;j++}else if(L[i+1][j]>=L[i][j+1]){l.push(h('del',{class:'verdel',text:x[i]}));i++}else{r.push(h('ins',{class:'verins',text:y[j]}));j++}}
 for(;i<n;i++)l.push(h('del',{class:'verdel',text:x[i]}));for(;j<m;j++)r.push(h('ins',{class:'verins',text:y[j]}));
 return [l,r];
}
function verCell(a,b){var ta=verText(a),tb=verText(b);if(ta===tb)return [ta,tb];var w=verWords(ta,tb);
 return w||[h('del',{class:'verdel',text:ta}),h('ins',{class:'verins',text:tb})]}
function verHead(v,cur){return 'Version '+v.rev+(cur&&v.rev===cur.rev?' (current)':'')+' \u00b7 '+fmtWhen(v.at)+(v.by?' \u00b7 '+provWho(v.by):'')}
function verCompare(c,id,name,a,b,all){
 var cur=recNow(c,id),keys=verChanged(a.data,b.data,true).filter(function(k){return k!=='updatedAt'&&k!=='rev'});
 var every=verUnion(Object.keys(a.data||{}),Object.keys(b.data||{})).filter(function(k){return k!=='updatedAt'&&k!=='rev'}),rows=all?every:keys;
 modal('Compare: '+trunc(name,60),h('div',{class:'stack'},
  h('p',{class:'small mute',text:keys.length?keys.length+' field'+(keys.length===1?'':'s')+' differ. Removed words are struck through on the left, added words are marked on the right.':'These two versions hold the same values.'}),
  tbl(['Field',verHead(a,cur),verHead(b,cur)],rows.map(function(k){var cs=verCell(a.data[k],b.data[k]),ch=keys.indexOf(k)>=0;
   return h('tr',{class:ch?'verchg':null},td(h('span',{class:'mono',text:k})),h('td',{class:'vercell'},cs[0]),h('td',{class:'vercell'},cs[1]))})),
  h('div',{class:'frow'},btn('\u2190 All versions',function(){verPanel(c,id,name)}),btn(all?'Changed fields only':'Show all fields',function(){verCompare(c,id,name,a,b,!all)}),
   cur&&a.rev!==cur.rev?btn('Restore version '+a.rev,guard(function(){return verRestore(c,id,a,name).then(function(){dlg.close()})})):null)));
 dlg.classList.add('wide');
}
/* ---------- the list ---------- */
function verPanel(c,id,name){
 name=name||(typeof provLabel==='function'?provLabel({c:c,rid:id}):id);
 modal('Version history: '+trunc(name,60),h('p',{class:'mute',text:'Loading\u2026'}));dlg.classList.add('wide');
 return verLoad(c,id).then(function(vs){var cur=recNow(c,id),pick={};
  if(cur&&(!vs.length||vs[0].rev<(cur.rev||0)))vs.unshift({rev:cur.rev||0,at:cur.updatedAt,by:'',act:'Current',fields:[],data:verClean(cur)});
  vs.slice(0,2).forEach(function(v){pick[v.rev]=v});
  var go2=function(){var p=Object.keys(pick).map(function(r){return pick[r]}).sort(function(x,y){return x.rev-y.rev});if(p.length!==2)return toast('Pick two versions to compare.');verCompare(c,id,name,p[0],p[1],false)};
  modal('Version history: '+trunc(name,60),h('div',{class:'stack'},
   h('p',{class:'small mute',text:'The newest 50 versions are kept. Pick two to compare them side by side. Restore saves an older version as the newest one, so nothing is lost.'}),
   vs.length?h('ul',{class:'navl verlist'},vs.map(function(v){var cb=h('input',{type:'checkbox','aria-label':'Pick version '+v.rev});cb.checked=!!pick[v.rev];
    cb.addEventListener('change',function(){if(cb.checked)pick[v.rev]=v;else delete pick[v.rev]});
    return h('li',{class:'verrow'},cb,' ',h('b',{text:verHead(v,cur)}),h('span',{class:'small mute',text:' \u00b7 '+(v.act||'')+(v.src==='ai'?' (AI)':'')+((v.fields||[]).length?' \u00b7 '+v.fields.join(', '):'')}),' ',
     cur&&v.rev!==cur.rev?btn('Restore',function(){askConfirm('Restore version '+v.rev,'Restore version '+v.rev+' of "'+trunc(name,60)+'"? The current version stays in the history.','Restore',function(){return verRestore(c,id,v,name)})}):null)})):h('p',{class:'empty',text:'No earlier versions yet.'}),
   vs.length>1?h('div',{class:'frow'},btn('Compare picked',go2,'primary')):null));dlg.classList.add('wide')});
}
/* ---------- where it opens: the context menu and each History dialog ---------- */
var VER_KINDS={item:'items',note:'boardels',group:'boardels',link:'boardels',relation:'relations',page:'pages',container:'containers'};
ctxAction({id:'ver.open',group:'y',label:'Version history',when:function(t){return !!(VER_KINDS[t.kind]&&t.id&&recNow(VER_KINDS[t.kind],t.id))},run:function(t){return verPanel(VER_KINDS[t.kind],t.id)}});
(function(){var orig=provPanel;provPanel=function(c,id,name){var r=orig.apply(this,arguments);try{var st=dlg.querySelector('.dbox .stack');if(st&&verOn(c))st.append(h('div',{class:'frow'},btn('Version history',function(){verPanel(c,id,name)})))}catch(e){}return r}})();
/* test hook: only when the test runtime (tests/mock.js) is loaded */
if(window.__calls&&window.__store)window.__ver={VER:VER,BIN:BIN,runOps:function(o,l){return runOps(o,l)},undoOps:function(l){return undoOps(l)},pPath:pPath};
