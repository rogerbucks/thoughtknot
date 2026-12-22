/* ---------- vocabularies (spec/17): a library of vocabularies joined by mappings ----------
 A vocabulary is a workspace with `vocab` set, so its concepts are its items.
 A workspace names one home vocabulary and read-only references in topic.vocabs.
 Vocabularies sit on shelves (Global, a client, or one workspace) and resolve nearest shelf first.
 Each reference has a version policy: Upgrade on review (default), Follow latest or Fixed.
 Concepts from Obsidian stay private until the owner releases them. */
var VPOL=[['review','Upgrade on review'],['follow','Follow latest'],['fixed','Fixed']];
var VSRC=[['public','Public source'],['own','Written here'],['obsidian','From Obsidian (private)']];
var QUOTE_MAX=400;
function isVocab(t){return !!(t&&t.vocab)}
// every workspace record, vocabularies included: the workspace lists leave vocabularies out
function allTopics(){var l=[].concat((typeof SH!=='undefined'&&SH.p&&SH.p.topics)||[],(typeof SH!=='undefined'&&SH.s&&SH.s.topics)||[],S.topics||[]),seen={};
 return l.filter(function(t){if(!t||seen[t.id])return false;seen[t.id]=1;return true})}
function vocabList(){return allTopics().filter(isVocab)}
function vocabById(id){return allTopics().find(function(t){return t.id===id&&isVocab(t)})||null}
function vocabsOf(t){var v=(t&&t.vocabs)||{};return {home:v.home||'',refs:(v.refs||[]).filter(function(r){return r&&r.id})}}
function conceptsOf(vid){return (S.items||[]).filter(function(i){return i.topic===vid})}
function conceptById(id){return (S.items||[]).find(function(i){return i.id===id})||null}
function vLabel(i){return i?(i.name+(i.qual?' ('+i.qual+')':'')):''}
/* the vocabularies a workspace reads, home first, then references in their order (73b sorts them by shelf) */
function vocabOrder(t){var v=vocabsOf(t),ids=[];if(v.home)ids.push(v.home);v.refs.forEach(function(r){if(ids.indexOf(r.id)<0)ids.push(r.id)});return ids.filter(vocabById)}
function wordMatches(i,w){w=String(w||'').toLowerCase().trim();if(!w)return false;return String(i.name||'').toLowerCase()===w||akaList(i.aka).some(function(a){return a.toLowerCase()===w})}
function termCandidates(word,t){var out=[],home=vocabsOf(t||T).home;vocabOrder(t||T).forEach(function(vid){conceptsOf(vid).forEach(function(i){if(wordMatches(i,word))out.push({item:i,vocab:vocabById(vid),home:vid===home})})});return out}
/* sharing label: Obsidian content is private until the owner releases it */
function feedType(id){var f=(S.feeds||[]).find(function(x){return x.id===id});return f?f.type:''}
function fromObsidian(i){return !!(i&&i.ext&&feedType(i.ext.feed)==='obsidian')}
// Items read from a vault follow the vault privacy rule (vpHeld, cleared item by item). Others are held when
// their vocabulary is from Obsidian and not released, or a data source brought them from Obsidian.
function shareBlocked(i){if(!i||i.released)return false;var vt=vocabById(i.topic);if(vt&&vt.vocab.sourceKind==='obsidian'&&!vt.vocab.released)return true;
 if(typeof vpFrom==='function'&&vpFrom(i))return vpHeld(i);return fromObsidian(i)}
// held here and not already reported by the vault privacy rule
function vocabHeld(i){return shareBlocked(i)&&!(typeof vpHeld==='function'&&vpHeld(i))}
function srcLabel(t){var k=(t&&t.vocab&&t.vocab.sourceKind)||'own';return (VSRC.filter(function(x){return x[0]===k})[0]||VSRC[1])[1]+(k==='obsidian'&&t.vocab.released?', released':'')}
/* version policies: what a reference holds and whether an upgrade waits */
function refState(r){var vt=vocabById(r.id);if(!vt)return {gone:true};var cur=vt.vocab.version||'';var pol=r.policy||'review';
 if(pol==='follow')return {pol:pol,held:cur,cur:cur,waits:false};return {pol:pol,held:r.version||'',cur:cur,waits:pol==='review'&&(r.version||'')!==cur}}
