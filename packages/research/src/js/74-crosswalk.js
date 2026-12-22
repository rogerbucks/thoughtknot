/* ---------- crosswalks between vocabularies (spec/17, step 2) ----------
 A crosswalk is the set of links between the concepts of two vocabularies.
 A link is a relations record kept in the first concept's vocabulary.
 "maps to" carries a SKOS strength. "differs from" marks a false friend:
 the same word with a different meaning. Same words with neither link
 wait as "not reviewed", and the term picker warns about them. */
VERBS.push('differs from');BASE_VERBS.push('differs from');
VERB_MODEL['differs from']=BASE_VM['differs from']={inverse:'differs from',meaning:'Same word, different meaning: a false friend. Say how they differ.'};
var XW_KINDS=STRENGTHS.map(function(s){return [s[0],s[1]]}).concat([['differs','Different meaning (false friend)']]);
function vocabOf(it){return it?vocabById(it.topic):null}
function isXLink(r){var l=String((r&&r.label)||'').toLowerCase();return l==='maps to'||l==='differs from'}
// Links between two vocabularies, either way round.
function crossLinks(a,b){return (S.rels||[]).filter(function(r){if(!isXLink(r))return false;var f=conceptById(r.from),t=conceptById(r.to);if(!f||!t)return false;
 return (f.topic===a&&t.topic===b)||(f.topic===b&&t.topic===a)})}
function linkBetween(x,y){return (S.rels||[]).filter(function(r){return isXLink(r)&&((r.from===x.id&&r.to===y.id)||(r.from===y.id&&r.to===x.id))})}
// The state of a pair of concepts that share a word.
function pairState(x,y){var ls=linkBetween(x,y);
 if(ls.some(function(r){return String(r.label).toLowerCase()==='differs from'}))return 'false friend';
 var m=ls.filter(function(r){return String(r.label).toLowerCase()==='maps to'})[0];
 return m?'mapped ('+(m.strength||'close')+')':'not reviewed'}
function sharedWord(x,y){var ws=[x.name].concat(akaList(x.aka)).map(function(w){return String(w).toLowerCase().trim()}).filter(Boolean);
 return [y.name].concat(akaList(y.aka)).map(function(w){return String(w).toLowerCase().trim()}).filter(function(w){return w&&ws.indexOf(w)>=0})[0]||''}
// Every pair of concepts in two different vocabularies (of the list) that share a word.
function sameWords(vids){var out=[];vids.forEach(function(a,i){vids.slice(i+1).forEach(function(b){if(a===b)return;
 conceptsOf(a).forEach(function(x){conceptsOf(b).forEach(function(y){var w=sharedWord(x,y);if(w)out.push({word:w,a:x,b:y,state:pairState(x,y)})})})})});return out}
// Warnings for a word, across the vocabularies this workspace reads.
function falseFriendNotes(word,t){var cs=termCandidates(word,t||T);if(cs.length<2)return [];var out=[];
 cs.forEach(function(c,i){cs.slice(i+1).forEach(function(d){if(c.vocab.id===d.vocab.id)return;var s=pairState(c.item,d.item);
  if(s==='false friend')out.push(vLabel(c.item)+' and '+vLabel(d.item)+' are false friends: same word, different meaning.');
  else if(s==='not reviewed')out.push(vLabel(c.item)+' and '+vLabel(d.item)+' share a word but nobody has said whether they mean the same. Check the crosswalk.')})});return out}
