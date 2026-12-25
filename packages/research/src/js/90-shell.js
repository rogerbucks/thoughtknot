/* ---------- shell ---------- */
function save(){try{localStorage.setItem('rb.topic',S.topicId||'')}catch(e){}}
/* ---------- routing (stream A): the hash records where you are, so browser Back and Forward work.
 Form: view[-t<topic>][-p<page>][-s<selected>], e.g. #pages-tab12-pcd34-sef56. Plain letters, digits
 and hyphens only, as Claude artifacts pass on nothing else. Old links such as #map still work. */
function go(v){S.view=VIEWNAMES.indexOf(v)>=0?v:'overview';S.focus='';S.fc='';draw();window.scrollTo(0,0)}
function hashId(x){return typeof x==='string'&&/^[A-Za-z0-9]+$/.test(x)}
function stateHash(){var v=S.view,p=[v];if(hashId(S.topicId))p.push('t'+S.topicId);if(v==='pages'&&hashId(S.page))p.push('p'+S.page);if(v==='pages'&&hashId(S.fc))p.push('f'+S.fc);if((v==='map'||v==='pages')&&hashId(S.sel))p.push('s'+S.sel);return p.join('-')}
function readHash(){
 var parts=(location.hash||'').slice(1).split('-'),v=parts[0],t='',pg='',sl='',fc='';
 S.view=VIEWNAMES.indexOf(v)>=0?v:'overview';
 parts.slice(1).forEach(function(x){var k=x.charAt(0),val=x.slice(1);if(!hashId(val))return;if(k==='t')t=val;else if(k==='p')pg=val;else if(k==='s')sl=val;else if(k==='f')fc=val});
 if(t&&t!==S.topicId){S.wantTopic=t;if(S.topics.some(function(x){return x.id===t})){S.topicId=t;save()}}
 if(pg)S.page=pg;
 S.sel=sl;S.fc=fc;S.hashed=location.hash.slice(1);
}
/* after every draw: a change you made adds a history entry; one that came from the address
 (Back, Forward, a tab link) or from start-up only rewrites the current entry */
