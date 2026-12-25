/* ---------- Ask Claude: the chat ---------- */
// S.bub is the bubble of an answer on its way. A change that Claude makes draws the view again, which takes it along.
S.chat=[];S.draft='';S.busy=false;S.bub=null;
var CHAT_PRE='You are the research assistant inside a research app that follows a strict trust standard. You work on one workspace. Use the tools to read the canvas and to change it: add_question, add_item, add_relationship, add_plan, add_note (a note on the canvas), and research (a live web search that records sources). get_board includes the person\'s own canvas notes and links: treat them as their working thoughts. Rules: never claim anything is official; everything you add is "not checked" or "my link" and the person confirms it at the owner\'s source. Keep the queue at or under '+CAP+' open questions. Name relationships with neutral verbs, never order words. Be brief, plain English, executive level. Use add_decision to propose a choice for the person to make, with options and arguments for and against. Use get_model to read the kinds, verbs and mapping strengths before adding items or links. Use get_standard to check what the research board standard says before advising on structure, labels, review or publishing. When you finish, say in two sentences what you changed and what is still unverified.';
// Base tools here; other modules add theirs with regTool or change one with editTool (10a).
function chatTools(){
 var find=findItem;
 return toolList([
  {name:'get_board',description:'Read the whole canvas: items, relationships, open questions, findings.',inputSchema:{type:'object',properties:{}},execute:function(){return boardJson()}},
  {name:'add_question',description:'Add a research question to the queue.',inputSchema:{type:'object',properties:{text:{type:'string'},why:{type:'string'}},required:['text']},execute:function(a){if(openQs().length>=CAP)throw new Error('Queue is full ('+CAP+').');return put('questions',uid(),{topic:T.id,text:str(a.text),why:str(a.why),state:'open',createdAt:now()}).then(function(){return 'added'})}},
  {name:'add_item',description:'Add a master data item as not checked. kind is one of the kinds in get_model (document, framework, term, plus any this workspace added). Give a plain definition and any other names (aka) when you know them. props holds other facts as key: value (a key that names one of the kind\'s fields in get_model is checked against its type). validFrom and validTo (YYYY-MM-DD) say when the fact itself is true; give them only when a source states them.',inputSchema:{type:'object',properties:{props:{type:'object'},definition:{type:'string'},aka:{type:'array',items:{type:'string'}},kind:{type:'string'},name:{type:'string'},code:{type:'string'},owner:{type:'string'},version:{type:'string'},asOf:{type:'string'},validFrom:{type:'string'},validTo:{type:'string'},note:{type:'string'}},required:['kind','name']},execute:function(a){
   var k=okKind(a.kind);if(find(a.name))throw new Error('Already on the canvas.');var sp=splitProps(k,a.props&&typeof a.props==='object'?a.props:{});
   var pre=KINDS.filter(function(y){return y[0]===k})[0][2],n=I.filter(function(i){return i.kind===k}).reduce(function(m,i){return Math.max(m,parseInt(String(i.ref).slice(1),10)||0)},0)+1;
   return put('items',uid(),Object.assign({topic:T.id,kind:k,ref:pre+n,name:str(a.name),code:str(a.code),owner:str(a.owner),version:str(a.version),asOf:str(a.asOf),url:'',impact:'Medium',status:'not checked',key:false,own:false,note:str(a.note),definition:str(a.definition),aka:akaList(a.aka),f:sp.f,props:sp.props,createdAt:now()},validRead(a))).then(function(){return 'added as not checked'})}},
  {name:'add_relationship',description:'Connect two existing items by name with a neutral verb (maps to, implements, supersedes, depends on, contains). Saved as my link. why is required (one sentence). For maps to, give strength: exact, close, broader, narrower or related. Give sourceUrl when a source backs the link, and validFrom or validTo (YYYY-MM-DD) when the source says the link holds only for a time.',inputSchema:{type:'object',properties:{from:{type:'string'},label:{type:'string'},to:{type:'string'},strength:{type:'string'},why:{type:'string'},sourceUrl:{type:'string'},validFrom:{type:'string'},validTo:{type:'string'}},required:['from','label','to','why']},execute:function(a){
   if(!str(a.why))throw new Error('Give why: one sentence on the reason for this link.');var f=find(a.from),t=find(a.to);if(!f||!t)throw new Error('Both items must already exist. Add them first.');if(ORDER_WORDS.test(a.label||''))throw new Error('That label implies an order.');
   return put('relations',uid(),Object.assign({topic:T.id,from:f.id,to:t.id,label:str(a.label),status:'my link',note:'added by assistant',strength:strengthOf(a.strength)?a.strength:'',why:str(a.why),sourceUrl:/^https:\/\//.test(str(a.sourceUrl))?str(a.sourceUrl):'',by:'claude',createdAt:now()},validRead(a))).then(function(){var w=relCheck(f,t,a.label,a.strength);return 'added as my link'+(w?'. Model warning: '+w:'')})}},
  {name:'add_plan',description:'Add a follow-up to the Plan.',inputSchema:{type:'object',properties:{priority:{type:'string'},action:{type:'string'},why:{type:'string'}},required:['action']},execute:function(a){return put('plans',uid(),{topic:T.id,pri:['High','Medium','Low'].indexOf(a.priority)>=0?a.priority:'Medium',action:str(a.action),why:str(a.why),where:'',when:'',status:'Open',note:'',createdAt:now()}).then(function(){return 'added'})}},
  {name:'research',description:'Run a live web search on one question. Returns a short finding, sources and suggested items. Sources are recorded automatically. Result is not checked.',inputSchema:{type:'object',properties:{question:{type:'string'}},required:['question']},execute:function(a){
   var p='Workspace: '+T.name+'. Question: '+str(a.question)+'\nPrefer the owner\'s own source. State only what search supports; say what you could not confirm. Return ONLY JSON: '+SCHEMA;
   return S.sample(p,{webSearch:true,modelTier:'default',cache:false}).then(function(res){var r=normResult(parseJson(res.text),res);return Promise.all(r.sources.map(function(x){return addSource(x.url,x.title,x.owner,'search')})).then(function(){return JSON.stringify({finding:r.finding,owner:r.owner,version:r.version,date:r.date,confidence:r.confidence,couldNotConfirm:r.couldNot,sources:r.sources.map(function(x){return x.url}),items:r.items})})})}}
 ,noteTool(),stdTool(),modelTool(),decisionTool()]);
}
function sendChat(text,listEl){
 if(!text||S.busy||!S.sample)return;
 S.busy=true;S.chat.push({role:'user',content:text});
 var bub=h('div',{class:'bub a',text:'Thinking\u2026'});S.bub=bub;listEl.append(h('div',{class:'bub u',text:text}),bub);
 var msgs=[{role:'user',content:CHAT_PRE+'\nTopic: '+T.name+'. Scope: '+JSON.stringify(T.w5||{})+'. Use get_board to see the current state.'},{role:'assistant',content:'Understood.'}].concat(S.chat.slice(-12));
 S.sample(msgs,{tools:chatTools(),modelTier:'complex',cache:false,onText:function(o){bub.textContent=o.text||'Thinking\u2026'}}).then(function(res){
  var t=(res&&res.text)||'';bub.textContent=t||'(no reply)';S.chat.push({role:'assistant',content:t||'(no reply)'});
 }).catch(function(e){bub.textContent=(e&&e.message)||'That failed.';S.chat.pop();handleErr(e)}).then(function(){S.busy=false;S.bub=null;var b=$('#chatSend');if(b)b.disabled=false});
}
regView('claude',{label:'Ask Claude',rank:45});
VIEWS.claude=function(){
 if(!T)return noTopic();
 var root=h('div',{class:'stack'});
 var list=h('div',{class:'chatlist'});
 S.chat.forEach(function(m){list.append(h('div',{class:'bub '+(m.role==='user'?'u':'a'),text:m.content}))});
 if(S.bub)list.append(S.bub);
 var ta=h('textarea',{id:'chatIn',rows:2,placeholder:'Ask Claude to research, add items, connect them, or plan. For example: "Find the current version and add it to the canvas."'});ta.value=S.draft;
 ta.addEventListener('input',function(){S.draft=ta.value});
 var send=h('button',{class:'btn primary',id:'chatSend',type:'button',disabled:!S.sample||S.busy,text:'Send',onclick:function(){var t=ta.value.trim();if(!t)return;ta.value='';S.draft='';send.disabled=true;sendChat(t,list)}});
 ta.addEventListener('keydown',function(e){if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();send.click()}});
 root.append(sec('Ask Claude',h('p',{class:'sowhat',text:'Claude can read the canvas, search the web, and add questions, items, relationships and plan rows. It cannot mark anything official.'}),list,h('div',{class:'row',style:'margin-top:10px;align-items:flex-end'},h('div',{style:'flex:1;min-width:220px'},ta),send),h('p',{class:'small mute',text:'Send with the button, or Ctrl or Cmd plus Enter. The conversation is kept only while this page is open; the canvas changes are saved.'})));
 return root;
};