// Save one crosswalk link. kind is a strength id or 'differs'.
function saveCross(x,y,kind,why,by){if(!x||!y)throw new Error('Pick a concept on each side.');if(x.topic===y.topic)throw new Error('A crosswalk joins two different vocabularies.');
 var diff=kind==='differs';if(!diff&&!strengthOf(kind))throw new Error('Say how close the match is.');
 if(diff&&!String(why||'').trim())throw new Error('Say how the meanings differ.');
 var old=linkBetween(x,y),rec={topic:x.topic,from:x.id,to:y.id,label:diff?'differs from':'maps to',strength:diff?'':kind,why:String(why||'').trim(),by:by||'you',status:'not checked',note:'',createdAt:now()};
 if(!old.length)return put('relations',uid(),rec);
 // one link per pair: replace the first, remove any others
 return put('relations',old[0].id,Object.assign({},rec,{createdAt:old[0].createdAt||rec.createdAt})).then(function(){return Promise.all(old.slice(1).map(function(r){return del('relations',r.id)}))})}
/* only someone who may edit the first vocabulary may add its crosswalk links */
(function(){var gw=guardWrite;guardWrite=function(c,id,o,partial){
 if(c==='relations'&&o&&isXLink(o)){var vt=vocabById(o.topic||((S.rels||[]).find(function(r){return r.id===id})||{}).topic);
  if(vt&&vRole(vt)==='viewer')return Promise.reject(IntegrityError('You can read this vocabulary but not change its crosswalk. Ask an owner to make you an editor.','role'))}
 return gw(c,id,o,partial)}})();
function crosswalkPanel(a,b){var vs=vocabList();if(vs.length<2){modal('Crosswalk',h('p',{class:'empty',text:'A crosswalk needs two vocabularies.'}));return}
 var mine=T?vocabOrder(T):[];a=a||mine[0]||vs[0].id;b=b||mine.filter(function(x){return x!==a})[0]||vs.filter(function(t){return t.id!==a})[0].id;
 var pickV=function(id,val,lab){var s=h('select',{id:id,'aria-label':lab},vs.map(function(t){var o=h('option',{value:t.id,text:t.name});if(t.id===val)o.selected=true;return o}));return s};
 var sa=pickV('xw_a',a,'First vocabulary'),sb=pickV('xw_b',b,'Second vocabulary');
 sa.onchange=sb.onchange=function(){crosswalkPanel(sa.value,sb.value)};
 var A=vocabById(a),B=vocabById(b),links=crossLinks(a,b),pairs=sameWords([a,b]);
 var reopen=function(){setTimeout(function(){crosswalkPanel(a,b)},60)};
 var opts=function(vid){return conceptsOf(vid).map(function(c){return [c.id,vLabel(c)]})};
 modal('Crosswalk',h('div',{class:'stack'},
  h('p',{class:'small mute',text:'Links between the concepts of two vocabularies. A match says how close (W3C SKOS). A false friend is the same word with a different meaning.'}),
  h('div',{class:'row'},sa,h('span',{text:'and'}),sb),
  links.length?tbl(['From','Link','To','Why','By',''],links.map(function(r){var f=conceptById(r.from),t=conceptById(r.to),diff=String(r.label).toLowerCase()==='differs from';
   return h('tr',null,td(vLabel(f)),td(diff?h('span',{class:'pill warn',text:'false friend'}):(strengthOf(r.strength)||[r.strength||'close','Close match'])[1]),td(vLabel(t)),td(r.why||'\u2013'),td(r.by==='claude'?'Claude (not checked)':(whoMade(r)||'\u2013')),
    td(btn('Remove',guard(function(){return del('relations',r.id).then(reopen)}))))})):h('p',{class:'empty',text:'No links between '+A.name+' and '+B.name+' yet.'}),
  h('h3',{text:'Same word, check the meaning'}),
  pairs.length?h('ul',{class:'vpick'},pairs.map(function(p){var lA=p.a.topic===a?p.a:p.b,lB=lA===p.a?p.b:p.a;
   return h('li',null,h('b',{text:vLabel(lA)+' / '+vLabel(lB)}),' ',h('span',{class:'pill'+(p.state==='mapped (exact)'||p.state==='mapped (close)'?'':' warn'),text:p.state}),
    linkSuggestion({a:lA,b:lB,whereA:'In '+A.name,whereB:'In '+B.name,title:vLabel(lA)+' / '+vLabel(lB),about:'Do these two words mean the same?',why:'Both are called "'+p.word+'".',details:['Now: '+p.state],acts:[{label:'Same meaning',run:function(why){return saveCross(lA,lB,'exact',why).then(reopen)}},
     {label:'Different meaning',form:true,run:function(why){formModal('How do they differ?',[{id:'why',label:'How the meanings differ',type:'textarea',value:why}],'Save',function(v){return saveCross(lA,lB,'differs',v.why).then(function(){reopen();return false})})}}]}))})):h('p',{class:'empty',text:'No word appears in both.'}),
  h('h3',{text:'Add a link'}),
  formEl([{id:'x',label:'Concept in '+A.name,type:'select',options:opts(a)},{id:'k',label:'Link',type:'select',options:XW_KINDS},{id:'y',label:'Concept in '+B.name,type:'select',options:opts(b)},{id:'why',label:'Why (needed for a false friend)'}],'Add link',
   function(v){return saveCross(conceptById(v.x),conceptById(v.y),v.k,v.why).then(function(){reopen();return false})})))}
