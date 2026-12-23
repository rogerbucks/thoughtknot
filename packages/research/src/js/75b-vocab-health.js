/* ---------- vocabulary health check (spec/25) ---------- */
/* Looks for gaps in the vocabularies a workspace reads, and in how the workspace uses them.
 It finds missing terms, one word with two meanings, hidden synonyms and growing "Other" buckets.
 It gives each vocabulary a score. Fixes are proposals (Claude's, or the check's own); a
 proposal changes nothing until a person presses Confirm. Proposals, dismissed findings and
 the record of applied fixes live on the workspace as topic.vhealth. */
var VH_SIGS=[['missing','Missing terms'],['two','One word, two meanings'],['syn','Hidden synonyms'],['other','Growing "Other" buckets']];
var VH_COST={missing:3,undef:2,two:8,cross:4,syn:5,other:10};
var VH_CATCH=/^(other|others|misc|miscellaneous|general|unknown|unclassified|uncategori[sz]ed|n\/a|none|tbd|various)$/i;
var VH_STOP='the,and,for,with,that,this,from,into,are,was,were,which,what,when,where,who,its,their,there,than,then,them,they,has,have,had,not,but,any,all,one,two,can,may,must,will,shall,such,each,other,more,most,used,use,being,been,also,only,per,via'.split(',');
var VH_DAY=86400000;
/* more signals from later modules: each is fn(workspace, vocabulary ids) and returns findings */
var VH_MORE=[];
function vhOf(t){var v=(t&&t.vhealth)||{};return {fixes:Array.isArray(v.fixes)?v.fixes:[],dismissed:Array.isArray(v.dismissed)?v.dismissed:[],applied:Array.isArray(v.applied)?v.applied:[]}}
function vhScope(t){var ids=isVocab(t)?[t.id]:[];vocabOrder(t).forEach(function(v){if(ids.indexOf(v)<0)ids.push(v)});return ids}
/* the same word in other clothes: case, hyphens and a plural ending */
function vhStem(w){return w.replace(/ies$/,'y').replace(/(ss|x|ch|sh)es$/,'$1').replace(/([^s])s$/,'$1')}
function vhNorm(w){return String(w||'').toLowerCase().replace(/[-_\/]+/g,' ').replace(/\s+/g,' ').trim().split(' ').map(vhStem).join(' ')}
function vhWords(i){return [i.name].concat(akaList(i.aka)).map(function(w){return String(w||'').toLowerCase().trim()}).filter(Boolean)}
function vhContent(t){return String(t||'').toLowerCase().split(/[^a-z0-9]+/).filter(function(w){return w.length>2&&VH_STOP.indexOf(w)<0}).map(vhStem)}
function vhOverlap(a,b){var x=vhContent(a),y=vhContent(b);if(x.length<4||y.length<4)return 0;var sx={},inter=0,u={};x.forEach(function(w){sx[w]=1;u[w]=1});y.forEach(function(w){if(sx[w]&&u[w]!==2){inter++;u[w]=2}else if(!u[w])u[w]=1});return inter/Object.keys(u).length}
function vhKey(sig,parts){return sig+':'+parts.slice().sort().join(',')}
function vhKnown(w,t){return termCandidates(w,t).length>0}
/* text the workspace writes: items, questions and board notes */
function vhTexts(t){var out=[];[S.items,S.qs,S.els].forEach(function(list){(list||[]).forEach(function(r){if(r.topic!==t.id)return;['name','definition','note','text','q','answer','title'].forEach(function(k){if(typeof r[k]==='string'&&r[k])out.push({id:r.id,text:r[k]})})})});return out}
/* ---- the four signals ---- */
function vhMissing(t,scope){var out=[],reads=vocabOrder(t).length;
 if(!isVocab(t)&&!reads)out.push({sig:'missing',key:'missing:none',vocab:'',ids:[],cost:VH_COST.missing,text:'This workspace reads no vocabulary, so none of its terms has an agreed meaning. Pick a home vocabulary in Vocabularies.'});
 if(!isVocab(t)&&reads){
  (S.items||[]).filter(function(i){return i.topic===t.id&&i.kind==='term'&&!i.term}).forEach(function(i){if(vhWords(i).some(function(w){return vhKnown(w,t)}))return;
   out.push({sig:'missing',key:vhKey('missing',[i.name.toLowerCase()]),vocab:vocabsOf(t).home,word:i.name,ids:[i.id],cost:VH_COST.missing,text:'"'+i.name+'" is a term here, but no vocabulary this workspace reads has it.',fix:{type:'add_concept',word:i.name,definition:i.definition||''}})});
  /* acronyms used in two or more records that no vocabulary defines */
  var seen={};vhTexts(t).forEach(function(x){(x.text.match(/\b[A-Z][A-Z0-9]{1,5}\b/g)||[]).forEach(function(a){if(/^\d/.test(a))return;(seen[a]=seen[a]||{})[x.id]=1})});
  Object.keys(seen).sort().forEach(function(a){var n=Object.keys(seen[a]).length;if(n<2||vhKnown(a,t))return;if((S.items||[]).some(function(i){return i.topic===t.id&&i.kind!=='term'&&new RegExp('\\b'+a+'\\b').test(i.name+' '+(i.code||''))}))return;
   out.push({sig:'missing',key:vhKey('missing',[a.toLowerCase()]),vocab:vocabsOf(t).home,word:a,ids:Object.keys(seen[a]),cost:VH_COST.missing,text:'"'+a+'" is used in '+n+' places, but no vocabulary this workspace reads defines it.',fix:{type:'add_concept',word:a,definition:''}})})}
 scope.forEach(function(vid){conceptsOf(vid).forEach(function(c){if(String(c.definition||'').trim())return;
  out.push({sig:'missing',key:vhKey('undef',[c.id]),vocab:vid,ids:[c.id],cost:VH_COST.undef,text:vLabel(c)+' in '+vocabById(vid).name+' has no definition.'})})});
 return out}
