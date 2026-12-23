function boardJson(){
 return JSON.stringify({topic:T.name,scope:T.w5||{},asOf:T.asOf||'',
  items:I.map(function(i){return Object.assign({ref:i.ref,kind:i.kind,name:i.name,code:i.code,aka:akaList(i.aka),definition:i.definition||'',owner:i.owner,version:i.version,asOf:i.asOf,status:i.status,impact:i.impact,mySuggestion:!!i.own,key:!!i.key,sourceLink:i.url||'',note:i.note||'',feedback:fbSummary(i.id),disputed:disputed(i.id)},validOut(i))}),
  relationships:R.map(function(r){var a=itemById(r.from),b=itemById(r.to);return Object.assign({from:a?a.name:'?',label:r.label,strength:r.strength||'',to:b?b.name:'?',status:r.status,why:r.why||'',source:r.sourceUrl||'',madeBy:whoMade(r),reads:linkWords(r)},validOut(r))}),linkRule:LINK_RULE,
  openQuestions:openQs().map(function(q){return q.text}),
  findings:Q.filter(function(q){return q.state==='answered'}).map(function(q){return {question:q.text,finding:(q.result||{}).finding,status:q.fstatus}}),board:boardState(),comments:CM.filter(function(x){return !x.talk}).map(function(x){var it=itemById(x.target),n=EL.find(function(e){return e.id===x.target}),c=cById(x.target);return {on:it?it.name:(n?(n.type==='group'?'group '+n.label:'note '+n.id):(c?'section '+c.name:'?')),by:x.by==='claude'?'Claude':whoName(x.uid),text:x.text}})});
}
/* The reviews being read now, by workspace: {busy, fail}. The Check page shows it, and the person carries on meanwhile. */
var REVIEWING={};
function runReview(){
 var tid=T.id;if((REVIEWING[tid]||{}).busy)return Promise.resolve();
 /* what this review covers: the records as they are now, before the reviewer starts to read */
 var saw=sawPack(sawNow());
 var floor=['Implied order: arrows or numbers that suggest a sequence the source does not define.','Versions: every document and revision is current; drafts are still drafts.','Mappings: each is labelled official or my link; unofficial ones are not presented as official.','Claims written from memory: verify against the owner\'s source or mark not checked.','Consistency: the same fact reads the same everywhere.','Plain English and executive level; the subject\'s own vocabulary.'];
 var p='You are a hostile reviewer who has not seen this work being produced. Attack this research workspace.\nMinimum floor (raise anything else you see too):\n- '+floor.join('\n- ')+'\n'+((T.reviewers||[]).map(function(x){return 'Review as if '+x+' will read it.'}).join('\n'))+'\nEvery finding needs a concrete, falsifiable test: quote the two lines that contradict, name the items that still say the old word, show the arithmetic. If you cannot write a test, mark kind "opinion". Do not invent problems to fill space: a false finding costs more than a missed one.\n'+REVIEW_READS+'\nBoard JSON:\n'+reviewJson()+sayBrief()+'\nReturn ONLY JSON: {"summary":"one sentence","findings":[{"severity":"High|Medium|Low","where":"item or relationship","claim":"","test":"","kind":"finding|opinion"}]}';
 REVIEWING[tid]={busy:true};render();
 return ask(p,{modelTier:'complex',cache:false}).then(function(r){
  var d=r.data||{};var fs=arr(d.findings).slice(0,20).map(function(f){return {severity:['High','Medium','Low'].indexOf(str(f&&f.severity))>=0?f.severity:'Medium',where:str(f&&f.where),claim:str(f&&f.claim),test:str(f&&f.test),kind:f&&f.kind==='opinion'||!str(f&&f.test)?'opinion':'finding',state:'open'}}).filter(function(f){return f.claim});
  return put('reviews',uid(),{topic:tid,ts:now(),saw:saw,findings:fs,summary:str(d.summary)||(r.data?'':'The reviewer answer could not be read as findings.')}).then(function(){return patch('topics',tid,{reviewedOn:today()})}).then(function(){delete REVIEWING[tid];toast(fs.length?'The challenge found '+fs.length+' thing'+(fs.length===1?'':'s')+' to answer.':'The challenge found nothing.');render()});
 }).catch(function(e){REVIEWING[tid]={fail:(e&&e.message)||'The challenge failed.'};handleErr(e);render()});
}
/* a review finding's choices. The review is read again when one is picked, as others may have changed since it was drawn */
function reviewState(rv,i,st,plan){var cur=RV.find(function(x){return x.id===rv.id})||rv;return patch('reviews',rv.id,{findings:arr(cur.findings).map(function(x,j){return j===i?Object.assign({},x,{state:st,plan:plan||''}):x})})}
function reviewActs(rv,f,i){return [
 {label:'Add to Plan',cls:'primary',run:function(){var id=uid();return put('plans',id,{topic:T.id,pri:f.severity,action:'Fix: '+trunc(f.claim,140),why:'Review finding. Test: '+trunc(f.test||'none',140),where:f.where||'',when:'Next update',status:'Open',note:'',createdAt:now()}).then(function(){return reviewState(rv,i,'planned',id)})}},
 {label:'Does not hold',run:function(){return reviewState(rv,i,'dismissed')}}]}

var PRI={High:0,Medium:1,Low:2};
