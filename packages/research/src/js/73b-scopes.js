/* ---------- vocabulary shelves (spec/17): Global, one shelf per client, local terms per workspace ----------
 A vocabulary sits on one shelf. vocab.scope is global, client (with vocab.client) or local (with vocab.ws).
 A vocabulary with no scope is on the Global shelf. A workspace names its client in topic.client.
 A workspace reads Global, its own client's shelf and its own local terms, nothing else.
 Words resolve local first, then client, then Global; inside a shelf the home vocabulary comes first.
 Client names live in the person's own settings, so they never travel with shared data. */
var VRANK={local:0,client:1,global:2};
function vScope(vt){var v=(vt&&vt.vocab)||{};return v.scope==='client'&&v.client?'client':v.scope==='local'&&v.ws?'local':'global'}
function topicAny(id){return allTopics().find(function(t){return t.id===id})||null}
function wsClient(t){return (t&&!isVocab(t)&&t.client)||''}
function clientList(){var l=userSet('clients');return Array.isArray(l)?l.filter(function(c){return c&&c.id}):[]}
function clientName(id){var c=clientList().find(function(x){return x.id===id});return c?c.name:'Client '+String(id||'').slice(0,6)}
/* where a reader stands: its client and its workspace (a vocabulary on a local shelf stands in its workspace) */
function ctxOf(t){if(!t)return {client:'',ws:''};if(!isVocab(t))return {client:wsClient(t),ws:t.id};var s=vScope(t);
 if(s==='client')return {client:t.vocab.client,ws:''};if(s==='local')return {client:wsClient(topicAny(t.vocab.ws)),ws:t.vocab.ws};return {client:'',ws:''}}
function visibleFrom(vt,c){if(!vt)return false;var s=vScope(vt);if(s==='global')return true;if(s==='client')return !!c.client&&vt.vocab.client===c.client;return !!c.ws&&vt.vocab.ws===c.ws}
function vocabAllowed(vt,t){if(!vt)return false;if(t&&t.id===vt.id)return true;return visibleFrom(vt,ctxOf(t))}
/* two vocabularies may be linked when either one can see the other: never across two clients */
function crossOk(a,b){return !a||!b||vocabAllowed(a,b)||vocabAllowed(b,a)}
function shelfLabel(vt){var s=vScope(vt);if(s==='client')return clientName(vt.vocab.client);if(s==='local')return 'Local: '+((topicAny(vt.vocab.ws)||{}).name||'a workspace');return 'Global'}
function shelfOptions(t){var o=[['global','Global']].concat(clientList().map(function(c){return ['client:'+c.id,c.name]}));
 var w=t&&!isVocab(t)?t:null;if(w)o.push(['local:'+w.id,'Local to '+w.name]);return o}
function shelfOf(vt){var s=vScope(vt);return s==='client'?'client:'+vt.vocab.client:s==='local'?'local:'+vt.vocab.ws:'global'}
function shelfFields(key){var p=String(key||'global').split(':'),s=p[0];return s==='client'&&p[1]?{scope:'client',client:p[1],ws:''}:s==='local'&&p[1]?{scope:'local',client:'',ws:p[1]}:{scope:'global',client:'',ws:''}}
/* the shelf a new vocabulary starts on: the client's when the work is for a client, so client terms never land on Global */
function defaultShelf(t){var c=wsClient(t);return c?'client:'+c:'global'}
/* resolve order: local, then client, then Global; walls drop anything the workspace may not read */
(function(){var vo=vocabOrder;vocabOrder=function(t){var w=t||T,ids=vo.apply(this,arguments).filter(function(id){return vocabAllowed(vocabById(id),w)});
 return ids.map(function(id,i){return [id,i]}).sort(function(a,b){return VRANK[vScope(vocabById(a[0]))]-VRANK[vScope(vocabById(b[0]))]||a[1]-b[1]}).map(function(x){return x[0]})}})();
function readsVocab(t,vid){var v=vocabsOf(t);return v.home===vid||v.refs.some(function(r){return r.id===vid})}
function vocabIdsOf(t){var v=vocabsOf(t);return [v.home].concat(v.refs.map(function(r){return r.id})).filter(Boolean)}
function namesOf(l){return l.map(function(t){return t.name}).join(', ')}
/* walls, checked on every write so Claude, sync and imports cannot step round them */
function shelfMoveCheck(id,o,old){var nv={id:id,vocab:o.vocab};if(!old||!old.vocab)return;
 if(shelfOf(old)===shelfOf(nv))return;
 if(writeSrc()!=='you')throw IntegrityError('Only a person can move a vocabulary to another shelf.','trust');
 var bad=allTopics().filter(function(t){return !isVocab(t)&&readsVocab(t,id)&&!vocabAllowed(nv,t)});
 if(bad.length)throw IntegrityError('Moving it would break a wall: '+namesOf(bad)+' read'+(bad.length===1?'s':'')+' it. Remove it from '+(bad.length===1?'that workspace':'those workspaces')+' first.','wall')}
function wsReadCheck(id,o,old){var t=Object.assign({},old||{},o,{id:id});if(isVocab(t))return;
 if('client' in o&&old&&(old.client||'')!==(o.client||'')&&writeSrc()!=='you')throw IntegrityError('Only a person can move a workspace to another client.','trust');
 if(!('client' in o)&&!o.vocabs)return;
 var bad=vocabIdsOf(t).map(vocabById).filter(function(vt){return vt&&!vocabAllowed(vt,t)});
 if(bad.length)throw IntegrityError(namesOf(bad)+(bad.length===1?' is':' are')+' on another shelf. A workspace reads Global, its own client\'s shelf and its own local terms.','wall')}
