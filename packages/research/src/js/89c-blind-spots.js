/* ---------- blind spots: knowns, unknowns and new research areas (spec/27) ----------
 The Blind spots view sorts what the workspace knows into five kinds of knowing. Four are the
 known/unknown grid; the fifth, false knowns, is what is held as sure but stands on broken or no ground.
 The page computes what it can. Claude looks through creative lenses (inversion, pre-mortem, another
 field and more) for what nobody has thought of. Its finds are proposals on topic.probes, never records.
 Bridges are links that might open a new research area: items in separate clusters that share words,
 and items with shared neighbours but no link. A person's Accept turns a proposal into a record, with Undo. */
var PROBE_MAX=300,PROBE_TYPES=['question','thesis','assumption','area'];
var LENSES=[['hidden','Hidden assumptions','What does this work take for granted without saying so?'],
 ['inversion','Inversion','What if the opposite of each thesis were true?'],
 ['premortem','Pre-mortem','A year from now this research turned out wrong. What went wrong?'],
 ['outsider','Another field','How would another discipline or industry see this?'],
 ['voices','Unheard voices','Whose view is missing: users, opponents, regulators, the people affected?'],
 ['second','Second-order effects','What happens after what happens?'],
 ['extremes','Extremes and scale','What changes at ten times the size, or at zero?'],
 ['time','Past and future','How did this look ten years ago, and how will it look in ten?'],
 ['sceptic','The sceptic','What would a hostile reviewer attack first?'],
 ['areas','New research areas','Which links here could open a whole new area worth researching?']];
var QUADS=[['kk','Known knowns','Settled true, or confirmed at the owner\'s source.'],
 ['ku','Known unknowns','Open theses, assumptions not yet checked, and open questions.'],
 ['uk','Unknown knowns','Known here but not used: items nothing links to, and assumptions nobody wrote down.'],
 ['uu','Unknown unknowns','What nobody has asked yet. Unasked scope questions, and what the lenses turn up.'],
 ['fk','False knowns','Held as sure, but standing on broken ground or on nothing at all.']];
var STOP='about after also among and are been before being between both but can could does each for from have into its more most must not only other over same such than that the their them then there these they this those through under used uses using very was were what when where which while with within without would your'.split(' ');
function probesOf(t){return Array.isArray(t&&t.probes)?t.probes:[]}
function lensName(id){var l=LENSES.filter(function(x){return x[0]===id})[0];return l?l[1]:id}
function cleanProbe(p){return {id:p.id||uid(),lens:str(p.lens).slice(0,20),type:PROBE_TYPES.indexOf(p.type)>=0||p.type==='bridge'?p.type:'question',quad:['uk','uu','fk'].indexOf(p.quad)>=0?p.quad:'uu',
 text:str(p.text).trim().slice(0,300),why:str(p.why).slice(0,400),touches:arr(p.touches).filter(function(x){return typeof x==='string'}).slice(0,6),key:str(p.key).slice(0,80),
 state:['new','accepted','dismissed'].indexOf(p.state)>=0?p.state:'new',by:p.by==='claude'?'claude':'you',at:p.at||now(),made:p.made&&typeof p.made==='object'?{c:str(p.made.c),id:str(p.made.id)}:null}}
function saveProbes(list){var t=T,clean=list.map(cleanProbe);clean=clean.filter(function(p){return p.state==='new'}).concat(clean.filter(function(p){return p.state!=='new'})).slice(0,PROBE_MAX);
 return patch('topics',t.id,{probes:clean}).then(function(r){t.probes=clean;return r})}
/* ---------- integrity: Claude may only add new proposals ---------- */
function probesCheck(c,id,o){if(c!=='topics'||!o||!('probes' in o))return;if(!Array.isArray(o.probes))throw IntegrityError('Proposals must be a list.');if(o.probes.length>PROBE_MAX)throw IntegrityError('At most '+PROBE_MAX+' proposals.');
 if(writeSrc()==='you')return;var old={};probesOf(recNow('topics',id)||(T&&T.id===id?T:null)).forEach(function(p){old[p.id]=p.state});
 o.probes.forEach(function(p){if(old[p.id]?p.state!==old[p.id]:p.state!=='new')throw IntegrityError('Only a person can accept or dismiss a proposal.','trust')})}
