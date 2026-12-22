/* ---------- theses and assumptions (spec/27) ----------
 A thesis is a statement the research sets out to prove or disprove. An assumption is taken as true so
 the work can go on, until someone checks it. Both are items, so they sit on boards and in tables.
 Each has a confidence level (conf). A claim "rests on" other claims or items. Its working confidence
 is never higher than the weakest thing under it. When a foundation breaks, everything above it is shaken.
 Only a person settles a claim (proved, disproved, inconclusive, confirmed, broken). Claude may only
 propose a verdict (verdict.proposal); the save check refuses anything more (spec/12 integrity rule 5). */
var CLAIM_KINDS=[['thesis','Theses','H','A statement the research sets out to prove or disprove.'],
 ['assumption','Assumptions','A','Something taken as true so the work can go on, until it is checked.']];
var CLAIM_VERBS={'rests on':{inverse:'supports',meaning:'The first holds only if the second holds.'},
 'supports':{inverse:'rests on',meaning:'Reverse of "rests on".'},
 'contradicts':{inverse:'contradicts',meaning:'Both cannot be true at once.'}};
var CONF=[['certain','Certain',4],['high','High',3],['medium','Medium',2],['low','Low',1],['guess','A guess',0]];
var VERDICTS={thesis:[['open','Open'],['testing','Being tested'],['proved','Proved'],['disproved','Disproved'],['inconclusive','Inconclusive']],
 assumption:[['held','Held'],['confirmed','Confirmed true'],['broken','Broken']]};
var SETTLED=['proved','disproved','inconclusive','confirmed','broken'],FALSE_STATES=['disproved','broken'],TRUE_STATES=['proved','confirmed'];
function isClaim(i){return !!i&&(i.kind==='thesis'||i.kind==='assumption')}
function claims(kind){return I.filter(function(i){return kind?i.kind===kind:isClaim(i)})}
function confOf(id){return CONF.filter(function(c){return c[0]===id})[0]||null}
function confName(n){var c=CONF.filter(function(x){return x[2]===n})[0];return n<0?'Broken ground':(c?c[1]:'Unknown')}
function vState(i){var v=i&&i.verdict;return v&&v.state?v.state:(i&&i.kind==='assumption'?'held':'open')}
function vName(i){var s=vState(i),l=(VERDICTS[i.kind]||[]).filter(function(x){return x[0]===s})[0];return l?l[1]:s}
function settled(i){return SETTLED.indexOf(vState(i))>=0}
/* a claim's own level: a person's verdict wins, then its stated confidence; any other item counts as a fact */
function ownLevel(i){
 if(!i)return 2;if(isClaim(i)){var s=vState(i);if(TRUE_STATES.indexOf(s)>=0)return 4;if(FALSE_STATES.indexOf(s)>=0)return -1;var c=confOf(i.conf&&i.conf.level);return c?c[2]:2}
 return i.status==='official'?4:2}
function relsOf(id,verb){var v=verb||'rests on';return R.filter(function(r){return r.from===id&&String(r.label||'').toLowerCase()===v}).map(function(r){return r.to}).concat(
 v==='rests on'?R.filter(function(r){return r.to===id&&String(r.label||'').toLowerCase()==='supports'}).map(function(r){return r.from}):[])}
function foundations(id){var seen={};return relsOf(id).filter(function(x){if(seen[x]||!itemById(x))return false;seen[x]=1;return true})}
/* working confidence: the weakest link under it, with the path that breaks it (cycles count once) */
function effLevel(id,memo,stack){memo=memo||{};stack=stack||[];if(memo[id])return memo[id];var i=itemById(id),own=ownLevel(i),out={level:own,weak:'',broken:''};
 if(stack.indexOf(id)>=0)return {level:own,weak:'',broken:''};
 if(isClaim(i)&&settled(i)){memo[id]=out;return out}
 foundations(id).forEach(function(f){var e=effLevel(f,memo,stack.concat([id]));
  if(e.level<0&&!out.broken)out.broken=e.broken||f;
  if(e.level<out.level){out.level=e.level;out.weak=f}});
 memo[id]=out;return out}