function vhTwo(t,scope){var out=[];
 scope.forEach(function(vid){var by={};conceptsOf(vid).forEach(function(c){vhWords(c).forEach(function(w){(by[w]=by[w]||[]).indexOf(c)<0&&by[w].push(c)})});
  Object.keys(by).sort().forEach(function(w){var cs=by[w];if(cs.length<2)return;var qs=cs.map(function(c){return String(c.qual||'').trim().toLowerCase()});
   if(qs.every(function(q,i){return q&&qs.indexOf(q)===i}))return;
   out.push({sig:'two',key:vhKey('two',cs.map(function(c){return c.id})),vocab:vid,word:w,ids:cs.map(function(c){return c.id}),cost:VH_COST.two,text:'"'+w+'" names '+cs.length+' concepts in '+vocabById(vid).name+' that a reader cannot tell apart. Give each a qualifier, or merge them.'})})});
 if(scope.length>1)sameWords(scope).filter(function(p){return p.state==='not reviewed'}).forEach(function(p){
  out.push({sig:'two',key:vhKey('cross',[p.a.id,p.b.id]),vocab:p.a.topic,also:p.b.topic,word:p.word,ids:[p.a.id,p.b.id],cost:VH_COST.cross,text:vLabel(p.a)+' and '+vLabel(p.b)+' share the word "'+p.word+'", and nobody has said whether they mean the same. Check the Crosswalk.'})});
 return out}
function vhSyn(t,scope){var out=[];
 scope.forEach(function(vid){var cs=conceptsOf(vid);cs.forEach(function(a,i){cs.slice(i+1).forEach(function(b){
  var sameNorm=vhNorm(a.name)===vhNorm(b.name)&&String(a.name).toLowerCase()!==String(b.name).toLowerCase();
  var shared=vhWords(a).some(function(w){return vhWords(b).indexOf(w)>=0});
  var close=!shared&&vhOverlap(a.definition,b.definition)>=0.6;
  if(!sameNorm&&!close)return;
  var keep=(String(b.definition||'').length>String(a.definition||'').length||(b.status==='official'&&a.status!=='official'))&&a.status!=='official'?b:a,drop=keep===a?b:a;
  out.push({sig:'syn',key:vhKey('syn',[a.id,b.id]),vocab:vid,ids:[a.id,b.id],cost:VH_COST.syn,text:sameNorm?(vLabel(a)+' and '+vLabel(b)+' in '+vocabById(vid).name+' are the same word written two ways.'):(vLabel(a)+' and '+vLabel(b)+' in '+vocabById(vid).name+' have nearly the same definition.'),fix:{type:'merge',keep:keep.id,drop:drop.id}})})})});
 /* workspace items that mean the same concept under different names */
 var by={};(S.items||[]).filter(function(i){return i.topic===t.id&&i.term}).forEach(function(i){(by[i.term]=by[i.term]||[]).push(i)});
 Object.keys(by).forEach(function(cid){var its=by[cid],c=conceptById(cid);if(its.length<2||!c)return;
  out.push({sig:'syn',key:vhKey('syn',its.map(function(i){return i.id})),vocab:c.topic,ids:its.map(function(i){return i.id}),cost:VH_COST.syn,text:its.map(function(i){return '"'+i.name+'"'}).join(' and ')+' in this workspace all mean '+vLabel(c)+'. Use one name, or add the others as other names of it.'})});
 return out}