(function(){var gw=guardWrite;guardWrite=function(c,id,o,partial){try{probesCheck(c,id,o)}catch(e){return Promise.reject(e)}return gw.apply(this,arguments)}})();
/* ---------- the five kinds of knowing, computed ---------- */
function linkedIds(){var m={};R.forEach(function(r){m[r.from]=1;m[r.to]=1});EL.forEach(function(e){if(e.type==='note'){if(e.itemId)m[e.itemId]=1;arr(e.itemIds).forEach(function(x){m[x]=1})}});return m}
function knowing(){var memo={},ln=linkedIds(),sh=shaken(),oc=overconfident(),ub=unbacked(),pr=probesOf(T).filter(function(p){return p.state==='new'});
 var w5=T.w5||{},gaps=['who','what','when','where','why','how'].filter(function(k){return !str(w5[k]).trim()});
 return {kk:claims().filter(function(c){return TRUE_STATES.indexOf(vState(c))>=0}).map(function(c){return c.name}).concat(I.filter(function(i){return !isClaim(i)&&i.status==='official'}).map(function(i){return i.name})),
  ku:claims().filter(function(c){return !settled(c)}).map(function(c){return c.name+' ('+confName(effLevel(c.id,memo).level).toLowerCase()+')'}).concat(openQs().map(function(q){return q.text})),
  uk:I.filter(function(i){return !isClaim(i)&&!ln[i.id]}).map(function(i){return i.name+': nothing links to it'}).concat(pr.filter(function(p){return p.quad==='uk'}).map(function(p){return p.text})),
  uu:(gaps.length?['The scope does not yet say '+gaps.join(', ')]:[]).concat(pr.filter(function(p){return p.quad==='uu'&&p.type!=='bridge'}).map(function(p){return p.text})),
  fk:sh.map(function(c){return c.name+': rests on something that broke'}).concat(oc.filter(function(c){return sh.indexOf(c)<0}).map(function(c){return c.name+': surer than its ground'}),
   ub.map(function(c){return c.name+': sure, with nothing behind it'}),pr.filter(function(p){return p.quad==='fk'}).map(function(p){return p.text}))}}
/* ---------- bridges: links that might open a new research area ---------- */
function words(i){var t=[i.name,i.definition,akaList(i.aka).join(' '),i.note].join(' ').toLowerCase(),seen={};
 return (t.match(/[a-z][a-z0-9-]{3,}/g)||[]).filter(function(w){if(seen[w]||STOP.indexOf(w)>=0)return false;seen[w]=1;return true})}
function clustersOf(){var p={},find=function(x){while(p[x]&&p[x]!==x)x=p[x]=p[p[x]]||p[x];return x};I.forEach(function(i){p[i.id]=i.id});
 R.forEach(function(r){if(p[r.from]&&p[r.to])p[find(r.from)]=find(r.to)});var out={};I.forEach(function(i){out[i.id]=find(i.id)});return out}
function nbrs(){var m={};R.forEach(function(r){(m[r.from]=m[r.from]||{})[r.to]=1;(m[r.to]=m[r.to]||{})[r.from]=1});return m}
function bridgeKey(a,b){return 'b:'+[a,b].sort().join('|')}
/* a word or neighbour that few items share says more than one that most of them share */
function rareness(n,df){return Math.log(1+n/df)}
function wordCounts(lists){var df={};lists.forEach(function(l){l.forEach(function(w){df[w]=(df[w]||0)+1})});return df}
/* the shared words that say something, rarest first: a word in over a third of the items says nothing */
function telling(shared,df,n){return shared.filter(function(w){return n<12||df[w]<=n/3}).sort(function(a,b){return df[a]-df[b]||a.localeCompare(b)})}
function sumRare(list,df,n){return list.reduce(function(s,w){return s+rareness(n,df[w])},0)}
/* every such pair, closest first */
function bridgePairs(){var cl=clustersOf(),nb=nbrs(),ws={},has={},out=[],gone={},deg={};probesOf(T).forEach(function(p){if(p.key)gone[p.key]=1});
 var its=I.filter(function(i){return !isClaim(i)}).slice(0,400),n=its.length;its.forEach(function(i){ws[i.id]=words(i);has[i.id]=new Set(ws[i.id])});
 var df=wordCounts(its.map(function(i){return ws[i.id]}));Object.keys(nb).forEach(function(k){deg[k]=Object.keys(nb[k]).length});
 for(var a=0;a<n;a++)for(var b=a+1;b<n;b++){var x=its[a],y=its[b],k=bridgeKey(x.id,y.id);if(gone[k]||(nb[x.id]&&nb[x.id][y.id]))continue;
  var common=Object.keys(nb[x.id]||{}).filter(function(m){return nb[y.id]&&nb[y.id][m]&&itemById(m)});
  if(common.length>=2){common.sort(function(p,q){return deg[p]-deg[q]});out.push({a:x,b:y,key:k,score:sumRare(common,deg,n),why:'Both link to '+common.map(function(m){return itemById(m).name}).slice(0,3).join(' and ')+', but not to each other.'});continue}
  if(cl[x.id]===cl[y.id])continue;var sh=telling(ws[x.id].filter(function(w){return has[y.id].has(w)}),df,n);
  if(sh.length)out.push({a:x,b:y,key:k,score:sumRare(sh,df,n),words:sh.slice(0,4),why:'Separate parts of the map that share: '+sh.slice(0,4).join(', ')+'.'})}
 return out.sort(function(p,q){return q.score-p.score||String(p.a.name).localeCompare(q.a.name)})}