function shaken(){var m={};return claims().filter(function(c){return !settled(c)&&effLevel(c.id,m).broken})}
function overconfident(){var m={};return claims().filter(function(c){if(settled(c))return false;var e=effLevel(c.id,m);return e.level>=0&&ownLevel(c)>e.level})}
function unbacked(){return claims().filter(function(c){return !settled(c)&&ownLevel(c)>=3&&!foundations(c.id).length&&!str(c.conf&&c.conf.why).trim()})}
/* claims that rest on a claim a person settled as false */
function restingOnFalse(){var m={};return claims().filter(function(c){return foundations(c.id).some(function(f){var x=itemById(f);return isClaim(x)&&FALSE_STATES.indexOf(vState(x))>=0})&&!settled(c)})}
function clashes(){var out=[];R.forEach(function(r){if(String(r.label||'').toLowerCase()!=='contradicts')return;var a=itemById(r.from),b=itemById(r.to);
 if(a&&b&&ownLevel(a)>=3&&ownLevel(b)>=3)out.push([a,b])});return out}
/* ---------- kinds and verbs come into the workspace on first use ---------- */
function hasClaimKinds(){var ids=kindIds();return CLAIM_KINDS.every(function(k){return ids.indexOf(k[0])>=0})&&!!VERB_MODEL['rests on']}
function ensureClaimKinds(){if(hasClaimKinds())return Promise.resolve();var m=topicModel(T),ks=m.kinds.slice(),vs=m.verbs.slice();
 CLAIM_KINDS.forEach(function(k){if(!ks.some(function(x){return x&&x.id===k[0]}))ks.push({id:k[0],label:k[1],prefix:k[2],meaning:k[3]})});
 ['rests on','contradicts'].forEach(function(v){if(!vs.some(function(x){return x&&x.verb===v}))vs.push({verb:v,inverse:CLAIM_VERBS[v].inverse,meaning:CLAIM_VERBS[v].meaning})});
 return saveTopicModel({kinds:ks,verbs:vs,fields:m.fields}).then(function(){T.model=Object.assign({},T.model||{},{kinds:ks,verbs:vs});applyTopicModel(T)})}
function nextRefOf(kind){var k=KINDS.filter(function(y){return y[0]===kind})[0],pre=k?k[2]:kind.charAt(0).toUpperCase();
 return pre+(I.filter(function(i){return i.kind===kind}).reduce(function(m,i){return Math.max(m,parseInt(String(i.ref).slice(1),10)||0)},0)+1)}
function claimRec(kind,text,level,why,by,note){return {topic:T.id,kind:kind,ref:nextRefOf(kind),name:trunc(str(text).trim(),300),code:'',owner:'',version:'',asOf:'',url:'',impact:'Medium',status:'not checked',key:false,own:by!=='claude',
 note:str(note),conf:{level:confOf(level)?level:'medium',why:str(why).slice(0,600),by:by||'you',at:now()},verdict:{state:kind==='thesis'?'open':'held',by:by||'you',at:now()},createdAt:now()}}
/* one change: the claim and its "rests on" links, with Undo */
function addClaim(kind,text,level,why,by,on,note){
 if(!T)return Promise.reject(new Error('Open a workspace first.'));if(!str(text).trim())return Promise.reject(new Error('Say what the '+kind+' is.'));
 return ensureClaimKinds().then(function(){var id=uid(),rec=claimRec(kind,text,level,why,by,note),ops=[opNew('items',T.id,id,rec)];
  (on||[]).forEach(function(f){if(f&&f!==id)ops.push(opNew('relations',T.id,uid(),{topic:T.id,from:id,to:f,label:'rests on',status:'my link',by:by||'you',why:'',createdAt:now()}))});
  return opsRun(ops,'Added a '+kind).then(function(){return id})})}