/* a catch-all value holding a quarter or more of a field's values, at least three items */
function vhOther(t){var out=[],its=(S.items||[]).filter(function(i){return i.topic===t.id}),cut=now()-30*VH_DAY;
 var check=function(kind,label,id,src,rows){var has=rows.filter(function(r){return r.v!==''&&r.v!=null});if(has.length<3)return;
  var groups={};has.forEach(function(r){if(VH_CATCH.test(String(r.v).trim()))(groups[String(r.v).trim()]=groups[String(r.v).trim()]||[]).push(r.i)});
  Object.keys(groups).forEach(function(val){var g=groups[val];if(g.length<3||g.length/has.length<0.25)return;
   var recent=has.filter(function(r){return (r.i.createdAt||0)>=cut}),older=has.filter(function(r){return (r.i.createdAt||0)<cut});
   var share=function(list){return list.length?list.filter(function(r){return g.indexOf(r.i)>=0}).length/list.length:0};
   var growing=recent.length>0&&(!older.length||share(recent)>share(older));
   var pct=Math.round(100*g.length/has.length),kl=(KINDS.filter(function(k){return k[0]===kind})[0]||[kind,kind])[1];
   out.push({sig:'other',key:vhKey('other',[kind,src+id,val.toLowerCase()]),vocab:vocabsOf(t).home||(isVocab(t)?t.id:''),kind:kind,field:id,src:src,value:val,ids:g.map(function(i){return i.id}),growing:growing,cost:VH_COST.other,
    text:'"'+val+'" holds '+g.length+' of '+has.length+' '+kl+' ('+pct+'%) in '+label+(growing?', and its share is growing.':'.')+' A new choice may name what they have in common.'})})};
 KINDS.forEach(function(k){var kits=its.filter(function(i){return i.kind===k[0]});if(!kits.length)return;
  extraFields(k[0]).filter(function(f){return f.type==='select'}).forEach(function(f){check(k[0],f.label,f.id,'f:',kits.map(function(i){return {i:i,v:fval(i,f)}}))});
  var keys={};kits.forEach(function(i){Object.keys(i.props||{}).forEach(function(p){if(typeof i.props[p]==='string')keys[p]=1})});
  Object.keys(keys).forEach(function(p){check(k[0],p,p,'p:',kits.filter(function(i){return i.props&&p in i.props}).map(function(i){return {i:i,v:i.props[p]}}))})});
 return out}
/* every finding not dismissed, with a score per vocabulary and one for the workspace */
function vocabHealth(t){t=t||T;if(!t)return null;var scope=vhScope(t),dis=vhOf(t).dismissed;
 var all=vhMissing(t,scope).concat(vhTwo(t,scope),vhSyn(t,scope),vhOther(t));VH_MORE.forEach(function(fn){all=all.concat(fn(t,scope))});
 var fs=all.filter(function(f){return dis.indexOf(f.key)<0}),pen={};
 fs.forEach(function(f){[f.vocab,f.also].forEach(function(v){if(v)pen[v]=(pen[v]||0)+f.cost})});
 var vocabs=scope.map(function(vid){var n={};VH_SIGS.forEach(function(s){n[s[0]]=fs.filter(function(f){return f.sig===s[0]&&(f.vocab===vid||f.also===vid)}).length});
  return {id:vid,name:vocabById(vid).name,concepts:conceptsOf(vid).length,score:Math.max(0,100-(pen[vid]||0)),counts:n}});
 var total=fs.reduce(function(s,f){return s+f.cost},0);
 return {score:Math.max(0,100-total),vocabs:vocabs,findings:fs,dismissed:all.length-fs.length}}
function vhBand(s){return s>=90?['ok','healthy']:s>=70?['todo','watch']:['warn','needs work']}
/* ---- proposals: stored on the workspace, applied only by a person's Confirm ---- */
var VH_TYPES=['add_concept','add_aka','define','qualify','merge','split_other'];
function vhFind(label,t){var s=String(label||'').trim().toLowerCase();if(!s)return null;var all=[];vhScope(t).forEach(function(v){all=all.concat(conceptsOf(v))});
 return all.filter(function(c){return vLabel(c).toLowerCase()===s})[0]||all.filter(function(c){return String(c.name).toLowerCase()===s})[0]||all.filter(function(c){return c.id===label})[0]||null}
