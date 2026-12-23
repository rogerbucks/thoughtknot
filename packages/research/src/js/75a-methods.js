/* ---------- methods: standards, frameworks, workflows, processes and procedures used IN the research (spec/24) ----------
 Items of these kinds can be what the research is about. This module covers the other use: the research
 itself follows them. A workspace lists the methods it uses (topic.methods). Each has a role.
 Follow: steps to follow, for a procedure, workflow or process.
 Check: criteria to check against, for a standard, policy or control set.
 Lens: a framework whose parts are the headings that organise the findings.
 Each use holds its steps. Steps come from the method's parts: items linked "is part of" it, or that it
 "contains". Else they come from a list in its note. Else Claude drafts them as not checked.
 A step is open, done or not applicable, with evidence. Claude may record a step, never confirm it:
 only a person's Confirm makes a step confirmed (spec/01 principle 2, spec/12 integrity rule 5). */
var METHOD_KINDS=['standard','framework','document','policy','guideline','control','process','procedure','workflow','method'];
var METHOD_ROLES=[['follow','Steps to follow'],['check','Criteria to check against'],['lens','Framework that organises findings']];
var STEP_STATES=[['open','Open'],['done','Done'],['na','Not applicable']];
var METHOD_MAX=20,STEP_MAX=60;
function isMethodKind(k){var line=typeof kindLine==='function'?kindLine(k):[k];return line.some(function(x){return METHOD_KINDS.indexOf(x)>=0})}
function methodItems(){return I.filter(function(i){return isMethodKind(i.kind)})}
function defaultRole(k){return ['process','procedure','workflow','method'].indexOf(k)>=0?'follow':(['framework','guideline'].indexOf(k)>=0?'lens':'check')}
function roleName(r){var x=METHOD_ROLES.filter(function(y){return y[0]===r})[0];return x?x[1]:r}
function usesOf(t){return Array.isArray(t&&t.methods)?t.methods:[]}
/* The last list this page saved, per workspace. The page may redraw from an older copy of the workspace before the
 store answers, so a list saved later than that copy wins. */
var USES_SAVED={};
function usesHere(){var c=T&&USES_SAVED[T.id];return c&&c.at>=(T.updatedAt||0)?c.list:usesOf(T)}
function cleanUse(u){return {id:u.id,item:u.item,role:u.role,page:str(u.page),by:u.by||'you',addedAt:u.addedAt||now(),steps:(u.steps||[]).slice(0,STEP_MAX).map(function(s){return {id:s.id,text:str(s.text).slice(0,400),part:s.part||'',state:s.state||'open',evidence:str(s.evidence).slice(0,600),refs:cleanRefs(s.refs),by:s.by||'you',checked:!!s.checked,checkedBy:s.checkedBy||'',checkedAt:s.checkedAt||''}})}}
// the page's copy of the workspace follows at once, so a second change made before the store answers builds on the first
function saveUses(list){var t=T,clean=list.map(cleanUse),f={methods:clean};return patch('topics',t.id,f).then(function(r){t.methods=clean;USES_SAVED[t.id]={list:clean,at:f.updatedAt||now()};return r})}
function natCmp(a,b){return String(a).localeCompare(String(b),undefined,{numeric:true,sensitivity:'base'})}
/* the method's parts: "X is part of M" or "M contains X", in ref or code order */
function methodParts(m){var ids=[];R.forEach(function(r){var l=String(r.label||'').toLowerCase();
 if(l==='is part of'&&r.to===m.id&&ids.indexOf(r.from)<0)ids.push(r.from);if(l==='contains'&&r.from===m.id&&ids.indexOf(r.to)<0)ids.push(r.to)});
 return ids.map(itemById).filter(Boolean).sort(function(a,b){return natCmp(a.code||a.ref||a.name,b.code||b.ref||b.name)})}
/* a numbered or bulleted list in the method's note */
function noteSteps(m){return String(m.note||'').split('\n').map(function(l){var x=/^\s*(?:\d+[.)]|[-*\u2022])\s+(.+)$/.exec(l);return x?x[1].trim():''}).filter(Boolean)}
function stepsFor(m){var parts=methodParts(m);
 if(parts.length)return parts.map(function(p){return {id:uid(),text:(p.code?p.code+' ':'')+p.name,part:p.id,state:'open',evidence:'',by:'you'}});
 return noteSteps(m).map(function(t){return {id:uid(),text:t,part:'',state:'open',evidence:'',by:'you'}})}