function setConf(c,level,why){var cf={level:level,why:str(why==null?(c.conf&&c.conf.why):why).slice(0,600),by:writeSrc()==='you'?'you':'claude',at:now()};return patch('items',c.id,{conf:cf}).then(function(){c.conf=cf})}
function settle(c,state,why,evidence){var v={state:state,why:str(why).slice(0,600),evidence:str(evidence).slice(0,600),by:'you',at:now()};
 if(SETTLED.indexOf(state)>=0){v.checkedBy=S.me||'';v.checkedAt=today()}
 var before=c.verdict||null;return patch('items',c.id,{verdict:v}).then(function(){if(typeof toastUndo==='function')toastUndo(c.name+': '+vName(Object.assign({},c,{verdict:v}))+'.',function(){return patch('items',c.id,{verdict:before})})})}
function addFoundation(c,fid){if(!fid||fid===c.id)return Promise.reject(new Error('Pick something else for it to rest on.'));if(foundations(c.id).indexOf(fid)>=0)return Promise.reject(new Error('It already rests on that.'));
 if(isUnder(fid,c.id))return Promise.reject(new Error('That already rests on this one, so the two would hold each other up.'));
 return ensureClaimKinds().then(function(){return put('relations',uid(),{topic:T.id,from:c.id,to:fid,label:'rests on',status:'my link',by:writeSrc()==='you'?'you':'claude',why:'',createdAt:now()})})}
function isUnder(id,top){var seen={},st=[id];while(st.length){var x=st.pop();if(x===top)return true;if(seen[x])continue;seen[x]=1;foundations(x).forEach(function(f){st.push(f)})}return false}
/* ---------- integrity: only a person settles a claim ---------- */
function claimCheck(c,id,o){if(c!=='items'||!o||!('verdict' in o)||o.verdict==null)return;var v=o.verdict;
 if(typeof v!=='object'||Array.isArray(v))throw IntegrityError('A verdict must be an object.');
 if(writeSrc()==='you')return;var old=recNow('items',id),os=old&&old.verdict&&old.verdict.state;
 if(SETTLED.indexOf(v.state)>=0&&v.state!==os)throw IntegrityError('Only a person can settle a thesis or assumption.','trust')}
(function(){var gw=guardWrite;guardWrite=function(c,id,o,partial){try{claimCheck(c,id,o)}catch(e){return Promise.reject(e)}return gw.apply(this,arguments)}})();
/* ---------- the Theses view ---------- */
function claimForm(kind,pre){var others=I.filter(function(i){return !pre||i.id!==pre.id});
 openForm(kind==='thesis'?'Add a thesis':'Add an assumption',[
  {id:'text',label:kind==='thesis'?'The statement to prove or disprove':'What is taken as true',type:'textarea'},
  {id:'level',label:'How sure are you?',type:'select',options:CONF.map(function(c){return [c[0],c[1]]}),value:kind==='thesis'?'medium':'high'},
  {id:'why',label:'Why that level',placeholder:'What it is based on'},
  {id:'on',label:'Rests on (optional)',type:'select',options:[['','Nothing yet']].concat(others.map(function(i){return [i.id,(i.ref?i.ref+' ':'')+i.name]})),value:pre?pre.id:''}],'Add',function(v){
  return addClaim(kind,v.text,v.level,v.why,'you',v.on?[v.on]:[])})}