function vhItem(ref,t){var s=String(ref||'').trim().toLowerCase();return (S.items||[]).filter(function(i){return i.topic===t.id&&(i.id===ref||String(i.ref||'').toLowerCase()===s||String(i.name||'').toLowerCase()===s)})[0]||null}
/* turns a proposal (names, as Claude writes them) into a checked record with ids */
function vhResolve(a,t){var type=String(a&&a.type||'');if(VH_TYPES.indexOf(type)<0)throw new Error('Unknown fix type: '+type+'. Use one of '+VH_TYPES.join(', ')+'.');
 var why=str(a.why).trim().slice(0,600),need=function(c,what){if(!c)throw new Error('Not found: '+what+'. Read get_vocabulary_health first.');return c},f={type:type,why:why};
 if(type==='add_concept'){var home=vocabsOf(t).home||(isVocab(t)?t.id:'');if(!home)throw new Error('This workspace has no home vocabulary to add the term to.');var w=str(a.word).trim();if(!w)throw new Error('Name the term.');
  if(termCandidates(w,t).some(function(c){return c.vocab.id===home}))throw new Error('"'+w+'" is already in the home vocabulary.');f.vocab=home;f.word=w.slice(0,200);f.definition=str(a.definition).trim().slice(0,2000);f.qual=str(a.qual).trim().slice(0,80)}
 else if(type==='add_aka'){var c=need(vhFind(a.concept,t),a.concept),w2=str(a.word).trim();if(!w2)throw new Error('Give the other name.');if(vhWords(c).indexOf(w2.toLowerCase())>=0)throw new Error(vLabel(c)+' already has that name.');f.concept=c.id;f.word=w2.slice(0,200)}
 else if(type==='define'){var c2=need(vhFind(a.concept,t),a.concept),d=str(a.definition).trim();if(!d)throw new Error('Give the definition.');f.concept=c2.id;f.definition=d.slice(0,2000)}
 else if(type==='qualify'){var c3=need(vhFind(a.concept,t),a.concept),q=str(a.qual).trim();if(!q)throw new Error('Give the qualifier.');f.concept=c3.id;f.qual=q.slice(0,80)}
 else if(type==='merge'){var k=need(vhFind(a.keep,t),a.keep),dr=need(vhFind(a.drop,t),a.drop);if(k.id===dr.id)throw new Error('Merge needs two different concepts.');if(k.topic!==dr.topic)throw new Error('Only concepts in one vocabulary can merge. Map them in the Crosswalk instead.');f.keep=k.id;f.drop=dr.id}
 else{var kind=str(a.kind).trim(),fld=str(a.field).trim(),val=str(a.value).trim();if(!val||VH_CATCH.test(val))throw new Error('Give the new choice a real name.');
  var fd=extraFields(kind).filter(function(x){return x.type==='select'&&(x.id===fld||x.label.toLowerCase()===fld.toLowerCase())})[0];
  var its=(Array.isArray(a.items)?a.items:[]).map(function(r){return vhItem(r,t)}).filter(Boolean);if(!its.length)throw new Error('Name the items to move.');
  if(its.some(function(i){return i.kind!==kind}))throw new Error('Every item must be a '+kind+'.');
  if(fd){if(fd.options.indexOf(val)<0&&fd.options.length>=12)throw new Error(fd.label+' already has 12 choices.');f.src='f:';f.field=fd.id}
  else if(its.every(function(i){return i.props&&typeof i.props[fld]==='string'})){f.src='p:';f.field=fld}else throw new Error('No choice field or property "'+fld+'" on these items.');
  f.kind=kind;f.value=val.slice(0,80);f.items=its.map(function(i){return i.id})}
 return f}
function vhSig(f){return [f.type,f.vocab,f.word,f.concept,f.keep,f.drop,f.kind,f.field,f.value].map(function(x){return String(x||'').toLowerCase()}).join('|')}
/* The panel opens again right after a save. The store may tell of the change later than that. So what was saved is
   put on the workspace here too. */
function vhSave(t,v){var nw={fixes:v.fixes.slice(-60),dismissed:v.dismissed.slice(-500),applied:v.applied.slice(-100)};
 return patch('topics',t.id,{vhealth:nw}).then(function(r){(S.topics||[]).concat(T||[]).forEach(function(x){if(x.id===t.id)x.vhealth=nw});return r})}
