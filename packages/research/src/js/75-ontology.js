/* ---------- ontology rules and research kinds (spec/17, step 3) ----------
 Link rules say which kinds each verb may join (domain and range).
 Sub-kinds count as their parent kind. "is a kind of" is generic and
 joins things of one kind; "is part of" is partitive. Loops in either
 are an error. A broken rule warns while things are drafts, and blocks
 Confirm until it is fixed or a person explains the exception (ontoWhy).
 Research kinds (standard, policy, control and so on) come as a pack.
 A workspace adds them in one step, with typed fields. Each kind also gets
 a concept in a shared "Research kinds" vocabulary. */
var ONTO_VERBS={
 'is a kind of':{inverse:'has kind',meaning:'The first is a narrower type of the second: every first is also a second. Use "is part of" for a piece of a whole.',sameKind:true},
 'has kind':{inverse:'is a kind of',meaning:'Reverse of "is a kind of".',sameKind:true},
 'governs':{inverse:'is governed by',meaning:'The first sets rules the second must follow.'},
 'is governed by':{inverse:'governs',meaning:'Reverse of "governs".'},
 'satisfies':{inverse:'is satisfied by',meaning:'The first meets what the second requires.'},
 'is satisfied by':{inverse:'satisfies',meaning:'Reverse of "satisfies".'}};
Object.keys(ONTO_VERBS).forEach(function(v){VERBS.push(v);BASE_VERBS.push(v);VERB_MODEL[v]=BASE_VM[v]=ONTO_VERBS[v]});
// The research kinds: id, label, ref prefix, meaning, typed fields [id, label, type, choices].
var RKINDS=[
 ['standard','Standards','S','A published, agreed specification from a standards body, such as ISO/IEC 27001.',[['issuer','Issued by','text'],['edition','Edition','text'],['published','Published','date'],['sstatus','Status','select','Draft,Published,Withdrawn,Superseded']]],
 ['framework','Frameworks and sources','F','A framework, regime or source that organises requirements or guidance.',[['issuer','Issued by','text'],['scope','Scope','text']]],
 ['policy','Policies','P','A rule an organisation sets for itself, approved by someone with authority.',[['approvedBy','Approved by','text'],['effective','In force from','date'],['nextReview','Next review','date'],['pstate','State','select','Draft,Approved,Retired']]],
 ['control','Controls','C','A measure that changes or checks risk, such as a review or a technical setting.',[['ctype','Type','select','Preventive,Detective,Corrective'],['cmode','Mode','select','Manual,Automated,Hybrid'],['frequency','How often','text']]],
 ['guideline','Guidelines','G','Advice on how to do something well. Recommended, not required.',[['issuer','Issued by','text'],['audience','For','text']]],
 ['process','Processes','R','A set of activities that turns inputs into an outcome, owned by someone.',[['purpose','Purpose','text'],['trigger','Starts when','text'],['outcome','Outcome','text']]],
 ['procedure','Procedures','E','The steps for doing one part of a process, in order, by a named role.',[['role','Done by','text'],['steps','Number of steps','number'],['frequency','How often','text']]],
 ['workflow','Workflows','W','A sequence of tasks passed between people or systems, often in a tool.',[['trigger','Starts when','text'],['tool','Runs in','text'],['steps','Number of steps','number']]]];
var RK_IDS=RKINDS.map(function(k){return k[0]});
var DOC_LIKE=['standard','framework','document','policy','guideline'];
// Which kinds each verb may join. A link is checked only when one end is a research kind or a document.
var LINK_RULES={
 'implements':{from:['policy','control','process','procedure','workflow','guideline','document','standard'],to:DOC_LIKE.concat(['process'])},
 'satisfies':{from:['control','procedure','process','policy','workflow'],to:DOC_LIKE},
 'governs':{from:['policy','standard','framework','guideline','document'],to:['process','procedure','workflow','control']}};