function syncHash(){
 var want=stateHash(),cur=(location.hash||'').slice(1);if(want===cur)return;
 /* the address moved and its event is still on the way: a draw in between must not put the old one back */
 if(S.hashed&&cur&&cur!==S.hashed)return;
 /* filling in a default (the topic or page picked when none was named) is not a move of yours */
 var was=(S.hashed||'').split('-'),now_=want.split('-'),gone=was.filter(function(x){return now_.indexOf(x)<0}),added=now_.filter(function(x){return was.indexOf(x)<0});
 var auto=S.fromHash||!S.hashed||(!gone.length&&added.every(function(x){return /^[tp]/.test(x)}));
 S.hashed=want;S.ownHash=want;
 if(auto){try{history.replaceState(null,'','#'+want)}catch(e){location.replace('#'+want)}}else location.hash=want;
}
/* a box opened after the redraw was queued keeps it waiting too (edWaits, 21t) */
function render(){if(S.raf)return;S.raf=requestAnimationFrame(function(){S.raf=0;if(!edWaits())draw()})}
function pick(){
 var list=S.topics;
 if(S.wantTopic&&list.some(function(t){return t.id===S.wantTopic})){S.topicId=S.wantTopic;S.wantTopic='';save()}
 if(S.topicId&&!list.some(function(t){return t.id===S.topicId}))S.topicId=null;
 if(!S.topicId&&list.length){var sv='';try{sv=localStorage.getItem('rb.topic')||''}catch(e){}S.topicId=list.some(function(t){return t.id===sv})?sv:list.slice().sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0)})[0].id}
 T=list.find(function(t){return t.id===S.topicId})||null;applyTopicModel(T);
 wsLists(T&&T.id);
 applyWsSettings();
}
function draw(){
 if(S.dragging){S.missed=true;return}
 pick();
 if(Object.keys(S.loaded).length>=Object.keys(COLL).length)trackChanges();
 var sig=S.topics.map(function(t){return t.id+t.name}).join('|')+'|'+S.topicId;
 if(sig!==S.hsig){S.hsig=sig;var sel=$('#topicSel');sel.replaceChildren.apply(sel,S.topics.slice().sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0)}).map(function(t){return h('option',{value:t.id,text:t.name})}));sel.value=S.topicId||'';sel.disabled=!S.topics.length}
 freshTimer();
 var fails=gateCount(),oq=T?openQs().length:0;
  var tabs=$('#tabs');tabs.replaceChildren.apply(tabs,VIEWNAMES.filter(function(v){return v!=='home'}).map(function(v){
  var b=v==='research'&&oq?h('span',{class:'bd',text:oq}):(v==='review'&&fails?h('span',{class:'bd red',text:fails}):(v==='plan'&&P.length?h('span',{class:'bd',text:P.length}):viewBadge(v)));
  return h('a',{href:'#'+v,'aria-current':S.view===v?'page':null},viewLabel(v),b)}));
 var ban=$('#banner'),notes=[];
 if(S.dbNull)notes.push(S.noStart?startNote():'Storage is not available in this view, so nothing can be saved. Sign in to Claude and reopen.');
 else if(storeNote())notes.push(storeNote());
 if(!S.dbNull&&stillNote())notes.push(stillNote());
 if(T&&T.locked)notes.push('This workspace is locked. Unlock it from the File menu, under Workspace Keys. Until then nothing in it can be read or changed.');
 ban.replaceChildren.apply(ban,notes.map(function(n){return h('div',{class:'banner',text:n,style:'margin-bottom:12px'})}));
 if(S.dbNull&&S.noStart&&S.noStart.step==='user')ban.append(h('button',{class:'btn small primary',type:'button',style:'margin-bottom:12px;min-height:44px',onclick:openStores,text:'Try again'}));
 shareBanner(ban);shareLabel();
 var ae=document.activeElement;
 beat();var hn=$('#hereNow');if(hn){var hp=hereNow();hn.textContent=hp.length?'Here now: '+hp.map(function(p){return S.names[p.id]||'Someone'}).join(', '):''}
 if(S.view==='claude'&&ae&&ae.id==='chatIn')return;
 if(S.view==='nav'&&ae&&ae.id==='navq')return;
 if(S.view==='search'&&ae&&ae.id==='srchq')return;
 if(ae&&ae.id==='sideq'&&S.view!=='map'&&S.view!=='pages'){drawSide();return}
 if(grKeep())return;
 var y=window.scrollY,root=$('#view');root.replaceChildren(VIEWS[S.view]());window.scrollTo(0,y);
 document.title='ThoughtKnot';drawSide();
 if(S.loaded.topics)syncHash();S.fromHash=false;
}
$('#topicSel').addEventListener('change',function(e){S.topicId=e.target.value;S.focus='';S.sel='';S.page='';save();render()});
$('#newTopic').addEventListener('click',newTopic);
window.addEventListener('hashchange',function(){if((location.hash||'').slice(1)===S.ownHash){S.ownHash='';return}S.ownHash='';readHash();S.fromHash=true;S.focus='';if(dlg.open)dlg.close();render();window.scrollTo(0,0)});
dlg.addEventListener('close',function(){render()});

/* what the person can do, and the reason in brackets, so a screenshot says what failed */
function startNote(){var n=S.noStart;
 return n.step==='user'?'Claude has not told ThoughtKnot who you are, so your private storage is not open. Your saved work is not touched. Press Try again. If that does not help, close the Claude app fully and open it again. ('+n.why+')'
  :'Your private storage could not be opened. Your saved work is not touched. Close ThoughtKnot and open it again. ('+n.why+')'}
/* the rest starts only once, after your storage opened: a second press while one try is running does nothing */
function openStores(){
 if(S.opening||S.db)return Promise.resolve();S.opening=true;
 return startStores(S.rawDb).then(function(ok){S.opening=false;if(!ok)return;render();recoverJournals();startSettings();return startPeople()});
}
function start(prev){
 var back=!location.hash&&prev&&VIEWNAMES.indexOf(prev.view)>=0,fv=location.hash||back?'':firstView();
 if(back)S.view=prev.view;else if(fv)S.view=fv;else readHash();
 if(prev&&prev.topicId)S.topicId=prev.topicId;
 draw();
 var C=window.claude;
 if(!C||!C.use){S.dbNull=true;draw();return}
 C.use('db').then(function(db){
  if(!db){S.dbNull=true;draw();return}
  S.rawDb=db;return openStores();
 }).catch(function(){S.dbNull=true;draw()});
 C.use('sample').then(function(sm){
  S.sample=sm?aiSample(sm):null;
  if(sm&&sm.limits){return Promise.resolve(sm.limits()).then(function(l){S.limits=l||{}},function(){S.limits={}})}
 }).then(render,render);
}
var hot=window.claude&&window.claude.hot;
if(hot&&hot.snapshot)hot.snapshot(function(){return {view:S.view,topicId:S.topicId}});
if(hot&&hot.ready)hot.ready(start);else start((hot&&hot.data)||{});
})();