function bridges(){return bridgePairs().slice(0,8)}
/* ---------- Claude's lenses ---------- */
var PROBE_PRE='You look for blind spots in a piece of research. Think creatively and outside the box: look for what is not obvious.';
function probePrompt(ls){var memo={};return PROBE_PRE+'\nWorkspace: '+T.name+'. Scope: '+JSON.stringify(T.w5||{})+
 '\nItems: '+JSON.stringify(I.filter(function(i){return !isClaim(i)}).slice(0,60).map(function(i){return i.kind+': '+i.name}))+
 '\nTheses and assumptions: '+JSON.stringify(claims().slice(0,40).map(function(c){return {kind:c.kind,statement:c.name,confidence:(c.conf&&c.conf.level)||'',working:confName(effLevel(c.id,memo).level),verdict:vState(c)}}))+
 '\nOpen questions: '+JSON.stringify(openQs().slice(0,20).map(function(q){return q.text}))+
 '\nAlready proposed or turned down (do not repeat): '+JSON.stringify(probesOf(T).filter(function(p){return p.type!=='bridge'}).map(function(p){return p.text}).slice(0,40))+sayBrief()+
 '\nLenses to use: '+JSON.stringify(ls.map(function(l){return {id:l[0],name:l[1],ask:l[2]}}))+
 '\nUnder each lens find up to 3 blind spots. type: question (to research), thesis (to prove or disprove), assumption (taken for granted) or area (a new research area this opens). quad: uk (known somewhere but not used here), uu (nobody has thought of it), fk (held as sure but may be wrong). touches: names of items above it concerns.'+
 '\nReturn ONLY JSON: {"probes":[{"lens":"","type":"","quad":"","text":"one sentence","why":"one line","touches":[""]}]}'}
function takeProbes(list,ls,by){var ids=ls.map(function(l){return l[0]}),seen={};probesOf(T).forEach(function(p){seen[p.text.toLowerCase()]=1});
 return arr(list).filter(function(x){return x&&typeof x==='object'}).map(function(x){return cleanProbe({lens:ids.indexOf(x.lens)>=0?x.lens:ids[0],type:x.type,quad:x.quad,text:x.text,why:x.why,
  touches:arr(x.touches).filter(function(n){return !!findItem(n)}),by:by,state:'new'})}).filter(function(p){if(!p.text||seen[p.text.toLowerCase()])return false;seen[p.text.toLowerCase()]=1;return true}).slice(0,3*ls.length)}
function runLenses(ls){if(!ls.length)return Promise.reject(new Error('Pick at least one lens.'));
 return ask(probePrompt(ls),{modelTier:'complex',cache:false}).then(function(r){var got=takeProbes(r.data&&r.data.probes,ls,'claude');if(!got.length)throw new Error('No usable blind spots came back. Try other lenses.');
  return asSrc('ai',function(){return saveProbes(got.concat(probesOf(T)))}).then(function(){return got.length})})}
function lensForm(){var boxes=LENSES.map(function(l){return h('label',{class:'chk'},h('input',{type:'checkbox',value:l[0],'aria-label':l[1]}),' ',h('b',{text:l[1]}),h('span',{class:'small mute',text:' '+l[2]}))});
 var msg=h('p',{class:'ferr',role:'alert'}),go=function(ls){msg.textContent='Looking\u2026';return runLenses(ls).then(function(n){dlg.close();toast(n+' blind spot'+(n===1?'':'s')+' to review.')},function(e){msg.textContent=e.message})};
 modal('Look for blind spots',h('div',{class:'frm'},h('p',{class:'small',text:'Claude looks at the workspace through each lens you pick. What it finds comes back as proposals: nothing changes until you accept one.'}),boxes,msg,
  h('div',{class:'frow'},btn('Surprise me',function(){var pool=LENSES.slice(),pick=[];while(pick.length<3)pick.push(pool.splice(Math.floor(Math.random()*pool.length),1)[0]);return go(pick)}),
   btn('Look',function(){var ls=LENSES.filter(function(l){return boxes.some(function(b){var i=b.querySelector('input');return i.value===l[0]&&i.checked})});return go(ls)},'primary'))))}