function usedBy(t,vid){var ws=(S.items||[]).filter(function(i){return i.topic===t.id}),rs=(S.rels||[]).filter(function(r){return r.topic===t.id});
 return conceptsOf(vid).filter(function(c){return rs.some(function(r){return r.from===c.id||r.to===c.id})||ws.some(function(i){return i.term===c.id||wordMatches(c,i.name)})})}
function upgradeImpact(t,r){var since=r.at||0;return usedBy(t,r.id).filter(function(c){return (c.updatedAt||0)>since})}
function upgradesWaiting(t){return vocabsOf(t).refs.filter(function(r){return refState(r).waits})}
function saveVocabs(v){return patch('topics',T.id,{vocabs:{home:v.home||'',refs:v.refs.map(function(r){return {id:r.id,policy:r.policy||'review',version:r.version||'',at:r.at||0}})}})}
function setHome(vid){var v=vocabsOf(T);v.home=vid;v.refs=v.refs.filter(function(r){return r.id!==vid});return saveVocabs(v)}
function addRef(vid){var v=vocabsOf(T),vt=vocabById(vid);if(!vt)return Promise.reject(new Error('No such vocabulary.'));if(vid===v.home||v.refs.some(function(r){return r.id===vid}))return Promise.resolve();
 v.refs.push({id:vid,policy:'review',version:vt.vocab.version||'',at:now()});return saveVocabs(v)}