/* proposals land as not checked; a repeat of one already waiting is skipped */
function proposeFixes(list,by,t){t=t||T;var v=vhOf(t),added=[],errs=[];
 list.forEach(function(a){try{var f=vhResolve(a,t);if(v.fixes.concat(added).some(function(x){return vhSig(x)===vhSig(f)}))return;added.push(Object.assign(f,{id:uid(),by:by||'you',status:'not checked',at:now()}))}catch(e){errs.push(e.message)}});
 if(!added.length)return Promise.resolve({added:0,errors:errs});
 v.fixes=v.fixes.concat(added);return vhSave(t,v).then(function(){return {added:added.length,errors:errs}})}
function vhText(f){var c=function(id){var x=conceptById(id);return x?vLabel(x):'(gone)'};
 if(f.type==='add_concept')return 'Add "'+f.word+'"'+(f.qual?' ('+f.qual+')':'')+' to '+((vocabById(f.vocab)||{}).name||'the home vocabulary')+(f.definition?': '+trunc(f.definition,160):'');
 if(f.type==='add_aka')return 'Add "'+f.word+'" as another name of '+c(f.concept);
 if(f.type==='define')return 'Define '+c(f.concept)+': '+trunc(f.definition,160);
 if(f.type==='qualify')return 'Qualify '+c(f.concept)+' as "'+f.qual+'"';
 if(f.type==='merge')return 'Merge '+c(f.drop)+' into '+c(f.keep)+': its names become other names of '+c(f.keep)+', and its links and uses move there';
 var fd=f.src==='f:'?extraFields(f.kind).filter(function(x){return x.id===f.field})[0]:null;
 return 'Move '+f.items.length+' item'+(f.items.length===1?'':'s')+' to a new choice "'+f.value+'" in '+(fd?fd.label:f.field)}
/* Confirm: a person only. Every write of a fix goes through runOps, so it is journaled and has Undo. */
function vhRole(vid,need){var vt=vocabById(vid);if(vt&&vRole(vt)==='viewer')throw IntegrityError('You can read '+vt.name+' but not change it. Ask an owner to make you an editor.','role');return vt}
function applyFix(id,t){t=t||T;if(writeSrc()!=='you')return Promise.reject(IntegrityError('Only a person\'s Confirm applies a vocabulary fix.','trust'));
 var v=vhOf(t),f=v.fixes.filter(function(x){return x.id===id})[0];if(!f)return Promise.reject(new Error('That proposal is gone.'));
 var ops=[],live=function(cid){var x=conceptById(cid);if(!x)throw new Error('A concept in this proposal no longer exists. Reject it.');return x};
 try{
  if(f.type==='add_concept'){var vt=vhRole(f.vocab);if(!vt)throw new Error('The home vocabulary is gone.');if(termCandidates(f.word,t).some(function(c){return c.vocab.id===f.vocab}))throw new Error('"'+f.word+'" is already there.');
   if(vt.vocab.sourceKind!=='own'&&f.definition.length>QUOTE_MAX)throw new Error('Quote at most '+QUOTE_MAX+' characters of someone else\'s definition.');
   var n=conceptsOf(f.vocab).filter(function(i){return i.kind==='term'}).reduce(function(m,i){return Math.max(m,parseInt(String(i.ref).slice(1),10)||0)},0)+1;
   ops.push(opNew('items',f.vocab,uid(),{topic:f.vocab,kind:'term',ref:'T'+n,name:f.word,qual:f.qual||'',definition:f.definition,aka:[],status:'not checked',by:f.by==='claude'?'claude':'you',note:f.why?'From the vocabulary health check: '+f.why:'',createdAt:now()}))}
  else if(f.type==='add_aka'){var c=live(f.concept);vhRole(c.topic);ops.push(opUpd('items',c,{aka:akaList(c.aka).concat([f.word]).slice(0,12)}))}
  else if(f.type==='define'){var c2=live(f.concept),v2=vhRole(c2.topic);if(v2&&v2.vocab.sourceKind!=='own'&&f.definition.length>QUOTE_MAX)throw new Error('Quote at most '+QUOTE_MAX+' characters of someone else\'s definition.');
   ops.push(opUpd('items',c2,{definition:f.definition,status:c2.status==='official'?'not checked':(c2.status||'not checked')}))}
  else if(f.type==='qualify'){var c3=live(f.concept);vhRole(c3.topic);ops.push(opUpd('items',c3,{qual:f.qual}))}
  else if(f.type==='merge'){var k=live(f.keep),d=live(f.drop);vhRole(k.topic);
   var names=akaList(k.aka);vhWords(d).forEach(function(w){var orig=[d.name].concat(akaList(d.aka)).filter(function(x){return x.toLowerCase()===w})[0];if(vhWords(k).indexOf(w)<0&&names.map(function(x){return x.toLowerCase()}).indexOf(w)<0)names.push(orig)});
   ops.push(opUpd('items',k,{aka:names.slice(0,12),definition:k.definition||d.definition||''}));
   (S.rels||[]).filter(function(r){return r.from===d.id||r.to===d.id}).forEach(function(r){var nf=r.from===d.id?k.id:r.from,nt=r.to===d.id?k.id:r.to;
    var dup=nf===nt||(S.rels||[]).some(function(x){return x.id!==r.id&&x.from===nf&&x.to===nt&&String(x.label)===String(r.label)});
    ops.push(dup?{del:opPath('relations',r._home,r.id),undo:{set:opPath('relations',r._home,r.id),data:bare(r)}}:opUpd('relations',r,{from:nf,to:nt}))});
   (S.items||[]).filter(function(i){return i.term===d.id}).forEach(function(i){ops.push(opUpd('items',i,{term:k.id}))});
   ops.push({del:opPath('items',d._home,d.id),undo:{set:opPath('items',d._home,d.id),data:bare(d)}})}
  else{var m=topicModel(t);if(f.src==='f:'){var fs=Object.assign({},m.fields),cur=(fs[f.kind]||[]).map(function(x){return Object.assign({},x)}),fd=cur.filter(function(x){return x.id===f.field})[0];
    if(!fd)throw new Error('That field is gone.');if(fd.options.indexOf(f.value)<0){if(fd.options.length>=12)throw new Error(fd.label+' already has 12 choices.');fd.options=fd.options.concat([f.value])}fs[f.kind]=cur;
    ops.push(opUpd('topics',t,{model:{kinds:m.kinds,verbs:m.verbs,fields:fs}}))}
   f.items.forEach(function(iid){var i=(S.items||[]).filter(function(x){return x.id===iid})[0];if(!i)return;
    ops.push(f.src==='f:'?opUpd('items',i,{f:Object.assign({},i.f,(function(){var o={};o[f.field]=f.value;return o})())}):opUpd('items',i,{props:Object.assign({},i.props,(function(){var o={};o[f.field]=f.value;return o})())}))})}
 }catch(e){return Promise.reject(e)}
 return opsRun(ops,'Vocabulary fix').then(function(){var nv=vhOf(vocabById(t.id)||(S.topics||[]).filter(function(x){return x.id===t.id})[0]||t);
  nv.fixes=nv.fixes.filter(function(x){return x.id!==id});nv.applied=nv.applied.concat([{type:f.type,text:vhText(f),by:f.by,why:f.why||'',at:now(),confirmedBy:S.me||'you'}]);return vhSave(t,nv)})}