function useMethod(m,role,by,page){
 if(!T)throw new Error('Open a workspace first.');if(!m||!isMethodKind(m.kind))throw new Error('Only standards, frameworks, policies, guidelines, controls, processes, procedures and workflows can be used as a method.');
 page=str(page);if(page&&!pageById(page))throw new Error('That page is not in this workspace.');
 var list=usesHere();if(useAt(m.id,page))throw new Error('"'+m.name+'" is already in use '+(page?'on "'+useScope(page)+'"':'here')+'.');if(list.length>=METHOD_MAX)throw new Error('A workspace can use up to '+METHOD_MAX+' methods.');
 var u={id:uid(),item:m.id,role:METHOD_ROLES.some(function(r){return r[0]===role})?role:defaultRole(m.kind),page:page,by:by||'you',addedAt:now(),steps:stepsFor(m).slice(0,STEP_MAX)};
 return saveUses(list.concat([u])).then(function(){return u})}
function updUse(id,fn){var list=usesHere().map(function(u){return u.id===id?fn(cleanUse(u)):u});return saveUses(list)}
function useProgress(u){var s=u.steps||[],live=s.filter(function(x){return x.state!=='na'});return {total:live.length,done:live.filter(function(x){return x.state==='done'}).length,confirmed:s.filter(function(x){return x.checked}).length,na:s.length-live.length}}
/* for a lens: how many other items link to each part (computed, never stored) */
function partLinks(partId){if(!partId)return 0;return R.filter(function(r){return (r.from===partId||r.to===partId)&&['is part of','contains'].indexOf(String(r.label||'').toLowerCase())<0}).length}
/* ---------- integrity: only a person confirms a step ---------- */
function methodsCheck(c,id,o){if(c!=='topics'||!o||!('methods' in o))return;var m=o.methods;
 if(!Array.isArray(m))throw IntegrityError('Methods must be a list.');if(m.length>METHOD_MAX)throw IntegrityError('A workspace can use up to '+METHOD_MAX+' methods.');
 if(byPerson())return;
 var old={};usesOf(recNow('topics',id)||(T&&T.id===id?T:null)).forEach(function(u){(u.steps||[]).forEach(function(s){if(s.checked)old[u.id+'/'+s.id]=1})});
 m.forEach(function(u){(u.steps||[]).forEach(function(s){if(s.checked&&!old[u.id+'/'+s.id])throw IntegrityError('Only a person can confirm a step.','trust')})})}
gw.guard(function(w){methodsCheck(w.c,w.id,w.data)});
/* ---------- the Methods view ---------- */
function useForm(pre,page){
 page=str(page);var ms=methodItems().filter(function(i){return !useAt(i.id,page)});
 if(!ms.length){toast('Add a standard, framework, policy, process, procedure or workflow in Master data first.');return}
 var first=pre||ms[0];
 openForm('Use a method in this research',[
  {id:'item',label:'Method',type:'select',options:ms.map(function(i){return [i.id,i.name+' ('+i.kind+')']}),value:first.id},
  {id:'role',label:'How the research uses it',type:'select',options:METHOD_ROLES,value:defaultRole(first.kind),hint:'Steps to follow for a procedure or workflow; criteria to check against for a standard or policy; a framework whose parts organise what you find.'},
  {id:'page',label:'Where it applies',type:'select',options:useScopes(page),value:page,hint:'A page includes its sub-pages. The same method can have its own steps on another page.'}],'Use it',function(v){
  return useMethod(itemById(v.item),v.role,'you',v.page).then(function(u){toast(u.steps.length?'In use, with '+u.steps.length+' steps.':'In use. It has no parts or list yet: add steps, or ask Claude to draft them.')})});
 // the suggested role follows the method picked, until the person sets a role
 var fi=$('#f_item'),fr=$('#f_role'),own=false;fr.addEventListener('change',function(){own=true});fi.addEventListener('change',function(){var m=itemById(fi.value);if(m&&!own)fr.value=defaultRole(m.kind)})}