function scopeWriteCheck(c,id,o){if(!o)return;
 if(c==='topics'){var old=topicAny(id);if(o.vocab)shelfMoveCheck(id,o,old);wsReadCheck(id,o,old);return}
 if(c==='relations'){var a=conceptById(o.from),b=conceptById(o.to);if(!a||!b)return;
  if(!crossOk(vocabById(a.topic),vocabById(b.topic)))throw IntegrityError('These concepts sit on two different client shelves. Map each one to Global instead.','wall');return}
 if(c==='items'&&o.term){var cn=conceptById(o.term),tid=o.topic||((S.items||[]).find(function(i){return i.id===id})||{}).topic,w=topicAny(tid);
  if(cn&&w&&!vocabAllowed(vocabById(cn.topic),w))throw IntegrityError('That term is on another shelf, so this workspace cannot use it.','wall')}}
// through the write gateway, so single saves and many-record changes meet the same walls
gw.guard(function(w){if(w.kind!=='del')scopeWriteCheck(w.c,w.id,w.data)});
/* vocabularies live in the Library, not in the workspace lists; opening one still works */
var pickBeforeShelves=pick;
pick=function(){var want=S.wantTopic||S.topicId,vt=vocabById(want);
 S.topics=(S.topics||[]).filter(function(t){return !isVocab(t)});
 if(vt&&(S.topicId===vt.id||S.wantTopic===vt.id)){S.topics=S.topics.filter(function(t){return !t.scratch});
  S.topicId=vt.id;S.wantTopic='';T=vt;applyTopicModel(T);
  var mine=function(a){return (a||[]).filter(function(o){return o.topic===vt.id})};
  I=mine(S.items);R=mine(S.rels);Q=mine(S.qs);P=mine(S.plans);SR=mine(S.srcs);RV=mine(S.revs);EL=mine(S.els);LY=mine(S.lay);PG=mine(S.pgs);CN=mine(S.cns);CM=mine(S.cms);
  applyWsSettings();return}
 return pickBeforeShelves.apply(this,arguments)};
/* clients: a name in the person's settings; a workspace picks one, and its shelf opens to it */
function addClient(name){name=str(name).trim();if(!name)return Promise.reject(new Error('Name the client.'));
 if(clientList().some(function(c){return c.name.toLowerCase()===name.toLowerCase()}))return Promise.reject(new Error('There is already a client called '+name+'.'));
 var id=uid();return Promise.resolve(saveUser({clients:clientList().concat([{id:id,name:name}])})).then(function(){return id})}
function setWsClient(cid){if(!T||isVocab(T))return Promise.resolve();return patch('topics',T.id,{client:cid||''})}
function moveShelf(vt,key){return patch('topics',vt.id,{vocab:Object.assign({},vt.vocab,shelfFields(key))})}
function shelvesPanel(){var cs=clientList(),vs=vocabList(),c=wsClient(T);
 var sel=h('select',{id:'v_client','aria-label':'Client for this workspace'},[['','No client']].concat(cs.map(function(x){return [x.id,x.name]})).map(function(p){var op=h('option',{value:p[0],text:p[1]});if(p[0]===c)op.selected=true;return op}));
 sel.onchange=function(){setWsClient(sel.value).then(function(){toast(sel.value?'This workspace now reads the '+clientName(sel.value)+' shelf.':'This workspace now reads Global only.');shelvesPanel()}).catch(function(e){handleErr(e);shelvesPanel()})};
 var row=function(vt){var s=h('select',{'aria-label':'Shelf for '+vt.name},shelfOptions(T).concat(vScope(vt)==='local'&&!shelfOptions(T).some(function(o){return o[0]===shelfOf(vt)})?[[shelfOf(vt),shelfLabel(vt)]]:[]).map(function(p){var op=h('option',{value:p[0],text:p[1]});if(p[0]===shelfOf(vt))op.selected=true;return op}));
  s.onchange=function(){moveShelf(vt,s.value).then(function(){toast(vt.name+' moved to '+shelfLabel(vocabById(vt.id))+'.');shelvesPanel()}).catch(function(e){handleErr(e);shelvesPanel()})};
  return h('tr',null,td(h('b',{text:vt.name})),td(s),td(vRole(vt)==='owner'?'You own it':'Owner only'))};
 modal('Shelves',h('div',{class:'stack'},
  h('p',{class:'small mute',text:'Global holds public standards. Each client has a private shelf that no other client\'s workspace can read. Local terms belong to one workspace. Words resolve from local, then client, then Global.'}),
  T&&!isVocab(T)?h('div',{class:'row'},h('label',{for:'v_client',text:'Client for '+T.name}),sel):null,
  formEl([{id:'name',label:'New client',placeholder:'Client name'}],'Add client',function(v){return addClient(v.name).then(function(){setTimeout(shelvesPanel,50);return false})}),
  vs.length?tbl(['Vocabulary','Shelf',''],vs.slice().sort(function(a,b){return VRANK[vScope(a)]-VRANK[vScope(b)]||shelfLabel(a).localeCompare(shelfLabel(b))||a.name.localeCompare(b.name)}).map(row)):h('p',{class:'empty',text:'No vocabularies yet.'}),
  btn('Back to the Library',function(){libraryPanel()})))}
(function(){var lp=libraryPanel;libraryPanel=function(){lp.apply(this,arguments);var st=dlg.querySelector('.stack');if(st)st.insertBefore(btn('Shelves and clients',shelvesPanel),st.children[1]||null)}})();