function rejectFix(id,t){t=t||T;var v=vhOf(t);v.fixes=v.fixes.filter(function(x){return x.id!==id});return vhSave(t,v)}
function dismissFinding(key,t){t=t||T;var v=vhOf(t);if(v.dismissed.indexOf(key)<0)v.dismissed.push(key);return vhSave(t,v)}
function undismissAll(t){t=t||T;var v=vhOf(t);v.dismissed=[];return vhSave(t,v)}
/* a Claude tool may only add its own not-checked proposals: never apply, remove or dismiss */
gw.guard(function(w){var o=w.data;if(w.c!=='topics'||!o||!o.vhealth||byPerson())return;
  var old=vhOf((S.topics||[]).filter(function(x){return x.id===w.id})[0]),nw=vhOf({vhealth:o.vhealth});
  var ids=function(l){return l.map(function(x){return x.id})},same=function(a,b){return JSON.stringify(a)===JSON.stringify(b)};
  var kept=ids(old.fixes).every(function(x){return ids(nw.fixes).indexOf(x)>=0}),fresh=nw.fixes.filter(function(x){return ids(old.fixes).indexOf(x.id)<0});
  if(!kept||!same(old.dismissed,nw.dismissed)||!same(old.applied,nw.applied)||fresh.some(function(x){return x.by!=='claude'||x.status!=='not checked'}))
   throw IntegrityError('Claude can only propose vocabulary fixes. A person confirms, rejects or dismisses them.','trust')});
/* ---- Claude ---- */
function vhBrief(t){var r=vocabHealth(t);return {score:r.score,vocabularies:r.vocabs.map(function(v){return {name:v.name,score:v.score,concepts:v.concepts,counts:v.counts}}),
 findings:r.findings.filter(function(f){return f.sig!=='nofind'}).slice(0,60).map(function(f){var o={signal:f.sig,text:f.text};if(f.kind){o.kind=f.kind;o.field=f.field;o.value=f.value;o.items=f.ids.map(function(id){var i=(S.items||[]).filter(function(x){return x.id===id})[0];return i?i.ref+' '+i.name:''}).filter(Boolean)}
  else o.concepts=f.ids.map(function(id){var c=conceptById(id);return c&&isVocab(vocabById(c.topic))?vLabel(c):(c?c.name:'')}).filter(Boolean);return o}),
 waiting:vhOf(t).fixes.map(vhText)}}