/* Accept: the proposal becomes a question or a claim; the proposal is marked, in one change with Undo */
function acceptProbe(p){var on=p.touches.map(function(n){var x=findItem(n);return x&&x.id}).filter(Boolean);
 var mark=function(made){return probesOf(T).map(function(x){return x.id===p.id?Object.assign({},x,{state:'accepted',made:made}):x})};
 if(p.type==='thesis'||p.type==='assumption')return addClaim(p.type,p.text,p.type==='thesis'?'medium':'low',p.why,'you',p.type==='assumption'?[]:on,'From a blind-spot lens: '+lensName(p.lens)).then(function(id){
  if(p.type==='assumption'&&on.length)return Promise.all(on.map(function(f){return put('relations',uid(),{topic:T.id,from:f,to:id,label:'rests on',status:'my link',by:'you',why:p.why,createdAt:now()})})).then(function(){return saveProbes(mark({c:'items',id:id}))});
  return saveProbes(mark({c:'items',id:id}))});
 if(openQs().length>=CAP)return Promise.reject(new Error('The question queue is full.'));
 var qid=uid(),text=p.type==='area'?'New area: '+p.text:p.text;
 return opsRun([opNew('questions',T.id,qid,{topic:T.id,text:text,why:p.why+' (lens: '+lensName(p.lens)+')',state:'open',createdAt:now()}),opUpd('topics',T,{probes:mark({c:'questions',id:qid}).map(cleanProbe)})],'Added a question').then(function(){T.probes=mark({c:'questions',id:qid})})}
function dismissProbe(p){var before=probesOf(T).slice();return saveProbes(before.map(function(x){return x.id===p.id?Object.assign({},x,{state:'dismissed'}):x})).then(function(){if(typeof toastUndo==='function')toastUndo('Turned down.',function(){return saveProbes(before)})})}
function bridgeAct(b,how,mine){
 if(how==='dismiss')return saveProbes(probesOf(T).concat([{type:'bridge',key:b.key,text:b.a.name+' \u2194 '+b.b.name,state:'dismissed',by:'you'}]));
 if(how==='ask'){if(openQs().length>=CAP)return Promise.reject(new Error('The question queue is full.'));return put('questions',uid(),{topic:T.id,text:'How does '+b.a.name+' relate to '+b.b.name+', and does that open a new area?',why:b.why,state:'open',createdAt:now()})}
 openForm('Link '+b.a.name+' and '+b.b.name,[{id:'label',label:'How they relate',type:'select',options:VERBS},{id:'why',label:'Why',value:mine||b.why}],'Link',function(v){
  if(typeof relCheck==='function'){var w=relCheck(b.a,v.label,b.b);if(w)toast(w)}return put('relations',uid(),{topic:T.id,from:b.a.id,to:b.b.id,label:v.label,status:'my link',by:'you',why:v.why,createdAt:now()})})}
/* ---------- the Blind spots view ---------- */
function probeItems(p){return p.touches.map(findItem).filter(Boolean)}
function probeRow(p){return h('tr',{class:'probe','data-id':p.id},td(lensName(p.lens)),td(h('b',{text:p.text}),h('div',{class:'small'},h('strong',{text:'Why it is suggested: '}),p.why||'Claude gave no reason.'),p.touches.length?h('div',{class:'small',text:'Touches: '+p.touches.join(', ')}):null,ctxRow(probeItems(p))),
 td(p.type==='area'?'New area':p.type),td(h('span',{class:'pill gov',text:'Claude: not checked'})),
 td(h('div',{class:'acts'},suggestActs('probe'+p.id,[{label:'Accept',cls:'primary',run:function(){return acceptProbe(p).then(function(){toast('Added.')})}},{label:'Turn down',run:function(){return dismissProbe(p)}}],function(){return {title:p.text,why:p.why,about:'Blind spot, not checked. It would become: '+(p.type==='area'?'a new area':p.type),items:probeItems(p),details:['Why: '+p.why,'Lens: '+lensName(p.lens),'Touches: '+p.touches.join(', ')].concat(ctxAllFacts(probeItems(p)))}}))))}