function settleForm(c,pre){var p=pre||{};openForm('Settle '+c.name,[
  {id:'state',label:'Verdict',type:'select',options:VERDICTS[c.kind],value:p.state||vState(c)},
  {id:'why',label:'Why',type:'textarea',value:p.why||''},{id:'evidence',label:'Evidence',placeholder:'Item, source or finding',value:p.evidence||''}],'Save',function(v){
  if(SETTLED.indexOf(v.state)>=0&&!v.evidence&&!v.why)throw new Error('Say why, or give the evidence, before you settle it.');return settle(c,v.state,v.why,v.evidence)});
 var its=[c].concat(foundations(c.id).map(itemById)).filter(Boolean);
 formContext(ctxRow(its.slice(0,4)),{items:its,details:['Confidence: '+confName(ownLevel(c))+(c.conf&&c.conf.why?'. '+c.conf.why:''),its.length>1?'It rests on: '+its.slice(1).map(vLabel).join('; '):'It rests on nothing yet'].concat(ctxAllFacts(its.slice(0,6)))})}
function restForm(c){var opts=I.filter(function(i){return i.id!==c.id&&foundations(c.id).indexOf(i.id)<0});if(!opts.length){toast('Add more items first.');return}
 openForm(c.name+' rests on',[{id:'on',label:'Something it holds only if true',type:'select',options:opts.map(function(i){return [i.id,(i.ref?i.ref+' ':'')+i.name+' ('+i.kind+')']})}],'Add',function(v){return addFoundation(c,v.on)})}
function confSel(c){var s=h('select',{'aria-label':'Confidence in '+c.name,onchange:guard(function(){return setConf(c,s.value)})},CONF.map(function(x){return h('option',{value:x[0],text:x[1],selected:(c.conf&&c.conf.level)===x[0]?'selected':null})}));return talkSelect(s,function(){return {title:'Confidence in '+c.name,about:c.definition||'',details:c.conf&&c.conf.why?['Why so far: '+c.conf.why]:[]}})}
function claimRow(c,memo){var e=effLevel(c.id,memo),fs=foundations(c.id),pr=c.verdict&&c.verdict.proposal;
 var work=e.broken?h('span',{class:'pill bad',text:'Shaken: '+(itemById(e.broken)||{}).name+' broke'}):(e.level<ownLevel(c)?h('span',{class:'pill todo',text:confName(e.level)+', held back by '+((itemById(e.weak)||{}).name||'')}):h('span',{class:'small',text:confName(e.level)}));
 return h('tr',{class:'claim','data-id':c.id},td(c.ref||''),td(h('b',{text:c.name}),c.conf&&c.conf.why?h('div',{class:'small mute',text:c.conf.why}):null,c.conf&&c.conf.by==='claude'?h('span',{class:'pill gov',text:'Claude: not checked'}):null),
  td(settled(c)?h('span',{class:'small',text:confName(ownLevel(c))}):confSel(c)),td(work),
  td(fs.length?h('ul',{class:'small'},fs.map(function(f){var x=itemById(f);return h('li',null,(x.ref?x.ref+' ':'')+x.name,isClaim(x)?' \u00b7 '+vName(x):'')})):h('span',{class:'mute',text:'\u2013'})),
  td(h('span',{class:'pill '+(TRUE_STATES.indexOf(vState(c))>=0?'ok':(FALSE_STATES.indexOf(vState(c))>=0?'bad':'todo')),text:vName(c)}),
   pr?h('div',{class:'small cprop'},'Claude proposes '+(VERDICTS[c.kind].filter(function(x){return x[0]===pr.state})[0]||[0,pr.state])[1]+(pr.why?': '+pr.why:''),' ',btn('Review',function(){settleForm(c,pr)})):null),
  td(h('div',{class:'acts'},btn('Rests on\u2026',function(){restForm(c)}),btn(settled(c)?'Reopen':'Settle',function(){settled(c)?settleForm(c,{state:c.kind==='thesis'?'open':'held'}):settleForm(c)}))))}
