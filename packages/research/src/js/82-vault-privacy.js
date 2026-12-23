/* ---------- content from Obsidian stays inside (spec/19) ----------
 The owner's rule: content from an Obsidian vault is never shared outside without the owner's say-so. Public
 information has no such limit. An item is "from Obsidian" when a data source imported it from a vault, or a vault
 read changed it. It keeps that mark (item.obsidian, its provenance). It is held back from every route out: the
 shared store, the shared copy, Export, Send to an app and Copy report. Only the app owner's own click clears it. */
function vpFrom(i){return !!(i&&((i.obsidian&&i.obsidian.at)||(i.ext&&/^obsidian:/.test(String(i.ext.ref||'')))))}
function vpHeld(i){return vpFrom(i)&&!(i.obsidian&&i.obsidian.shareOk)}
function vpHeldIds(){var o={};(S.items||[]).forEach(function(i){if(vpHeld(i))o[i.id]=1});return o}
/* a record is held when it is a held item, or a link, note or comment that points at one */
function vpHeldRec(c,o,ids){if(c==='items')return !!ids[o.id];
 return !!(ids[o.from]||ids[o.to]||ids[o.itemId]||ids[o.target]||(o.itemIds||[]).some(function(x){return ids[x]}))}
/* runs fn with what is held out of view: items, notes, their links, and the sources their notes named. So whatever fn builds cannot carry them */
function vpWithout(fn,self,args){var ids=vpHeldIds(),E2=EL.filter(function(e){return !vpHeldRec('boardels',e,ids)});if(!Object.keys(ids).length&&E2.length===EL.length)return fn.apply(self,args);
 var urls={};I.forEach(function(i){if(ids[i.id]&&i.url)urls[i.url]=1});
 var keepI=I,keepR=R,keepS=SR,keepE=EL;EL=E2;I=I.filter(function(i){return !ids[i.id]});R=R.filter(function(r){return !ids[r.from]&&!ids[r.to]});SR=SR.filter(function(x){return !urls[x.url]});
 try{return fn.apply(self,args)}finally{I=keepI;R=keepR;SR=keepS;EL=keepE}}
function vpLeft(){var ids=vpHeldIds(),n=I.filter(vpHeld).length,m=EL.filter(function(e){return vpHeldRec('boardels',e,ids)}).length,say=[n?n+' item'+(n===1?'':'s'):'',m?m+' note'+(m===1?'':'s'):''].filter(Boolean).join(' and ');return say?say+' from Obsidian left out: not cleared for sharing.':''}
/* Export, Send to an app, the share sheet and Copy report all build from these */
var vpBlocks=xBlocks;
xBlocks=function(){var B=vpWithout(vpBlocks,this,arguments),m=vpLeft();if(m&&Array.isArray(B))B=B.concat([{p:m}]);return B};
var vpReport=showReport;
showReport=function(){var m=vpLeft();var r=vpWithout(vpReport,this,arguments);if(m)toast(m);return r};
/* the shared store: held records stay private */
var vpMove=move;
move=function(list,to){if(to!=='s')return vpMove.apply(this,arguments);var ids=vpHeldIds(),kept=0;
 var out=list.filter(function(x){var h=vpHeldRec(x.c,x.o,ids);if(h)kept++;return !h});
 return vpMove.call(this,out,to).then(function(r){if(kept)toast(kept+' record'+(kept===1?'':'s')+' from Obsidian kept private: not cleared for sharing.');return r})};
/* the shared copy for named people is sent from topicDocs */
var vpSend=sendToInstance,vpDocs=topicDocs,vpSending=false;
topicDocs=function(){var all=vpDocs.apply(this,arguments);if(!vpSending)return all;var ids=vpHeldIds();return all.filter(function(x){return !vpHeldRec(x.c,x.o,ids)})};
sendToInstance=function(){vpSending=true;try{return vpSend.apply(this,arguments)}finally{vpSending=false}};
/* clearing: the app owner's own click only; a tool, a sync or anyone else is refused */
function vpClearCheck(c,id,o){if(c!=='items'||!o||!o.obsidian||!o.obsidian.shareOk)return;var ex=recNow('items',id);
 if(ex&&ex.obsidian&&ex.obsidian.shareOk)return;
 if(!byPerson()||!SH.owner)throw IntegrityError('Only the app owner can clear content from Obsidian for sharing.','trust')}