regView('blindspots',{label:'Blind spots'});
VIEWS.blindspots=function(){
 if(!T)return noTopic();var k=knowing(),root=h('div',{class:'stack'}),pr=probesOf(T).filter(function(p){return p.state==='new'&&p.type!=='bridge'}),bs=bridges().filter(function(b){return !b.workspace});
 root.append(sec('Blind spots',h('p',{class:'sowhat',text:'What this workspace knows, what it knows it does not know, and where it may not know what it does not know. '+(k.fk.length?k.fk.length+' false knowns need a look first.':'')}),
  h('div',{class:'row'},btn('Look for blind spots',function(){lensForm()},'primary'))));
 root.append(h('div',{class:'quads'},QUADS.map(function(q){var l=k[q[0]];return h('section',{class:'card quad q'+q[0],'data-q':q[0]},h('h3',null,q[1]+' ',h('span',{class:'pill',text:String(l.length)})),h('p',{class:'small mute',text:q[2]}),
  l.length?h('ul',{class:'small'},l.slice(0,8).map(function(x){return h('li',{text:x})}),l.length>8?h('li',{class:'mute',text:'and '+(l.length-8)+' more'}):null):h('p',{class:'small mute',text:'None.'}))})));
 root.append(sec('Proposals to review',pr.length?tbl(['Lens','Blind spot','Becomes','',''],pr.map(probeRow)):h('p',{class:'small mute',text:'None. Look for blind spots to get some.'})));
 root.append(sec('Links that might open new research areas',h('p',{class:'small mute',text:'Things in separate parts of the map that share words, and things with shared neighbours but no link. Turn one into a question, or link them.'}),
  bs.length?h('ul',{class:'vpick'},bs.map(function(b){return h('li',{class:'bridge','data-key':b.key},linkSuggestion({a:b.a,b:b.b,why:b.why,about:'A link that might open a new research area',acts:[{label:'Ask as a question',run:function(){return bridgeAct(b,'ask')}},{label:'Link them',form:true,run:function(why){bridgeAct(b,'link',why)}},{label:'Turn down',run:function(){return bridgeAct(b,'dismiss')}}]}))})):h('p',{class:'small mute',text:'None found yet.'})));
 if(typeof acrossSec==='function')root.append(acrossSec());
 return root};
(function(){var d0=draw;draw=function(){var r=d0.apply(this,arguments);var a=$('#tabs a[href="#blindspots"]');if(a&&!a.textContent)a.textContent='Blind spots';return r}})();
/* ---------- Claude: read the five kinds of knowing, add proposals; never accept them ---------- */
CHAT_PRE+=' To look for blind spots, read get_blind_spots and add what you find with propose_blind_spots; the person accepts or turns each one down.';
function blindTools(){return [
 {name:'get_blind_spots',description:'Read the five kinds of knowing here (known knowns, known unknowns, unknown knowns, unknown unknowns, false knowns), the proposals waiting, and links that might open new research areas.',inputSchema:{type:'object',properties:{}},execute:function(){
  var k=knowing();return JSON.stringify({knownKnowns:k.kk,knownUnknowns:k.ku,unknownKnowns:k.uk,unknownUnknowns:k.uu,falseKnowns:k.fk,waiting:probesOf(T).filter(function(p){return p.state==='new'}).map(function(p){return {lens:p.lens,type:p.type,text:p.text}}),
   bridges:bridges().map(function(b){return Object.assign({between:[b.a.name,b.b.name],why:b.why},b.workspace?{inWorkspace:b.workspace.name}:{})}),lenses:LENSES.map(function(l){return l[0]})})}},
 {name:'propose_blind_spots',description:'Add blind spots as proposals for the person to accept or turn down. Each: lens (an id from get_blind_spots), type (question, thesis, assumption or area), quad (uk, uu or fk), text, why, touches (item names).',inputSchema:{type:'object',properties:{probes:{type:'array',items:{type:'object'}}},required:['probes']},execute:function(a){
  var got=takeProbes(a.probes,LENSES,'claude');if(!got.length)throw new Error('Nothing new to add.');return saveProbes(got.concat(probesOf(T))).then(function(){return 'added '+got.length+' proposals'})}}]}
regTool(function(){return T?blindTools():[]});
/* test hook: only when the test runtime (tests/mock.js) is loaded */
if(window.__calls&&window.__store)window.__blind={tool:function(n,a){var t=blindTools().filter(function(x){return x.name===n})[0];return asSrc('ai',function(){return t.execute(a||{})})},knowing:knowing,bridges:function(){return bridges()},probes:function(){return probesOf(T)},save:function(l){return asSrc('ai',function(){return saveProbes(l)})}};
