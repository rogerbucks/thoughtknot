/* ---------- research tools, release 1: find and trust sources (stream R, spec/26) ----------
 The Evidence view lists the workspace's sources with what is known about each.
 Find sources: you approve the exact search words, Claude searches the web and scholarly indexes,
 and you pick which results to keep. Check citation: Claude reads Crossref for the DOI, flags a
 retraction and finds a legal free copy. Snapshot: Claude finds an archived copy and the exact
 quote that supports the source. Everything Claude writes is marked 'ai' and stays not checked. */
var EV={found:[],q:'',busy:''};
/* outside services only with the person's OK (spec/12): name what Claude will consult before it goes */
var EV_SVC={find:'Claude will search the web, including OpenAlex and Semantic Scholar.',cite:'Claude will read Crossref (with its Retraction Watch data) and Unpaywall.',snap:'Claude will read the Wayback Machine.'};
function evGate(k){return typeof svcAllow==='function'?svcAllow('web',EV_SVC[k]):Promise.resolve()}
/* one key per source: the DOI when known, else the address without case, fragment or end slash */
function srcKey(o){var d=normDoi(o&&o.doi);if(d)return 'doi:'+d;var u=str(o&&o.url).trim().toLowerCase().replace(/#.*$/,'').replace(/\/+$/,'');return u?'url:'+u:''}
function normDoi(d){var m=/(10\.\d{4,9}\/\S+)/i.exec(str(d));return m?m[1].replace(/[.,;)]+$/,'').toLowerCase():''}
function srcByKey(k){return SR.find(function(x){return srcKey(x)===k})}
function evQuery(){var pg=S.page&&PG.find(function(p){return p.id===S.page});return trunc([T&&T.name,pg&&pg.name].filter(Boolean).join(': '),200)}
var FIND_SCHEMA='{"sources":[{"url":"https://...","title":"","owner":"publisher or author","doi":"10.x/y or empty","date":"YYYY or YYYY-MM-DD","type":"paper|standard|regulator|vendor|news|other","why":"one sentence: what it adds"}]}';
function findPrompt(q){return 'Find up to 8 reliable sources for this research question: '+JSON.stringify(q)+'.\nPrefer primary sources: scholarly papers (OpenAlex, Semantic Scholar), standards bodies, regulators and the owner\'s own pages. Give each source\'s real address; no guesses. Return ONLY JSON: '+FIND_SCHEMA}
function cleanFound(d){var seen={};return arr(d&&d.sources).map(function(x){var u=str(x&&x.url);return {url:/^https:\/\//.test(u)?u:'',title:trunc(str(x&&x.title),300),owner:trunc(str(x&&x.owner),200),doi:normDoi(x&&x.doi),date:trunc(str(x&&x.date),20),type:str(x&&x.type)||'other',why:trunc(str(x&&x.why),400)}}).filter(function(x){var k=srcKey(x);if(!x.url||!k||seen[k])return false;seen[k]=1;return true}).slice(0,8)}
function findSources(q){
 if(!S.sample)return Promise.reject(new Error('Claude is not available here, so sources cannot be searched.'));
 EV.q=q;
 return evGate('find').then(function(){EV.busy='find';render();return S.sample(findPrompt(q),{webSearch:true,modelTier:'default',cache:false}).then(function(res){EV.found=cleanFound(parseJson(res.text)).map(function(x){x.have=!!srcByKey(srcKey(x));x.pick=!x.have;return x});EV.busy='';render()})}).catch(function(e){EV.busy='';render();throw e});
}
function findForm(){openForm('Find sources',[{id:'q',label:'Search for',type:'textarea',value:EV.q||evQuery(),hint:'Only these words leave the app. Check they hold nothing private. '+EV_SVC.find}],'Search',function(v){if(!v.q)throw new Error('Say what to search for.');dlg.close();guard(function(){return findSources(v.q)})();return false})}
/* keep the picked results: one change with one Undo, written as Claude's, never official */
function keepFound(){var pick=EV.found.filter(function(x){return x.pick&&!x.have});if(!pick.length)return Promise.resolve();
 var ops=pick.map(function(x){return opNew('sources',T.id,uid(),{topic:T.id,url:x.url,title:x.title||x.url,owner:x.owner,how:'search',doi:x.doi,date:x.date,stype:x.type,why:x.why,query:EV.q,by:'claude',status:'not checked',createdAt:now()})});
 return asSrc('ai',function(){return opsRun(ops,'Claude: '+pick.length+' sources found. Not checked')}).then(function(){EV.found=[];render()});
}
/* ---------- citation check: Crossref details, retraction flag, legal free copy ---------- */
var CITE_SCHEMA='{"found":true,"doi":"10.x/y","title":"","authors":["Family, Given"],"published":"YYYY-MM-DD","publisher":"","type":"journal-article|book|report|standard|web page|other","retracted":false,"retraction":"what and when, or empty","oaUrl":"https://... legal free copy or empty","couldNotConfirm":""}';
function citePrompt(s){return 'Check this source\'s citation.\nSource: '+JSON.stringify({url:s.url,title:s.title,doi:s.doi||''})+'\nFind its DOI if it has one. Read its record at https://api.crossref.org/works/<DOI>. Check for retractions or corrections (Crossref update-type:retraction, Retraction Watch). Find a legal free copy (Unpaywall or the publisher). Say what you could not confirm. Return ONLY JSON: '+CITE_SCHEMA}
function citeFields(d){var oa=str(d&&d.oaUrl);return {doi:normDoi(d&&d.doi),authors:arr(d&&d.authors).map(str).filter(Boolean).slice(0,30),published:trunc(str(d&&d.published),20),publisher:trunc(str(d&&d.publisher),200),ctype:trunc(str(d&&d.type),40),retracted:!!(d&&d.retracted===true),retraction:trunc(str(d&&d.retraction),400),oaUrl:/^https:\/\//.test(oa)?oa:'',citeNote:trunc(str(d&&d.couldNotConfirm),400),citeAt:now()}}
function checkCite(s){
 if(!S.sample)return Promise.reject(new Error('Claude is not available here, so citations cannot be checked.'));
 return evGate('cite').then(function(){EV.busy='cite:'+s.id;render();return S.sample(citePrompt(s),{webSearch:true,modelTier:'default',cache:false}).then(function(res){var d=parseJson(res.text);if(!d||d.found===false)throw new Error('Claude could not find this citation. '+str(d&&d.couldNotConfirm));
  var f=citeFields(d),dup=f.doi&&SR.find(function(x){return x.id!==s.id&&normDoi(x.doi)===f.doi});
  return asSrc('ai',function(){return opsRun([opUpd('sources',s,f)],'Claude: citation checked')}).then(function(){EV.busy='';toast(f.retracted?'Retracted: '+(f.retraction||'see the source.'):(dup?'Checked. The same DOI is also "'+(dup.title||dup.url)+'".':'Citation checked. Still not checked by you.'))})
 })}).catch(function(e){EV.busy='';render();throw e});
}
/* ---------- snapshot: archived copy, the quote that matters, and the date seen ---------- */
var SNAP_SCHEMA='{"archived":true,"snapUrl":"https://web.archive.org/web/...","snapDate":"YYYY-MM-DD","quote":"exact words from the page, at most 300 characters","clause":"section or clause number, or empty"}';
function snapPrompt(s){return 'Find an archived copy of this page and the words that matter.\nPage: '+s.url+'\nWhy it is a source: '+(s.why||s.title||'')+'\nUse the Wayback Machine (https://archive.org/wayback/available?url=<page>) for the newest capture. Quote the page exactly, at most 300 characters; never reword. Return ONLY JSON: '+SNAP_SCHEMA}
function snapFields(d){var u=str(d&&d.snapUrl);return {snapUrl:/^https:\/\/web\.archive\.org\//.test(u)?u:'',snapDate:trunc(str(d&&d.snapDate),20),quote:trunc(str(d&&d.quote),300),clause:trunc(str(d&&d.clause),60),seenAt:today()}}
function snapshot(s){
 if(!S.sample)return Promise.reject(new Error('Claude is not available here, so snapshots cannot be found.'));
 return evGate('snap').then(function(){EV.busy='snap:'+s.id;render();return S.sample(snapPrompt(s),{webSearch:true,modelTier:'default',cache:false}).then(function(res){var f=snapFields(parseJson(res.text)||{});
  return asSrc('ai',function(){return opsRun([opUpd('sources',s,f)],'Claude: snapshot recorded')}).then(function(){EV.busy='';toast(f.snapUrl?'Snapshot recorded.':'No archived copy yet. Use "Save to archive", then try again.')})
 })}).catch(function(e){EV.busy='';render();throw e});
}
function saveLink(s){return 'https://web.archive.org/save/'+s.url}
/* opening the save page sends the address to the Internet Archive, so it asks first */
function openArchive(s){return (typeof svcAllow==='function'?svcAllow('site:web.archive.org','Save to archive sends this page\'s address to the Internet Archive.'):Promise.resolve()).then(function(){window.open(saveLink(s),'_blank','noopener')})}
/* ---------- the Evidence view ---------- */
function evFlags(s){var o=[];if(s.retracted)o.push(h('span',{class:'pill bad',text:'Retracted'}));if(s.by==='claude')o.push(h('span',{class:'pill todo',text:'Found by Claude'}));if(s.doi)o.push(h('span',{class:'small mute',text:' DOI '+s.doi}));return o}
function evRow(s){var busy=EV.busy==='cite:'+s.id||EV.busy==='snap:'+s.id;
 return h('tr',{'data-id':s.id},td(ext(s.url,s.title||s.url),h('div',{class:'small mute',text:[s.owner,s.published||s.date,(s.authors||[]).slice(0,3).join('; ')].filter(Boolean).join(' \u00b7 ')}),evFlags(s),s.citeNote?h('div',{class:'small mute',text:'Could not confirm: '+s.citeNote}):null),
  td(s.snapUrl?ext(s.snapUrl,'Archived '+(s.snapDate||'')):h('span',{class:'mute',text:'None'}),s.quote?h('blockquote',{class:'small',text:'\u201c'+s.quote+'\u201d'+(s.clause?' ('+s.clause+')':'')}):null,s.oaUrl?h('div',{class:'small'},ext(s.oaUrl,'Free copy')):null),
  td(busy?h('span',{class:'mute',text:'Working\u2026'}):h('div',{class:'acts'},h('button',{class:'btn small',type:'button',title:EV_SVC.cite,text:s.citeAt?'Check again':'Check citation',onclick:guard(function(){return checkCite(s)})}),h('button',{class:'btn small',type:'button',title:EV_SVC.snap,text:'Snapshot',onclick:guard(function(){return snapshot(s)})}),s.snapUrl?null:btn('Save to archive',guard(function(){return openArchive(s)})))))}
function foundSec(){if(EV.busy==='find')return sec('Searching',h('p',{class:'mute',text:'Claude is searching for "'+trunc(EV.q,80)+'". This can take a minute.'}));if(!EV.found.length)return null;
 return sec('Found for "'+trunc(EV.q,80)+'"',h('p',{class:'sowhat',text:'Tick what to keep. Kept sources arrive not checked, marked as found by Claude.'}),
  h('ul',{class:'found'},EV.found.map(function(x){var c=h('input',{type:'checkbox','aria-label':'Keep '+(x.title||x.url)});c.checked=x.pick;c.disabled=x.have;c.onchange=function(){x.pick=c.checked};
   return h('li',null,h('label',{class:'chk'},c,h('b',{text:x.title||x.url})),' ',ext(x.url,'open'),h('div',{class:'small mute',text:[x.type,x.owner,x.date,x.have?'already here':''].filter(Boolean).join(' \u00b7 ')}),x.why?h('div',{class:'small',text:x.why}):null)})),
  h('div',{class:'row'},talkActs([{label:'Keep ticked',run:guard(keepFound),cls:'primary'},{label:'Discard',run:function(){EV.found=[];render()}}],function(){return {key:'found'+EV.q,title:'Which of these sources to keep?',about:'Found for '+EV.q+'. Not checked',
   details:EV.found.map(function(x){return (x.pick?'Ticked: ':'Not ticked: ')+[x.title||x.url,x.type,x.owner,x.date,x.have?'already here':'',x.why].filter(Boolean).join(' \u00b7 ')})}})))}
regView('evidence',{label:'Evidence'});
VIEWS.evidence=function(){
 if(!T)return noTopic();
 var rows=SR.slice().sort(function(a,b){return (b.retracted?1:0)-(a.retracted?1:0)||(b.createdAt||0)-(a.createdAt||0)}),root=h('div',{class:'stack'});
 var nR=SR.filter(function(x){return x.retracted}).length,nS=SR.filter(function(x){return x.snapUrl}).length,nC=SR.filter(function(x){return x.citeAt}).length;
 root.append(sec('Evidence',h('p',{class:'sowhat',text:SR.length+' sources. '+nC+' citations checked, '+nS+' archived'+(nR?', '+nR+' retracted.':'.')+' Only your Confirm makes anything official.'}),
  h('div',{class:'row'},btn('Find sources',S.sample?findForm:function(){toast('Claude is not available here.')},'primary'))));
 var f=foundSec();if(f)root.append(f);
 root.append(sec('Sources',rows.length?tbl(['Source','Snapshot and quote',''],rows.map(evRow)):h('p',{class:'empty',text:'No sources yet. Find some, or add them as you research.'})));
 return root;
};
if(window.__calls&&window.__store)window.__ev={srcKey:srcKey,normDoi:normDoi,cleanFound:cleanFound};
/* the view's name in the side bar and tabs */