/* writing for an audience is publishable only when none of the facts it was built from is held */
function vpOutHeld(o){var ids=vpHeldIds(),n=0;Object.keys((o&&o.builtFrom&&o.builtFrom.items)||{}).forEach(function(id){if(ids[id])n++});return n}
function vpOutMsg(n){return 'Kept internal: it uses '+n+' item'+(n===1?'':'s')+' from Obsidian not cleared for sharing.'}
/* A write that would mark such writing publishable stores it as internal instead. The guard gets the data that is
 about to be saved, so changing it here changes what is stored. */
function vpOutFix(w){var o=w.data;if(w.c!=='outputs'||!o||o.publishable!==true)return;
 var n=vpOutHeld(w.kind==='put'?o:Object.assign({},recNow('outputs',w.id)||{},o));if(!n)return;
 toast(vpOutMsg(n));o.publishable=false}
gw.guard(function(w){vpClearCheck(w.c,w.id,w.data);vpOutFix(w)});
/* each output shows whether it may go outside, and Copy is held while it uses held content */
var vpOutputs=VIEWS.outputs;
VIEWS.outputs=function(){var root=vpOutputs.apply(this,arguments);if(!T||!root||!root.querySelectorAll)return root;
 root.querySelectorAll('.card.out[data-id]').forEach(function(card){var id=card.getAttribute('data-id'),o=outsHere().filter(function(x){return x.id===id})[0];if(!o)return;
  var n=vpOutHeld(o),row=card.querySelector('.row');
  if(row)row.append(n?h('span',{class:'pill neu',title:vpOutMsg(n),text:'internal: from Obsidian'}):h('span',{class:o.publishable?'pill ok':'pill neu',text:o.publishable?'publishable':'internal'}));
  if(!n)return;card.querySelectorAll('.acts button').forEach(function(b){if(b.textContent==='Copy')b.replaceWith(btn('Copy',function(){toast(vpOutMsg(n)+' Clear it under Data sources first.')}))})});
 return root};
function vpClear(list){if(!SH.owner)return Promise.reject(new Error('Only the app owner can clear content from Obsidian for sharing.'));
 var ops=list.map(function(i){return opUpd('items',i,{obsidian:Object.assign({at:i.obsidian&&i.obsidian.at||now(),fields:[]},i.obsidian||{},{shareOk:{by:S.me,at:now()}})})});
 return opsRun(ops,'Cleared '+list.length+' from Obsidian for sharing')}
function vpSection(){var held=I.filter(function(i){return i.topic===T.id&&vpHeld(i)});
 return sec('From Obsidian: kept inside',h('p',{class:'sowhat',text:'What came from your vault is never shared, exported or copied out until you clear it. Public information you add yourself has no such limit.'}),
  held.length?h('div',null,tbl(['Item','Came in',''],held.map(function(i){var o=i.obsidian||{};return h('tr',{'data-id':i.id},td(ctxItem(i)),
   td(o.at?'Vault read, '+new Date(o.at).toLocaleDateString()+((o.fields||[]).length?': '+o.fields.join(', '):''):'Imported from a vault'),
   td(SH.owner?h('div',{class:'acts'},btn('Allow sharing',guard(function(){return vpClear([i])})),talkBtn(function(){return {key:'share'+i.id,title:'Allow sharing of '+i.name+'?',items:[i],held:true,choices:[{label:'Allow sharing',run:guard(function(){return vpClear([i])})},{label:'Keep it inside',run:function(){}}]}})):h('span',{class:'small mute',text:'Only the owner can clear it'})))})),
   SH.owner&&held.length>1?h('div',{class:'row'},btn('Allow sharing for all '+held.length,guard(function(){return vpClear(held)}))):null):h('p',{class:'empty',text:'Nothing from Obsidian is held back here.'}))}
var vpFeeds=VIEWS.feeds;
VIEWS.feeds=function(){var root=vpFeeds.apply(this,arguments);if(T&&root&&root.append)root.append(vpSection());return root};