LINK_RULES['is implemented by']={from:LINK_RULES.implements.to,to:LINK_RULES.implements.from};
LINK_RULES['is satisfied by']={from:LINK_RULES.satisfies.to,to:LINK_RULES.satisfies.from};
LINK_RULES['is governed by']={from:LINK_RULES.governs.to,to:LINK_RULES.governs.from};
function kindParent(k){var m=topicModel(T).kinds.filter(function(x){return x&&x.id===k})[0];return m&&m.parent?m.parent:''}
// The kind and every kind above it, so a sub-kind counts as its parent.
function kindLine(k){var out=[],n=0;while(k&&out.indexOf(k)<0&&n++<10){out.push(k);k=kindParent(k)}return out}
function kindIn(k,list){return kindLine(k).some(function(x){return list.indexOf(x)>=0})}
function kindName(k){var m=topicModel(T).kinds.filter(function(x){return x&&x.id===k&&x.parent})[0];return m?String(m.label).toLowerCase():k}
function itemAny(id){return (S.items||[]).find(function(i){return i.id===id})||null}
var LOOP_VERBS={'is a kind of':1,'is part of':1,'contains':-1,'has kind':-1};
// Does adding a -> b under this verb close a loop with the links already there?
function makesLoop(r){var v=String(r.label||'').toLowerCase(),dir=LOOP_VERBS[v];if(!dir)return false;
 var fam=v==='is a kind of'||v==='has kind'?['is a kind of','has kind']:['is part of','contains'];
 var up={};(S.rels||[]).forEach(function(x){if(x.id===r.id)return;var l=String(x.label||'').toLowerCase();if(fam.indexOf(l)<0)return;var a=LOOP_VERBS[l]>0?x.from:x.to,b=LOOP_VERBS[l]>0?x.to:x.from;(up[a]=up[a]||[]).push(b)});
 var start=dir>0?r.from:r.to,goal=dir>0?r.to:r.from,seen={},stack=[goal];
 while(stack.length){var n=stack.pop();if(n===start)return true;if(seen[n])continue;seen[n]=1;(up[n]||[]).forEach(function(m){stack.push(m)})}return false}
// Every rule a link breaks, in plain words.
function ontoIssues(r){var v=String(r.label||'').toLowerCase(),a=itemAny(r.from),b=itemAny(r.to),out=[];if(!a||!b)return out;
 var rule=LINK_RULES[v],checked=function(k){return kindIn(k,RK_IDS.concat(['document']))};
 if(rule&&(checked(a.kind)||checked(b.kind))){
  if(!kindIn(a.kind,rule.from))out.push('"'+v+'" starts from a '+rule.from.map(kindName).join(', ')+', not a '+kindName(a.kind)+'.');
  if(!kindIn(b.kind,rule.to))out.push('"'+v+'" points to a '+rule.to.map(kindName).join(', ')+', not a '+kindName(b.kind)+'.')}
 if((v==='is a kind of'||v==='has kind')&&a.kind!==b.kind&&!kindIn(a.kind,[b.kind])&&!kindIn(b.kind,[a.kind]))out.push('"is a kind of" joins things of one kind. A '+kindName(a.kind)+' is not a kind of '+kindName(b.kind)+': use "is part of" or another verb.');
 if(makesLoop(r))out.push('This makes a loop: something would end up '+(v.indexOf('kind')>=0?'a kind of':'part of')+' itself.');
 var both=(S.rels||[]).some(function(x){if(x.id===r.id)return false;var l=String(x.label||'').toLowerCase(),same=(x.from===r.from&&x.to===r.to);
  return same&&((v==='is a kind of'&&l==='is part of')||(v==='is part of'&&l==='is a kind of'))});
 if(both)out.push('The same pair is linked by both "is a kind of" and "is part of". Pick one.');
 return out}