function claimTable(list,memo){return tbl(['Ref','Statement','Confidence','Working confidence','Rests on','Verdict',''],list.map(function(c){return claimRow(c,memo)}))}
function warnList(title,list,say){return list.length?h('div',{class:'cwarn'},h('b',{text:title+' ('+list.length+')'}),fullList(title,h('ul',null,growList('warn:'+title,list,function(x){return h('li',{text:say(x)})})))):null}
regView('claims',{label:'Theses'});
VIEWS.claims=function(){
 if(!T)return noTopic();var memo={},root=h('div',{class:'stack'}),open=function(k){return claims(k).filter(function(c){return !settled(c)})},done=claims().filter(settled);
 var sh=shaken(),oc=overconfident().filter(function(c){return sh.indexOf(c)<0}),cl=clashes();
 root.append(sec('Theses and assumptions',h('p',{class:'sowhat',text:claims().length?open('thesis').length+' open theses, '+open('assumption').length+' assumptions held, '+done.length+' settled. A claim is only as sure as the weakest thing it rests on.':'None yet. A thesis is a statement to prove or disprove. An assumption is taken as true until it is checked.'}),
  h('div',{class:'row'},btn('Add a thesis',function(){claimForm('thesis')}),btn('Add an assumption',function(){claimForm('assumption')}))));
 var w=[warnList('Shaken: they rest on something that broke',sh,function(c){return c.name}),warnList('More sure than what they rest on',oc,function(c){return c.name+': '+(c.conf&&confOf(c.conf.level)||[0,''])[1]+', but its ground is '+confName(effLevel(c.id,memo).level)}),
  warnList('Sure, but nothing backs them',unbacked(),function(c){return c.name}),warnList('Both held as sure, but they contradict',cl,function(p){return p[0].name+' \u2194 '+p[1].name})].filter(Boolean);
 if(w.length)root.append(sec('Weak ground',w));
 if(open('thesis').length)root.append(sec('Open theses',claimTable(open('thesis'),memo)));
 if(open('assumption').length)root.append(sec('Assumptions held',claimTable(open('assumption'),memo)));
 if(done.length)root.append(sec('Settled',h('p',{class:'small mute',text:'Done: a person settled each one. What rests on a disproved thesis or broken assumption is shaken until it is reworked.'}),
  tbl(['Ref','Statement','Verdict','Why','Settled by'],done.map(function(c){var v=c.verdict||{};return h('tr',{class:'claim done','data-id':c.id},td(c.ref||''),td(c.name),td(vName(c)),td(v.why||v.evidence||''),td(((S.names&&S.names[v.checkedBy])||v.checkedBy||'')+(v.checkedAt?' '+v.checkedAt:''),' ',btn('Reopen',function(){settleForm(c,{state:c.kind==='thesis'?'open':'held'})})))}))));
 return root};
(function(){var d0=draw;draw=function(){var r=d0.apply(this,arguments);var a=$('#tabs a[href="#claims"]');if(a&&!a.textContent)a.textContent='Theses';return r}})();
if(typeof ctxAction==='function'){
 ctxAction({id:'item.claim.settle',group:'a',label:'Settle this claim',when:function(t){return t.kind==='item'&&isClaim(itemById(t.id))},run:function(t){settleForm(itemById(t.id))}});
 ctxAction({id:'item.claim.assume',group:'a',label:'Add an assumption this rests on',when:function(t){return t.kind==='item'&&!!itemById(t.id)},run:function(t){var c=itemById(t.id);
  openForm('An assumption under '+c.name,[{id:'text',label:'What is taken as true',type:'textarea'},{id:'level',label:'How sure are you?',type:'select',options:CONF.map(function(x){return [x[0],x[1]]}),value:'high'}],'Add',function(v){
   return addClaim('assumption',v.text,v.level,'','you',[]).then(function(aid){return put('relations',uid(),{topic:T.id,from:c.id,to:aid,label:'rests on',status:'my link',by:'you',why:'',createdAt:now()})})})}})}