function stepsForm(u,m){
 openForm('Steps for '+m.name,[{id:'steps',label:'One step per line',type:'textarea',rows:10,value:(u.steps||[]).map(function(s){return s.text}).join('\n'),hint:'Changing a step\'s words keeps its state only when the words stay the same.'}],'Save',function(v){
  var lines=String(v.steps||'').split('\n').map(function(l){return l.trim()}).filter(Boolean).slice(0,STEP_MAX);
  return updUse(u.id,function(x){var keep={};(x.steps||[]).forEach(function(s){keep[s.text]=s});x.steps=lines.map(function(t){return keep[t]||{id:uid(),text:t,part:'',state:'open',evidence:'',by:'you'}});return x})})}
function stepRow(u,s,i,lens){
 var sel=h('select',{'aria-label':'State of step '+(i+1),onchange:guard(function(){var st=sel.value;return updUse(u.id,function(x){x.steps.forEach(function(y){if(y.id===s.id){y.state=st;y.by='you';if(st!=='done')y.checked=false}});return x})})},
  STEP_STATES.map(function(o){return h('option',{value:o[0],text:o[1],selected:s.state===o[0]?'selected':null})}));
 var ev=h('input',{type:'text',value:s.evidence||'','aria-label':'Evidence for step '+(i+1),placeholder:'In your own words',onchange:guard(function(){var t=ev.value;return updUse(u.id,function(x){x.steps.forEach(function(y){if(y.id===s.id){y.evidence=t;y.by='you'}});return x})})});
 return h('tr',{class:'mstep','data-id':s.id},td(String(i+1)),td(s.text,lens?h('div',{class:'small mute',text:partLinks(s.part)+' linked'}):null),td(sel),td(ev,evCell(u,s,i)),
  td(s.checked?h('span',{class:'pill ok',text:'Confirmed'}):(s.state==='done'?h('span',null,s.by==='claude'?h('span',{class:'pill gov',text:'Claude: not checked'}):h('span',{class:'pill todo',text:'Not checked'}),' ',talkActs([{label:'Confirm',run:guard(function(){return updUse(u.id,function(x){x.steps.forEach(function(y){if(y.id===s.id){y.checked=true;y.checkedBy=S.me||'';y.checkedAt=today()}});return x})})}],function(){var m=itemById(u.item);return {key:'step'+u.id+s.id,title:'Is this step done: '+s.text+'?',about:'A step of a method in use',items:[m].filter(Boolean),details:['Evidence: '+([s.evidence].concat(evNames(s)).filter(Boolean).join('; ')||'none given'),'Marked done by: '+(s.by==='claude'?'Claude':'a person')].concat(ctxFacts(m))}})):h('span',{class:'mute',text:'\u2013'}))))}