function openIssues(){return R.map(function(r){return {r:r,msgs:ontoIssues(r)}}).filter(function(x){return x.msgs.length})}
function isBlocked(r){return ontoIssues(r).length&&!String(r.ontoWhy||'').trim()}
/* drafts warn: Claude's add-link answer and the link form say what rule breaks */
(function(){var rc=relCheck;relCheck=function(a,b,label,strength){var w=rc.apply(this,arguments);if(w||!a||!b)return w;var m=ontoIssues({from:a.id,to:b.id,label:label});return m.length?m[0]:''}})();
/* Confirm is blocked while a rule is broken and not explained. A many-record change may move a
 record that is official already, or put one back with its Confirm stamp. That is not a Confirm. */
function ontoConfirmCheck(c,id,o,batch){if(!o||o.status!=='official')return;
 if(batch){var was=recNow(c,id);if(was?was.status==='official':o.verifiedAt)return}
 if(c==='relations'){var old=(S.rels||[]).find(function(r){return r.id===id})||{},rec=Object.assign({},old,o,{id:id});
  if(isBlocked(rec))throw IntegrityError('This link breaks a link rule: '+ontoIssues(rec)[0]+' Fix it, or explain why in Link rules, before you confirm it.','rule');return}
 if(c==='items'){var bad=(S.rels||[]).filter(function(r){return (r.from===id||r.to===id)&&isBlocked(r)});
  if(bad.length)throw IntegrityError('A link to this item breaks a link rule: '+ontoIssues(bad[0])[0]+' Fix it, or explain why in Link rules, before you confirm it.','rule')}}
gw.guard(function(w){if(w.kind!=='del')ontoConfirmCheck(w.c,w.id,w.data,!!w.path)});
/* the research kinds pack: kinds, typed fields, and a concept each in the shared vocabulary */
function hasResearchKinds(){var ids=kindIds();return RK_IDS.every(function(k){return ids.indexOf(k)>=0})}
function addResearchKinds(){var m=topicModel(T),ks=m.kinds.slice(),fs=Object.assign({},m.fields||{});
 RKINDS.forEach(function(k){if(!BASE_KF[k[0]]&&!ks.some(function(x){return x&&x.id===k[0]}))ks.push({id:k[0],label:k[1],prefix:k[2],meaning:k[3]});
  var cur=(fs[k[0]]||[]).slice();k[4].forEach(function(d){if(!cur.some(function(f){return f.id===d[0]}))cur.push({id:d[0],label:d[1],type:d[2],role:'',options:d[3]?d[3].split(','):[]})});fs[k[0]]=cur});
 return saveTopicModel({kinds:ks,verbs:m.verbs,fields:fs}).then(kindsVocab).then(function(vid){var mine=vocabsOf(T);if(!vid||mine.home===vid||mine.refs.some(function(r){return r.id===vid}))return;
  // the new vocabulary may not be in the snapshot yet, so add the reference directly; it follows the latest version
  mine.refs.push({id:vid,policy:'follow',version:'1',at:now()});return saveVocabs(mine)})}
// The shared "Research kinds" vocabulary: made once, with one concept per kind.
function kindsVocab(){var have=vocabList().filter(function(t){return t.vocab.kit==='research-kinds'})[0];if(have)return Promise.resolve(have.id);
 var id=uid();return put('topics',id,{name:'Research kinds',vocab:{owner:'ThoughtKnot',version:'1',source:'',sourceKind:'own',released:true,kit:'research-kinds',roles:{owners:[S.me||''].filter(Boolean),editors:[],viewers:[]}},w5:{},asOf:'',rules:[],reviewers:[],createdAt:now()})
  .then(function(){return opsRun(RKINDS.map(function(k,i){return opNew('items',id,uid(),{topic:id,kind:'term',ref:'T'+(i+1),name:k[0].charAt(0).toUpperCase()+k[0].slice(1),qual:'research kind',definition:k[3],status:'not checked',kindId:k[0],createdAt:now()})}),'Research kinds vocabulary')})
  .then(function(){return id})}