/* ---------- Claude: read the reasoning, add claims and propose verdicts; never settle ---------- */
CHAT_PRE+=' Theses and assumptions (get_reasoning) carry a confidence level and rest on other things. Add them with add_claim. You may propose a verdict with propose_verdict, with evidence; only the person settles a claim.';
function findClaim(n){var x=findItem(n);return isClaim(x)?x:null}
function reasoningJson(){var memo={};return claims().map(function(c){var e=effLevel(c.id,memo);return {ref:c.ref,kind:c.kind,statement:c.name,confidence:(c.conf&&c.conf.level)||'',why:(c.conf&&c.conf.why)||'',workingConfidence:confName(e.level),heldBackBy:(itemById(e.weak)||{}).name||'',shakenBy:(itemById(e.broken)||{}).name||'',
 restsOn:foundations(c.id).map(function(f){return itemById(f).name}),verdict:vState(c),settledByPerson:settled(c),proposal:(c.verdict&&c.verdict.proposal)||null}})}
function claimTools(){return [
 {name:'get_reasoning',description:'Read the theses and assumptions: each one\'s confidence, why, what it rests on, its working confidence (the weakest thing under it), whether it is shaken by something broken, and its verdict.',inputSchema:{type:'object',properties:{}},execute:function(){return JSON.stringify(reasoningJson())}},
 {name:'add_claim',description:'Add a thesis (a statement to prove or disprove) or an assumption (taken as true until checked), as not checked. confidence: certain, high, medium, low or guess. rests_on: names of existing items or claims it holds only if true.',inputSchema:{type:'object',properties:{kind:{type:'string'},statement:{type:'string'},confidence:{type:'string'},why:{type:'string'},rests_on:{type:'array',items:{type:'string'}}},required:['kind','statement']},execute:function(a){
  var k=str(a.kind).toLowerCase();if(k!=='thesis'&&k!=='assumption')throw new Error('kind is thesis or assumption.');if(findItem(a.statement))throw new Error('Already here.');
  var on=arr(a.rests_on).map(function(n){var x=findItem(n);if(!x)throw new Error('No item called "'+str(n)+'".');return x.id});
  return addClaim(k,a.statement,str(a.confidence).toLowerCase(),a.why,'claude',on).then(function(){return 'added as not checked'})}},
 {name:'propose_verdict',description:'Propose a verdict on a thesis (proved, disproved, inconclusive, testing) or an assumption (confirmed, broken), with the evidence. It stays a proposal until the person settles it.',inputSchema:{type:'object',properties:{claim:{type:'string'},verdict:{type:'string'},why:{type:'string'},evidence:{type:'string'}},required:['claim','verdict','evidence']},execute:function(a){
  var c=findClaim(a.claim);if(!c)throw new Error('No thesis or assumption called "'+str(a.claim)+'".');if(settled(c))throw new Error('A person settled this. Ask them before changing it.');
  var st=str(a.verdict).toLowerCase();if(!(VERDICTS[c.kind]||[]).some(function(x){return x[0]===st}))throw new Error('For a '+c.kind+' the verdict is one of: '+VERDICTS[c.kind].map(function(x){return x[0]}).join(', ')+'.');
  if(!str(a.evidence).trim())throw new Error('Give the evidence.');var v=Object.assign({},c.verdict||{state:vState(c)},{proposal:{state:st,why:str(a.why).slice(0,600),evidence:str(a.evidence).slice(0,600),at:now()}});
  return patch('items',c.id,{verdict:v}).then(function(){return 'proposed; the person settles it'})}}]}
regTool(function(){return T?claimTools():[]});
/* test hook: only when the test runtime (tests/mock.js) is loaded */
if(window.__calls&&window.__store)window.__claims={tool:function(n,a){var t=claimTools().filter(function(x){return x.name===n})[0];return asSrc('ai',function(){return t.execute(a||{})})},asAi:function(fn){return asSrc('ai',fn)},patch:patch,eff:function(id){return effLevel(id)}};