/* the Library offers the Crosswalk; the term picker warns about false friends */
(function(){var lp=libraryPanel;libraryPanel=function(){lp.apply(this,arguments);var st=dlg.querySelector('.stack');if(st&&vocabList().length>1)st.insertBefore(btn('Crosswalk',function(){crosswalkPanel()}),st.children[1]||null)}})();
(function(){var tp=termPicker;termPicker=function(word){tp.apply(this,arguments);var st=dlg.querySelector('.stack'),ns=falseFriendNotes(word);
 if(st&&ns.length)st.insertBefore(h('div',{class:'xwarn',role:'note'},ns.map(function(n){return h('p',{class:'small',text:n})})),st.firstChild)}})();
/* Claude sees crosswalk links and false friends with each candidate, and may propose links (never checked) */
(function(){var vt=vocabTool;vocabTool=function(){var t=vt.apply(this,arguments),ex=t.execute;t.execute=function(a){var out=ex(a);if(!(a&&a.word))return out;
 var cs=termCandidates(a.word,T),rows=JSON.parse(out);rows.forEach(function(r,i){var c=cs[i]&&cs[i].item;if(!c)return;
  r.links=(S.rels||[]).filter(function(x){return isXLink(x)&&(x.from===c.id||x.to===c.id)}).map(function(x){var o=conceptById(x.from===c.id?x.to:x.from);return {to:o?vLabel(o):'',link:String(x.label).toLowerCase()==='differs from'?'false friend':'maps to ('+(x.strength||'close')+')',why:x.why||''}})});
 return JSON.stringify({candidates:rows,warnings:falseFriendNotes(a.word)})};return t}})();
function crossTool(){return {name:'propose_crosswalk',description:'Propose a crosswalk link between two concepts in different vocabularies. link is exact, close, broader, narrower, related, or differs (a false friend: same word, different meaning; give why). Concepts are given as "Name (Qualifier)" or a name. Your links are saved as not checked for a person to review.',
 inputSchema:{type:'object',properties:{from:{type:'string'},to:{type:'string'},link:{type:'string'},why:{type:'string'}},required:['from','to','link']},
 execute:function(a){var find=function(s){s=String(s||'').trim();var all=[];vocabOrder(T).forEach(function(v){all=all.concat(conceptsOf(v))});
   return all.filter(function(c){return vLabel(c).toLowerCase()===s.toLowerCase()})[0]||all.filter(function(c){return String(c.name).toLowerCase()===s.toLowerCase()})[0]||null};
  var x=find(a.from),y=find(a.to);if(!x||!y)return 'Not found: '+(!x?a.from:a.to)+'. Read get_vocabulary first.';
  return saveCross(x,y,String(a.link||'').toLowerCase(),a.why,'claude').then(function(){return 'proposed, not checked: '+vLabel(x)+' '+a.link+' '+vLabel(y)})}}}
regTool(function(){return crossTool()});