function addSubKind(v){var id=String(v.label||'').toLowerCase().replace(/[^a-z0-9]+/g,'');if(!id)throw new Error('Name the sub-kind.');if(kindIds().indexOf(id)>=0)throw new Error('That kind already exists.');
 if(kindIds().indexOf(v.parent)<0)throw new Error('Pick the kind it belongs under.');var m=topicModel(T),ks=m.kinds.concat([{id:id,label:v.label,prefix:String(v.label).replace(/[^A-Za-z]/g,'').charAt(0).toUpperCase()||'K',meaning:v.meaning||'',parent:v.parent}]);
 return saveTopicModel({kinds:ks,verbs:m.verbs,fields:m.fields})}
function explainIssue(r){formModal('Explain the exception',[{id:'why',label:'Why this link is right despite the rule',type:'textarea',value:r.ontoWhy||''}],'Save',function(v){if(!String(v.why||'').trim())throw new Error('Say why, or fix the link instead.');
 return patch('relations',r.id,{ontoWhy:String(v.why).trim()}).then(function(){setTimeout(ontoPanel,60);return false})})}
function ontoPanel(){var iss=openIssues(),nm=function(id){var i=itemAny(id);return i?i.name:'(missing)'};
 modal('Link rules',h('div',{class:'stack'},
  h('p',{class:'small mute',text:'Which kinds each verb may join. A broken rule is a warning while things are drafts. Confirm waits until it is fixed or explained.'}),
  iss.length?tbl(['Link','Problem','Explained',''],iss.map(function(x){return h('tr',null,td(nm(x.r.from)+' '+x.r.label+' '+nm(x.r.to)),td(x.msgs.join(' ')),td(x.r.ontoWhy||'\u2013'),td(btn(x.r.ontoWhy?'Edit reason':'Explain',function(){explainIssue(x.r)})))})):h('p',{class:'empty',text:'No link breaks a rule.'}),
  h('h3',{text:'Rules'}),tbl(['Verb','From','To'],Object.keys(LINK_RULES).filter(function(v){return v.indexOf(' by')<0}).map(function(v){return h('tr',null,td(v),td(LINK_RULES[v].from.map(kindName).join(', ')),td(LINK_RULES[v].to.map(kindName).join(', ')))})),
  h('p',{class:'small',text:'"is a kind of" joins things of one kind, and a sub-kind counts as its parent. Loops in "is a kind of" or "is part of" are errors.'}),
  hasResearchKinds()?h('p',{class:'small',text:'This workspace has the research kinds: standards, frameworks, policies, controls, guidelines, processes, procedures and workflows.'}):
   btn('Add research kinds',guard(function(){return addResearchKinds().then(function(){toast('Added the research kinds and their fields.');setTimeout(ontoPanel,60)})}),'primary'),
  h('h3',{text:'Add a sub-kind'}),formEl([{id:'label',label:'Name',placeholder:'ISO standard'},{id:'parent',label:'A kind of',type:'select',options:KINDS.map(function(k){return [k[0],k[1]]})},{id:'meaning',label:'Meaning'}],'Add sub-kind',
   function(v){return addSubKind(v).then(function(){setTimeout(ontoPanel,60);return false})})))}
/* Claude reads the rules with the model */
(function(){var dm=dataModel;dataModel=function(){var d=dm.apply(this,arguments);
 d.linkRules=Object.keys(LINK_RULES).map(function(v){return {verb:v,from:LINK_RULES[v].from,to:LINK_RULES[v].to}});
 d.kinds.forEach(function(k){var p=kindParent(k.kind);if(p)k.subKindOf=p});
 d.ruleNote='Links that break a rule are allowed as drafts but cannot be confirmed until fixed or explained by a person. "is a kind of" is generic (same kind); "is part of" is partitive.';
 d.openRuleIssues=openIssues().length;return d}})();