var VH_HOW='Fix types: add_concept {word, definition, qual} adds a term to the home vocabulary; add_aka {concept, word}; define {concept, definition}; qualify {concept, qual}; merge {keep, drop} (one vocabulary); split_other {kind, field, value, items:[refs]} gives some items of an "Other" bucket a new choice. Name concepts as "Name (Qualifier)" or by name. Give why. A definition from someone else\'s source is a short quote.';
function vhTools(){return [{name:'get_vocabulary_health',description:'Run the vocabulary health check: missing terms, one word with two meanings, hidden synonyms and growing "Other" buckets, with a score per vocabulary and the fixes already waiting.',inputSchema:{type:'object',properties:{}},execute:function(){return JSON.stringify(vhBrief(T))}},
 {name:'propose_vocabulary_fix',description:'Propose fixes for the vocabulary health check. They are saved as not checked; only the person\'s Confirm applies one. '+VH_HOW,
  inputSchema:{type:'object',properties:{fixes:{type:'array',items:{type:'object',properties:{type:{type:'string'},word:{type:'string'},definition:{type:'string'},qual:{type:'string'},concept:{type:'string'},keep:{type:'string'},drop:{type:'string'},kind:{type:'string'},field:{type:'string'},value:{type:'string'},items:{type:'array',items:{type:'string'}},why:{type:'string'}},required:['type']}}},required:['fixes']},
  execute:function(a){return proposeFixes(Array.isArray(a&&a.fixes)?a.fixes.slice(0,20):[],'claude').then(function(r){return 'proposed '+r.added+', not checked; the person confirms each'+(r.errors.length?'. Refused: '+r.errors.join(' | '):'')})}}]}
regTool(function(){return vhTools()});
CHAT_PRE+=' To improve the vocabularies, call get_vocabulary_health and propose fixes with propose_vocabulary_fix; you never apply them.';
function askFixes(t){t=t||T;var b=vhBrief(t);if(!b.findings.length){toast('Nothing to fix.');return Promise.resolve()}
 var prompt='You review a workspace\'s vocabularies (W3C SKOS, ISO 704). Here is its vocabulary health check as JSON:\n'+JSON.stringify(b)+'\nPropose at most 12 fixes for the most important findings. '+VH_HOW+sayBrief()+'\nDo not invent definitions for standards you cannot quote; leave definition empty instead. Answer only JSON: {"fixes":[{"type":"...","why":"..."}]}';
 return ask(prompt,{cache:false}).then(function(r){var list=r.data&&Array.isArray(r.data.fixes)?r.data.fixes.slice(0,12):[];return asSrc('ai',function(){return proposeFixes(list,'claude',t)})})
  .then(function(r){toast(r&&r.added?'Claude proposed '+r.added+' fix'+(r.added===1?'':'es')+'. Confirm the ones you agree with.':'Claude proposed no new fixes.')})}
