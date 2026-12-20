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
 /* filling in a default (the topic or page picked when none was named) is not a move of yours */
 var was=(S.hashed||'').split('-'),now_=want.split('-'),gone=was.filter(function(x){return now_.indexOf(x)<0}),added=now_.filter(function(x){return was.indexOf(x)<0});
 var auto=S.fromHash||!S.hashed||(!gone.length&&added.every(function(x){return /^[tp]/.test(x)}));
 S.hashed=want;S.ownHash=want;
 if(auto){try{history.replaceState(null,'','#'+want)}catch(e){location.replace('#'+want)}}else location.hash=want;
}
function render(){if(S.raf)return;S.raf=requestAnimationFrame(function(){S.raf=0;draw()})}
function pick(){
 var list=S.topics;
 if(S.wantTopic&&list.some(function(t){return t.id===S.wantTopic})){S.topicId=S.wantTopic;S.wantTopic='';save()}
 if(S.topicId&&!list.some(function(t){return t.id===S.topicId}))S.topicId=null;
 if(!S.topicId&&list.length){var sv='';try{sv=localStorage.getItem('rb.topic')||''}catch(e){}S.topicId=list.some(function(t){return t.id===sv})?sv:list.slice().sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0)})[0].id}
 T=list.find(function(t){return t.id===S.topicId})||null;applyTopicModel(T);
 function mine(a){return a.filter(function(o){return T&&o.topic===T.id})}
 I=mine(S.items);R=mine(S.rels);Q=mine(S.qs);P=mine(S.plans);SR=mine(S.srcs);RV=mine(S.revs);EL=mine(S.els);LY=mine(S.lay);PG=mine(S.pgs);CN=mine(S.cns);CM=mine(S.cms);
 applyWsSettings();
}
function draw(){
 if(S.dragging)return;
 pick();
 if(Object.keys(S.loaded).length>=Object.keys(COLL).length)trackChanges();
 var sig=S.topics.map(function(t){return t.id+t.name}).join('|')+'|'+S.topicId;
 if(sig!==S.hsig){S.hsig=sig;var sel=$('#topicSel');sel.replaceChildren.apply(sel,S.topics.slice().sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0)}).map(function(t){return h('option',{value:t.id,text:t.name})}));sel.value=S.topicId||'';sel.disabled=!S.topics.length}
 var fails=T?checks().filter(function(c){return c.block&&!c.ok}).length:0,oq=T?openQs().length:0;
 var labels={overview:'Overview',nav:'Navigator',map:'Board',pages:'Pages',containers:'Containers',data:'Master data',feeds:'Data sources',research:'Research',claude:'Ask Claude',review:'Review',outputs:'Outputs',plan:'.Plan',decisions:'Decisions',rules:'.Rules',how:'How it works',settings:'Settings',docs:'App docs',search:'Search'};
 var tabs=$('#tabs');tabs.replaceChildren.apply(tabs,VIEWNAMES.map(function(v){
  var b=v==='research'&&oq?h('span',{class:'bd',text:oq}):(v==='review'&&fails?h('span',{class:'bd red',text:fails}):(v==='plan'&&P.length?h('span',{class:'bd',text:P.length}):null));
  return h('a',{href:'#'+v,'aria-current':S.view===v?'page':null},labels[v],b)}));
 var ban=$('#banner'),notes=[];
 if(S.dbNull)notes.push(S.noUser?'Your private storage needs you signed in to Claude. Sign in and reopen.':'Storage is not available in this view, so nothing can be saved. Sign in to Claude and reopen.');
 else if(S.slow)notes.push('Your data may be out of date: the store has not answered yet.');
 ban.replaceChildren.apply(ban,notes.map(function(n){return h('div',{class:'banner',text:n,style:'margin-bottom:12px'})}));
 shareBanner(ban);shareLabel();
 var ae=document.activeElement;
 beat();var hn=$('#hereNow');if(hn){var hp=hereNow();hn.textContent=hp.length?'Here now: '+hp.map(function(p){return S.names[p.id]||'Someone'}).join(', '):''}
 if(S.view==='claude'&&ae&&ae.id==='chatIn')return;
 if(S.view==='nav'&&ae&&ae.id==='navq')return;
 if(S.view==='search'&&ae&&ae.id==='srchq')return;
 if(ae&&ae.id==='sideq'&&S.view!=='map'&&S.view!=='pages'){drawSide();return}
 var y=window.scrollY,root=$('#view');root.replaceChildren(VIEWS[S.view]());window.scrollTo(0,y);
 document.title='ThoughtKnot';drawSide();
 if(S.loaded.topics)syncHash();S.fromHash=false;
}
$('#topicSel').addEventListener('change',function(e){S.topicId=e.target.value;S.focus='';S.sel='';S.page='';save();render()});
$('#newTopic').addEventListener('click',newTopic);
window.addEventListener('hashchange',function(){if((location.hash||'').slice(1)===S.ownHash){S.ownHash='';return}S.ownHash='';readHash();S.fromHash=true;S.focus='';if(dlg.open)dlg.close();render();window.scrollTo(0,0)});
dlg.addEventListener('close',function(){render()});

function start(prev){
 var fv=location.hash?'':firstView();
 if(fv)S.view=fv;else if(prev&&prev.view&&VIEWNAMES.indexOf(prev.view)>=0&&!location.hash)S.view=prev.view;else readHash();
 if(prev&&prev.topicId)S.topicId=prev.topicId;
 draw();
 var C=window.claude;
 if(!C||!C.use){S.dbNull=true;draw();return}
 C.use('db').then(function(db){
  if(!db){S.dbNull=true;draw();return}
  return startStores(db).then(function(){recoverJournals();startSettings();return startPeople()});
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