function setPolicy(vid,pol){var v=vocabsOf(T);v.refs.forEach(function(r){if(r.id===vid){r.policy=pol;if(pol==='follow'){var vt=vocabById(vid);r.version=vt?vt.vocab.version||'':'';r.at=now()}}});return saveVocabs(v)}
function approveUpgrade(vid){var v=vocabsOf(T),vt=vocabById(vid);v.refs.forEach(function(r){if(r.id===vid&&vt){r.version=vt.vocab.version||'';r.at=now()}});return saveVocabs(v)}
function dropRef(vid){var v=vocabsOf(T);if(v.home===vid)v.home='';v.refs=v.refs.filter(function(r){return r.id!==vid});return saveVocabs(v)}
function newVocab(v){if(!str(v.name).trim())throw new Error('Name the vocabulary.');if(v.source&&!/^https:\/\//.test(v.source))throw new Error('The source link must start with https://');
 var id=uid();return put('topics',id,{name:v.name.trim(),vocab:Object.assign(shelfFields(v.shelf||defaultShelf(T)),{owner:str(v.owner),version:str(v.version),source:str(v.source),sourceKind:v.sourceKind||'own',released:false,roles:{owners:[S.me||''].filter(Boolean),editors:[],viewers:[]}}),w5:{},asOf:'',rules:[],reviewers:[],createdAt:now()}).then(function(){return id})}
function vocabForm(t){var x=(t&&t.vocab)||{};formModal(t?'Vocabulary details':'New vocabulary',[{id:'name',label:'Name',value:t?t.name:'',placeholder:'ISO/IEC 27000 terms'},{id:'owner',label:'Owner',value:x.owner||''},{id:'version',label:'Version',value:x.version||''},
 {id:'source',label:'Source link',type:'url',value:x.source||'',placeholder:'https://'},{id:'sourceKind',label:'Where it comes from',type:'select',options:VSRC,value:x.sourceKind||'own'}].concat(t?[]:[{id:'shelf',label:'Shelf',type:'select',options:shelfOptions(T),value:defaultShelf(T)}]),t?'Save':'Create',function(v){
 if(!t)return newVocab(v).then(function(){toast('Vocabulary created. It is private until you share it.');libraryPanel()});
 if(!v.name)throw new Error('Name the vocabulary.');if(v.source&&!/^https:\/\//.test(v.source))throw new Error('The source link must start with https://');
 return patch('topics',t.id,{name:v.name,vocab:Object.assign({},x,{owner:v.owner,version:v.version,source:v.source,sourceKind:v.sourceKind})}).then(function(){libraryPanel()})})}
function formModal(title,fields,submit,fn){modal(title,formEl(fields,submit,fn))}
function releaseVocab(t){if(writeSrc()!=='you')return Promise.reject(new Error('Only a person can release Obsidian content.'));return patch('topics',t.id,{vocab:Object.assign({},t.vocab,{released:true})})}
/* the disambiguation picker: candidates for one word, nearest shelf first */
function termPicker(word,onPick){var cs=termCandidates(word,T),use=function(c){return function(){dlg.close();onPick(c.item)}};
 modal('Which "'+word+'"?',h('div',{class:'stack'},cs.length?h('ul',{class:'vpick'},cs.map(function(c){return h('li',null,h('b',{text:vLabel(c.item)}),' ',h('span',{class:'small mute',text:c.vocab.name+' \u00b7 '+shelfLabel(c.vocab)+(c.home?' (home)':'')}),
  c.item.definition?h('div',{class:'small',text:trunc(c.item.definition,200)+(c.item.clause?' ['+c.item.clause+']':'')}):null,onPick?btn('Use this',use(c)):null)})):h('p',{class:'empty',text:'No vocabulary of this workspace has that word.'}),
  onPick&&cs.length?h('div',{class:'acts'},talkBtn(function(){var its=cs.map(function(c){return c.item});return {key:'term'+word,title:'Which "'+word+'"?',about:'One word with a meaning in more than one place',items:its,details:ctxAllFacts(its.slice(0,10)),choices:cs.map(function(c){return {label:vLabel(c.item)+', '+c.vocab.name,run:use(c)}})}})):null))}
function libraryPanel(){var vs=vocabList(),mine=vocabsOf(T),waits=T?upgradesWaiting(T):[];
 var users=function(vid){return (S.topics||[]).filter(function(t){var v=vocabsOf(t);return v.home===vid||v.refs.some(function(r){return r.id===vid})}).map(function(t){return t.name})};
 var lookup=h('input',{id:'v_word','aria-label':'Word to look up',placeholder:'A word, such as incident'});
 modal('Vocabularies',h('div',{class:'stack'},
  h('p',{class:'small mute',text:'Each vocabulary is a workspace of concepts with an owner, a version and a source. A workspace has one home vocabulary and read-only references. Words resolve from its local terms, then its client\'s shelf, then Global.'}),
  T&&isVocab(T)?h('div',{class:'row'},h('b',{text:'This workspace is a vocabulary: '+srcLabel(T)+(T.vocab.version?', version '+T.vocab.version:'')}),btn('Details',function(){vocabForm(T)}),btn('Roles',function(){rolesForm(T)}),h('span',{class:'pill',text:'You: '+vRole(T)}),
   T.vocab.sourceKind==='obsidian'&&!T.vocab.released?btn('Release for sharing',guard(function(){return releaseVocab(T).then(function(){toast('Released. It can now be shared and exported.');libraryPanel()})})):null):null,
  vs.length?tbl(['Vocabulary','Shelf','Owner','Version','Source','Concepts','Used by',''],vs.map(function(t){var isHome=mine.home===t.id,isRef=mine.refs.some(function(r){return r.id===t.id}),may=T&&t.id!==T.id&&vocabAllowed(t,T);
   return h('tr',null,td(h('b',{text:t.name})),td(shelfLabel(t)),td(t.vocab.owner||'\u2013'),td(t.vocab.version||'\u2013'),td(srcLabel(t)),td(String(conceptsOf(t.id).length)),td(users(t.id).join(', ')||'\u2013'),
    td(h('div',{class:'acts'},btn('Open',function(){dlg.close();S.topicId=t.id;save();pick();go('data')}),may&&!isHome?btn('Use as home',guard(function(){return setHome(t.id).then(libraryPanel)})):null,
     may&&!isHome&&!isRef?btn('Add as reference',guard(function(){return addRef(t.id).then(libraryPanel)})):null)))})):h('p',{class:'empty',text:'No vocabularies yet.'}),
  btn('New vocabulary',function(){vocabForm(null)},'primary'),
  T?h('div',null,h('h3',{text:'This workspace reads'}),!mine.home&&!mine.refs.length?h('p',{class:'empty',text:'No vocabularies yet. Pick a home vocabulary above.'}):
   tbl(['Vocabulary','Role','Policy','Holds',''],[mine.home?h('tr',null,td(vocabById(mine.home)?vocabById(mine.home).name:'(missing)'),td('Home'),td('\u2013'),td((vocabById(mine.home)||{vocab:{}}).vocab.version||'latest'),td(btn('Remove',guard(function(){return dropRef(mine.home).then(libraryPanel)}))) ):null].concat(mine.refs.map(function(r){var s=refState(r),vt=vocabById(r.id);
    var sel=h('select',{'aria-label':'Version policy for '+(vt?vt.name:r.id)},VPOL.map(function(p){var o=h('option',{value:p[0],text:p[1]});if(p[0]===(r.policy||'review'))o.selected=true;return o}));sel.onchange=function(){setPolicy(r.id,sel.value).then(libraryPanel).catch(handleErr)};talkSelect(sel,function(){return {title:'Version policy for '+(vt?vt.name:r.id),about:'What happens when this vocabulary gets a new version'}});
    return h('tr',null,td(vt?vt.name:'(missing)'),td('Reference'),td(sel),td(s.gone?'gone':(s.held||'\u2013')+(s.held!==s.cur?' (latest '+(s.cur||'\u2013')+')':'')),td(btn('Remove',guard(function(){return dropRef(r.id).then(libraryPanel)}))))})).filter(Boolean))):null,
  waits.length?h('div',null,h('h3',{text:'Upgrades waiting ('+waits.length+')'}),h('ul',{class:'vpick'},waits.map(function(r){var vt=vocabById(r.id),s=refState(r),imp=upgradeImpact(T,r);
   return h('li',null,h('b',{text:vt.name+': '+(s.held||'\u2013')+' \u2192 '+(s.cur||'\u2013')}),h('div',{class:'small',text:imp.length?'Changed concepts this workspace uses: '+imp.map(vLabel).join(', '):'No concept this workspace uses has changed.'}),ctxRow(imp.slice(0,4)),
    h('div',{class:'acts'},talkActs([{label:'Approve upgrade',cls:'primary',run:guard(function(){return approveUpgrade(r.id).then(function(){toast('Upgraded.');libraryPanel()})})}],function(){return {key:'up'+r.id+(s.cur||''),title:'Move '+vt.name+' from version '+(s.held||'none')+' to '+(s.cur||'none')+'?',about:'A vocabulary this workspace reads has a new version',items:imp,details:['Changed concepts used here: '+(imp.map(vLabel).join(', ')||'none')].concat(ctxAllFacts(imp.slice(0,8)))}})))}))):null,
  T?h('div',null,h('h3',{text:'Look up a word'}),h('div',{class:'row'},lookup,btn('Look up',function(){if(lookup.value.trim())termPicker(lookup.value.trim())}))):null))}
/* concept fields on the item form, in a vocabulary: qualifier and clause; elsewhere: which concept a word means */
function vocabInputs(kind,it){if(!T)return [];if(isVocab(T))return [{id:'qual',label:'Qualifier (whose sense)',value:it?it.qual||'':'',placeholder:'ISO 27035',hint:'Shown as "Name (Qualifier)" where two meanings could be confused.'},{id:'clause',label:'Clause',value:it?it.clause||'':'',placeholder:'3.4'}];
 var cs=it?termCandidates(it.name,T):[];if(!cs.length)return [];return [{id:'term',label:'Means (from your vocabularies)',type:'select',options:[['','Not linked']].concat(cs.map(function(c){return [c.item.id,vLabel(c.item)+' \u2013 '+c.vocab.name+(c.home?' (home)':'')]})),value:it.term||''}]}
function readVocab(v){if(!T)return {};if(isVocab(T)){var k=T.vocab.sourceKind||'own';if(k!=='own'&&String(v.definition||'').length>QUOTE_MAX)throw new Error('Quote at most '+QUOTE_MAX+' characters of someone else\'s definition, and give the clause.');return {qual:str(v.qual).trim(),clause:str(v.clause).trim()}}
 return v.term!=null?{term:v.term||''}:{}}
/* Claude reads the vocabularies before research */
function vocabTool(){return {name:'get_vocabulary',description:'Read this workspace\'s vocabularies before research: nearest shelf first (this workspace\'s local terms, then its client\'s shelf, then Global). Give word to get every concept that word can mean, nearest first; use the first sense unless the text clearly means another, and say which you picked.',
 inputSchema:{type:'object',properties:{word:{type:'string'}}},execute:function(a){
  var row=function(c){return {name:c.name,qual:c.qual||'',aka:akaList(c.aka),definition:c.definition||'',clause:c.clause||'',source:c.url||'',status:c.status||'not checked'}};
  if(a&&a.word)return JSON.stringify(termCandidates(a.word,T).map(function(c){return Object.assign(row(c.item),{vocabulary:c.vocab.name,shelf:shelfLabel(c.vocab),home:c.home})}));
  return JSON.stringify(vocabOrder(T).map(function(vid){var vt=vocabById(vid);return {vocabulary:vt.name,shelf:shelfLabel(vt),home:vid===vocabsOf(T).home,version:vt.vocab.version||'',concepts:conceptsOf(vid).slice(0,300).map(row)}}))}}}
regTool(function(){return vocabTool()});
CHAT_PRE+=' Before research, call get_vocabulary and use its terms; when a word has several meanings, pick the nearest shelf\'s (local, then client, then Global) unless the text clearly means another, and say which.';
/* exports say what they held back, so nothing private leaves silently */
(function(){var xb=xBlocks;xBlocks=function(scope){var B=xb(scope),n=I.filter(vocabHeld).length;if(n)B.push({p:'Held back '+n+' private record'+(n===1?'':'s')+' from Obsidian. The owner can release them in Vocabularies.'});return B}})();
/* roles per vocabulary: owners approve (version, release, roles), editors draft concepts, viewers read and comment.
 Checked on every save through guardWrite, so a Claude or sync write cannot step round them.
 Named people are a recorded intention: the store still shares by role (spec/17). */
function vRoles(vt){var r=(vt&&vt.vocab&&vt.vocab.roles)||{};return {owners:r.owners||[],editors:r.editors||[],viewers:r.viewers||[]}}
function vRole(vt,who){var r=vRoles(vt);who=who||S.me;if(!r.owners.length)return 'owner';if(r.owners.indexOf(who)>=0)return 'owner';if(r.editors.indexOf(who)>=0)return 'editor';return 'viewer'}
var VOWNER_KEYS=['version','released','roles','sourceKind'];
function vocabWriteCheck(c,id,o,partial){
 if(c==='topics'){var vt=vocabById(id);if(!vt||!o.vocab)return;var old=vt.vocab,role=vRole(vt);
  var touched=VOWNER_KEYS.filter(function(k){return JSON.stringify(old[k]===undefined?null:old[k])!==JSON.stringify(o.vocab[k]===undefined?null:o.vocab[k])});
  if(touched.length&&role!=='owner')throw IntegrityError('Only an owner of this vocabulary can change its '+touched.join(', ')+'.','role');
  if(o.vocab.released&&!old.released&&writeSrc()!=='you')throw IntegrityError('Only a person can release Obsidian content.','trust');return}
 if(c==='items'){var tid=o.topic||((S.items||[]).find(function(i){return i.id===id})||{}).topic,v2=vocabById(tid);if(!v2)return;
  if(vRole(v2)==='viewer')throw IntegrityError('You can read this vocabulary but not change it. Ask an owner to make you an editor.','role');
  if(o.status==='official'&&vRole(v2)!=='owner')throw IntegrityError('Only an owner of this vocabulary can confirm its concepts.','role')}}
(function(){var gw=guardWrite;guardWrite=function(c,id,o,partial){try{vocabWriteCheck(c,id,o,partial)}catch(e){return Promise.reject(e)}return gw(c,id,o,partial)}})();
function rolesForm(vt){var r=vRoles(vt),names=function(a){return a.map(function(u){return whoName(u)}).join(', ')};
 modal('Roles: '+vt.name,h('div',{class:'stack'},h('p',{class:'small mute',text:'Owners approve versions, releases and roles. Editors draft concepts. Viewers read and comment. Today anyone who can open a shared vocabulary can read it: roles decide who may change it.'}),
  tbl(['Role','People'],[['Owners',names(r.owners)],['Editors',names(r.editors)],['Viewers',names(r.viewers)]].map(function(x){return h('tr',null,td(x[0]),td(x[1]||'\u2013'))})),
  formEl([{id:'who',label:'Person',type:'select',options:Object.keys(S.names||{}).map(function(u){return [u,S.names[u]]})},{id:'role',label:'Role',type:'select',options:[['editors','Editor'],['owners','Owner'],['viewers','Viewer']]}],'Add',function(v){if(!v.who)throw new Error('Pick a person.');
   var nr={owners:r.owners.filter(function(u){return u!==v.who}),editors:r.editors.filter(function(u){return u!==v.who}),viewers:r.viewers.filter(function(u){return u!==v.who})};nr[v.role].push(v.who);
   if(!nr.owners.length)throw new Error('A vocabulary needs at least one owner.');return patch('topics',vt.id,{vocab:Object.assign({},vt.vocab,{roles:nr})}).then(function(){setTimeout(function(){rolesForm(vocabById(vt.id))},50);return false})})))}