/* ---- the panel ---- */
/* the concepts or items a fix or a finding is about */
function vhAbout(x){return (x.ids||[x.concept,x.keep,x.drop].concat(x.items||[])).map(conceptById).filter(Boolean)}
function healthPanel(){if(!T)return;var r=vocabHealth(T),v=vhOf(T),re=function(){setTimeout(healthPanel,60)};
 var band=vhBand(r.score),sigs=VH_SIGS.map(function(s){return [s,r.findings.filter(function(f){return f.sig===s[0]})]}),clear=sigs.filter(function(x){return !x[1].length}).map(function(x){return x[0][1]});
 sigs=sigs.filter(function(x){return x[1].length});
 modal('Vocabulary health',h('div',{class:'stack vhealth'},
  h('p',{class:'small mute',text:'Gaps in the vocabularies this workspace reads and in how it uses them. Fixes are proposals: nothing changes until you press Confirm.'}),
  h('div',{class:'row'},h('b',{text:'Workspace score '+r.score+' / 100'}),h('span',{class:'pill '+band[0],text:band[1]}),S.sample?btn('Ask Claude for fixes',guard(function(){return askFixes(T).then(re)}),'primary'):null,r.dismissed?btn('Show '+r.dismissed+' dismissed',guard(function(){return undismissAll(T).then(re)})):null),
  r.vocabs.length?tbl(['Vocabulary','Score','Concepts'].concat(sigs.map(function(x){return x[0][1]})),r.vocabs.map(function(x){var b=vhBand(x.score);
   return h('tr',null,td(h('b',{text:x.name})),td(h('span',{class:'pill '+b[0],text:String(x.score)})),td(String(x.concepts)),sigs.map(function(y){return td(String(x.counts[y[0][0]]))}))})):null,
  v.fixes.length?h('div',null,h('h3',{text:'Proposed fixes ('+v.fixes.length+')'}),h('ul',{class:'vpick'},v.fixes.map(function(f){
   return h('li',{'data-fix':f.type},h('div',null,h('b',{text:vhText(f)})),h('div',{class:'small'},h('strong',{text:'Why it is suggested: '}),f.why||'No reason was given.'),h('div',{class:'small mute',text:(f.by==='claude'?'Claude':f.by==='check'?'The check':'You')+', not checked'}),ctxRow(vhAbout(f)),
    h('div',{class:'acts'},suggestActs('fix'+f.id,[{label:'Confirm',cls:'primary',run:function(){return applyFix(f.id,T).then(re)}},{label:'Reject',run:function(){return rejectFix(f.id,T).then(re)}}],function(){return {title:vhText(f),why:f.why,about:'Proposed vocabulary fix, not checked',items:vhAbout(f),details:['Why: '+(f.why||'')].concat(ctxAllFacts(vhAbout(f).slice(0,8)))}})))}))):null,
  sigs.map(function(x){var s=x[0],fs=x[1];return h('div',null,h('h3',{text:s[1]+' ('+fs.length+')'}),h('ul',{class:'vpick'},growList('health:'+s[0],fs,function(f){
   return h('li',{'data-sig':f.sig},h('span',{text:f.text}),f.names?fullList('Not linked yet',h('ul',{class:'small'},growList('names:'+f.key,f.names,function(x){return h('li',{text:x})}))):null,f.growing?h('span',{class:'pill warn',text:'growing'}):null,ctxRow(vhAbout(f)),h('div',{class:'acts'},suggestActs('vh'+f.key,[
    f.fix?{label:'Suggest fix',run:function(){return proposeFixes([vhFixArgs(f.fix)],'check',T).then(function(res){if(res.errors.length)toast(res.errors[0]);re()})}}:null,
    f.key.indexOf('cross:')===0&&typeof crosswalkPanel==='function'?{label:'Crosswalk',form:true,run:function(){crosswalkPanel(f.vocab,f.also)}}:null,f.act?{label:f.act.label,form:true,run:function(){return f.act.run()}}:null,
    {label:'Dismiss',run:function(){return dismissFinding(f.key,T).then(re)}}].filter(Boolean),function(){return {title:f.text,about:'Vocabulary health: '+s[1],items:vhAbout(f),details:ctxAllFacts(vhAbout(f).slice(0,8))}})))})))}),
  clear.length?h('p',{class:'small mute',text:'Nothing found for: '+clear.join(', ')+'.'}):null,
  v.applied.length?h('details',null,h('summary',{text:'Applied fixes ('+v.applied.length+')'}),h('ul',{class:'vpick'},growList('applied',v.applied.slice().reverse(),function(a){return h('li',{class:'small',text:a.text+' \u2013 proposed by '+(a.by==='claude'?'Claude':a.by==='check'?'the check':'you')+', confirmed '+new Date(a.at).toISOString().slice(0,10)})}))):null))}
/* the check's own suggestions name concepts by id, which vhFind accepts */
function vhFixArgs(fx){return fx.type==='merge'?{type:'merge',keep:fx.keep,drop:fx.drop,why:'Same word written two ways, or nearly the same definition.'}:{type:fx.type,word:fx.word,definition:fx.definition,why:'Used in this workspace but not defined.'}}
/* reached from Master data and from the Library */
(function(){var vd=VIEWS.data;VIEWS.data=function(){var root=vd.apply(this,arguments);if(!T||!root||!root.querySelector)return root;
 var b=[].slice.call(root.querySelectorAll('button')).filter(function(x){return x.textContent==='Vocabularies'})[0];
 if(b){var r=vocabHealth(T);b.after(btn('Vocabulary health'+(r.findings.length?' ('+r.score+')':''),healthPanel))}return root}})();
(function(){var lp=libraryPanel;libraryPanel=function(){lp.apply(this,arguments);var st=dlg.querySelector('.stack');if(st&&T)st.insertBefore(btn('Vocabulary health',function(){healthPanel()}),st.children[1]||null)}})();