regView('methods',{label:'Methods'});
VIEWS.methods=function(){
 if(!T)return noTopic();
 var all=usesHere(),list=mpgShown(all),root=h('div',{class:'stack'});
 var have=methodItems().length,kindsBtn=typeof addResearchKinds==='function'&&typeof hasResearchKinds==='function'&&!hasResearchKinds()?btn('Add research kinds',guard(function(){return addResearchKinds().then(function(){toast('Added standards, policies, processes, procedures, workflows and more as kinds.')})})):null;
 root.append(sec('Methods in use',h('p',{class:'sowhat',text:all.length?all.length+' in use. Each one shapes how this research is done: steps to follow, criteria to check against, or a framework that organises what you find.':(have?'None yet. Pick a standard, framework, process, procedure or workflow this research follows or checks against.':'None yet. Add a standard, framework, policy, process, procedure or workflow in Master data, then use it here.')}),
  h('div',{class:'row'},btn('Use a method',function(){useForm(null,mpgPick())}),kindsBtn,mpgFilter(all)),
  all.length&&!list.length?h('p',{class:'mute',text:'No method applies to this page yet.'}):null));
 list.forEach(function(u){var m=itemById(u.item);
  if(!m){root.append(h('section',{class:'card muse','data-id':u.id},h('p',{class:'mute',text:'A method in use was deleted.'}),btn('Remove',guard(function(){return saveUses(usesHere().filter(function(x){return x.id!==u.id}))}),'danger')));return}
  var pg=useProgress(u),lens=u.role==='lens';
  var role=h('select',{'aria-label':'How '+m.name+' is used',onchange:guard(function(){var r=role.value;return updUse(u.id,function(x){x.role=r;return x})})},METHOD_ROLES.map(function(o){return h('option',{value:o[0],text:o[1],selected:u.role===o[0]?'selected':null})}));
  talkSelect(role,function(){return {title:'How '+m.name+' is used',about:'A method in use'+(m.definition?': '+m.definition:'')}});
  root.append(h('section',{class:'card muse','data-id':u.id},
   h('div',{class:'row'},h('h3',{text:m.name}),h('span',{class:'small mute',text:' '+m.kind+(m.version?' '+m.version:'')}),h('span',{class:'sp'}),pill(m.status),u.by==='claude'?h('span',{class:'pill gov',text:'added by Claude'}):null),
   h('div',{class:'row'},h('label',{class:'small',text:'Used as '}),role,mpgSelect(u,m),h('span',{class:'small mprog',text:pg.total?pg.done+' of '+pg.total+' done, '+pg.confirmed+' confirmed'+(pg.na?', '+pg.na+' not applicable':''):'No steps yet'})),
   (u.steps||[]).length?tbl(['#',lens?'Part':(u.role==='check'?'Criterion':'Step'),'State','Evidence','Checked'],u.steps.map(function(s,i){return stepRow(u,s,i,lens)})):h('p',{class:'small mute',text:'No steps. Link parts to this item with "is part of", put a numbered list in its note, edit the steps here, or ask Claude to draft them.'}),
   h('div',{class:'acts'},btn('Edit steps',function(){stepsForm(u,m)}),
    btn('Steps from parts',guard(function(){var ns=stepsFor(m);if(!ns.length)throw new Error('This item has no parts and no list in its note.');return updUse(u.id,function(x){var keep={};x.steps.forEach(function(s){keep[s.part||s.text]=s});x.steps=ns.map(function(s){return keep[s.part||s.text]||s});return x})})),
    btn('Stop using',function(){askConfirm('Stop using '+m.name,'Stop using this method here? Its steps, states and evidence go with it. The item stays in Master data.','Stop using',function(){var before=usesHere().slice();return saveUses(before.filter(function(x){return x.id!==u.id})).then(function(){if(typeof toastUndo==='function')toastUndo('Stopped using '+m.name+'.',function(){return saveUses(before)})})})},'danger'))))});
 return root;
};
/* the label in the side bar and tabs */
(function(){var d0=draw;draw=function(){var r=d0.apply(this,arguments);var a=$('#tabs a[href="#methods"]');if(a&&!a.textContent)a.textContent='Methods';return r}})();
/* right-click an item that is a method */
if(typeof ctxAction==='function')ctxAction({id:'item.method',group:'a',label:'Use as a method in this research',when:function(t){if(t.kind!=='item')return false;var it=itemById(t.id);return !!(it&&isMethodKind(it.kind)&&!useAt(it.id,''))},run:function(t){useForm(itemById(t.id))}});
/* ---------- Claude: read the methods, record steps, draft missing steps; never confirm ---------- */
CHAT_PRE+=' When the workspace uses methods (get_methods), follow their steps and check findings against their criteria; record progress with record_step and say what evidence backs it. You cannot confirm a step: only the person can.';
function findUse(name,page){var n=String(name||'').toLowerCase().trim();return oneUse(name,page,usesHere().filter(function(u){var m=itemById(u.item);return m&&(String(m.name).toLowerCase()===n||String(m.code||'').toLowerCase()===n||akaList(m.aka).some(function(a){return a.toLowerCase()===n}))}))}
function methodTools(){return [
 {name:'get_methods',description:'Read the methods this research uses (standards, frameworks, workflows, processes, procedures), how each is used (follow, check or lens), where it applies (the whole workspace, or a page and its sub-pages) and each step with its state, evidence and whether a person confirmed it.',inputSchema:{type:'object',properties:{page:{type:'string',description:'Only the methods that apply on this page.'}}},execute:function(a){
  var pid=mpgNamed(a&&a.page);return JSON.stringify((pid?usesOn(pid):usesHere()).map(function(u){var m=itemById(u.item)||{};return {method:m.name,kind:m.kind,role:u.role,roleMeaning:roleName(u.role),appliesTo:useScope(u.page),progress:useProgress(u),steps:(u.steps||[]).map(function(s,i){return {n:i+1,text:s.text,state:s.state,evidence:s.evidence,evidenceFrom:evNames(s),confirmed:!!s.checked}})}}))}},
 {name:'use_method',description:'Start using an existing item (a standard, framework, policy, guideline, control, process, procedure or workflow) as a method in this research. role: follow, check or lens. page: only for that page and its sub-pages; leave it out for the whole workspace.',inputSchema:{type:'object',properties:{method:{type:'string'},role:{type:'string'},page:{type:'string'}},required:['method']},execute:function(a){var m=findItem(a.method);if(!m)throw new Error('No item called "'+str(a.method)+'". Add it first.');return useMethod(m,str(a.role),'claude',mpgNamed(a.page)).then(function(u){return 'in use with '+u.steps.length+' steps'})}},
 {name:'draft_steps',description:'Draft the steps of a method in use that has none yet. They are saved as not checked.',inputSchema:{type:'object',properties:{method:{type:'string'},page:{type:'string'},steps:{type:'array',items:{type:'string'}}},required:['method','steps']},execute:function(a){var u=findUse(a.method,a.page);if(!u)throw new Error('That method is not in use here. Use use_method first.');if((u.steps||[]).length)throw new Error('This method already has steps. The person edits them.');
  var ss=(Array.isArray(a.steps)?a.steps:[]).map(str).map(function(x){return x.trim()}).filter(Boolean).slice(0,STEP_MAX);if(!ss.length)throw new Error('Give at least one step.');
  return updUse(u.id,function(x){x.steps=ss.map(function(t){return {id:uid(),text:t,part:'',state:'open',evidence:'',by:'claude'}});return x}).then(function(){return 'drafted '+ss.length+' steps as not checked'})}},
 {name:'record_step',description:'Record a step of a method in use as done, open or na (not applicable), by its number from get_methods. Done needs evidence: in evidenceFrom, the names of the items or the addresses of the sources that show it, and in evidence any words on why. The step stays not checked until the person confirms it.',inputSchema:{type:'object',properties:{method:{type:'string'},page:{type:'string'},step:{type:'number'},state:{type:'string'},evidence:{type:'string'},evidenceFrom:{type:'array',items:{type:'string'}}},required:['method','step','state']},execute:function(a){var u=findUse(a.method,a.page);if(!u)throw new Error('That method is not in use here.');
  var s=(u.steps||[])[(parseInt(a.step,10)||0)-1];if(!s)throw new Error('No step '+str(a.step)+'.');var st=str(a.state).toLowerCase();if(st==='not applicable')st='na';if(['open','done','na'].indexOf(st)<0)throw new Error('state is open, done or na.');
  var refs=cleanRefs(arr(a.evidenceFrom).map(evNamed));if(st==='done'&&!refs.length&&!str(a.evidence).trim())throw new Error('Give the evidence that shows this step is done.');if(s.checked)throw new Error('A person confirmed this step. Ask them before changing it.');
  return updUse(u.id,function(x){x.steps.forEach(function(y){if(y.id===s.id){y.state=st;y.evidence=str(a.evidence).slice(0,600);y.refs=refs;y.by='claude'}});return x}).then(function(){return 'recorded as '+st+', not checked'})}}]}
regTool(function(){return T?methodTools():[]});
/* test hook: only when the test runtime (tests/mock.js) is loaded */
if(window.__calls&&window.__store)window.__methods={tool:function(name,args){var t=methodTools().filter(function(x){return x.name===name})[0];return asSrc('ai',function(){return t.execute(args||{})})},asAi:function(fn){return asSrc('ai',fn)},uses:function(){return usesHere()},save:function(l){return saveUses(l)}};
