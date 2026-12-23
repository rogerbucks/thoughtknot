/* ---------- workspace data sources (stream G) ---------- */
// A workspace can start from what the owner already has: an Obsidian vault folder, web pages,
// or a third-party app through the viewer's own connectors. Each source keeps its filters
// (sub-folders, tags, words) and imports into Master data as not checked, with a link back to
// where each record came from. Re-running updates what changed and never makes anything official.
var FEED_TYPES=[['obsidian','Obsidian vault (choose the folder)'],['web','Web pages'],['connector','An app through your connectors']];
function feedsHere(){return (S.feeds||[]).filter(function(f){return T&&f.topic===T.id})}
function csv(v){return String(v||'').split(',').map(function(x){return x.trim()}).filter(Boolean)}
function feedForm(fd){
 var c=(fd&&fd.config)||{},fl=(fd&&fd.filters)||{};
 openForm(fd?'Edit data source':'Add a data source',[
  {id:'name',label:'Name',value:fd?fd.name:'',placeholder:'My standards vault'},
  {id:'type',label:'Type',type:'select',options:FEED_TYPES,value:fd?fd.type:'obsidian'},
  {id:'kind',label:'Import as',type:'select',options:KINDS.map(function(k){return [k[0],k[1]]}),value:fd?fd.kind:'term',hint:'A note\'s own "kind" or "type" property wins when it names a kind in this workspace.'},
  {id:'folders',label:'Obsidian: only these sub-folders',value:(fl.folders||[]).join(', '),placeholder:'Research/Standards, Glossary',hint:'Comma-separated, from the vault root. Empty means the whole vault.'},
  {id:'exclude',label:'Obsidian: leave out these sub-folders',value:(fl.exclude||[]).join(', '),placeholder:'Daily, Templates'},
  {id:'tags',label:'Only notes with any of these tags',value:(fl.tags||[]).join(', '),placeholder:'standard, framework'},
  {id:'words',label:'Only records containing these words',value:(fl.words||[]).join(', ')},
  {id:'urls',label:'Web: page addresses, one per line',type:'textarea',value:(c.urls||[]).join('\n')},
  {id:'ask',label:'Web or app: what to pick out',value:c.ask||'',placeholder:'Standards, frameworks and key terms'},
  {id:'server',label:'App: connector name',value:c.server||'',placeholder:'Notion'},
  {id:'tool',label:'App: tool name',value:c.tool||'',placeholder:'search'},
  {id:'args',label:'App: tool input (JSON), the saved view or search',type:'textarea',value:c.args?JSON.stringify(c.args):'',placeholder:'{"query":"standards"}'},
  {id:'refresh',label:'Refresh',type:'select',options:[['manual','When I run it'],['daily','Remind me daily'],['weekly','Remind me weekly']],value:fd?fd.refresh:'manual'}],'Save',function(v){
  if(!v.name)throw new Error('Name the source.');
  var urls=String(v.urls||'').split('\n').map(function(x){return x.trim()}).filter(Boolean).slice(0,10);
  if(v.type==='web'){if(!urls.length)throw new Error('Give at least one page address.');if(urls.some(function(u){return !/^https:\/\//.test(u)}))throw new Error('Page addresses must start with https://');}
  var args={};if(v.type==='connector'){if(!v.server||!v.tool)throw new Error('Give the connector and tool names.');if(v.args){try{args=JSON.parse(v.args)}catch(e){throw new Error('The tool input must be JSON.')}}}
  var o={topic:T.id,name:v.name,type:v.type,kind:v.kind,refresh:v.refresh,filters:{folders:csv(v.folders),exclude:csv(v.exclude),tags:csv(v.tags).map(function(t){return t.replace(/^#/,'').toLowerCase()}),words:csv(v.words).map(function(w){return w.toLowerCase()})},
   config:{urls:urls,ask:v.ask,server:v.server,tool:v.tool,args:args,vault:c.vault||''},lastRun:fd?fd.lastRun||0:0,got:(fd&&fd.got)||[],lastResult:(fd&&fd.lastResult)||'',lastCount:fd?fd.lastCount||0:0,createdAt:fd?fd.createdAt:now()};
  return put('feeds',fd?fd.id:uid(),o);
 });
}
// --- Obsidian ---
function parseNote(path,text){
 var fm={},body=text,m=/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
 if(m){body=text.slice(m[0].length);var key='';m[1].split(/\r?\n/).forEach(function(l){var kv=/^([A-Za-z0-9_-]+):\s*(.*)$/.exec(l);if(kv){key=kv[1].toLowerCase();var val=kv[2].trim();if(/^\[.*\]$/.test(val))fm[key]=val.slice(1,-1).split(',').map(function(x){return x.trim().replace(/^["']|["']$/g,'')}).filter(Boolean);else fm[key]=val.replace(/^["']|["']$/g,'')}else{var li=/^\s*-\s+(.*)$/.exec(l);if(li&&key){if(!Array.isArray(fm[key]))fm[key]=fm[key]?[fm[key]]:[];fm[key].push(li[1].trim().replace(/^["']|["']$/g,''))}}})}
 var tags=[].concat(fm.tags||[]).map(function(t){return String(t).replace(/^#/,'').toLowerCase()});(body.match(/(^|\s)#([A-Za-z][\w\/-]*)/g)||[]).forEach(function(t){tags.push(t.trim().slice(1).toLowerCase())});
 var links=[];body.replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g,function(_,t){links.push(t.trim());return _});
 var file=path.split('/').pop().replace(/\.md$/i,''),paras=body.replace(/^#.*$/mg,'').replace(/(^|\s)#[A-Za-z][\w\/-]*/g,'$1').split(/\n\s*\n/).map(function(p){return p.replace(/\s+/g,' ').trim()}).filter(Boolean);
 return {path:path,title:str(fm.title)||file,file:file,fm:fm,tags:tags,links:links,first:paras[0]||'',body:body};
}
/* Frontmatter keys the import does not map to its own boxes become the item's properties. */
var FM_USED=['title','tags','kind','type','code','owner','version','definition','aliases','aka','source','url'];
function fmProps(fm){var o={};Object.keys(fm||{}).forEach(function(k){if(FM_USED.indexOf(k)<0&&PROP_RESERVED.indexOf(k)<0)o[k]=typeof fm[k]==='string'?propVal(fm[k]):fm[k]});return o}
function inFolders(path,fl){var p=path.split('/').slice(1).join('/');var dir=p.split('/').slice(0,-1).join('/');
 var under=function(list){return list.some(function(f){f=f.replace(/^\/|\/$/g,'');return dir===f||dir.indexOf(f+'/')===0})};
 if(fl.exclude&&fl.exclude.length&&under(fl.exclude))return false;return !(fl.folders&&fl.folders.length)||under(fl.folders)}
function passes(n,fl){if(fl.tags&&fl.tags.length&&!n.tags.some(function(t){return fl.tags.indexOf(t)>=0||fl.tags.some(function(x){return t.indexOf(x+'/')===0})}))return false;
 if(fl.words&&fl.words.length){var t=(n.title+' '+n.body).toLowerCase();if(!fl.words.some(function(w){return t.indexOf(w)>=0}))return false}return true}
function hashOf(s){var h=0;s=String(s);for(var i=0;i<s.length;i++){h=(h*31+s.charCodeAt(i))|0}return String(h)}
function importNotes(fd,files){
 var vault=files.length?String(files[0].webkitRelativePath||files[0].name).split('/')[0]:'';
 var md=files.filter(function(f){return /\.md$/i.test(f.name)&&inFolders(f.webkitRelativePath||('x/'+f.name),fd.filters||{})});
 return Promise.all(md.map(function(f){return f.text().then(function(t){return parseNote(f.webkitRelativePath||('x/'+f.name),t)})})).then(function(notes){
  notes=notes.filter(function(n){return passes(n,fd.filters||{})}).slice(0,500);
  return upsertRecords(fd,notes.map(function(n){var k=kindIds().indexOf(String(n.fm.kind||n.fm.type||'').toLowerCase())>=0?String(n.fm.kind||n.fm.type).toLowerCase():fd.kind;
   return {ref:'obsidian://open?vault='+encodeURIComponent(vault)+'&file='+encodeURIComponent(n.path.split('/').slice(1).join('/').replace(/\.md$/i,'')),kind:k,name:n.title,code:str(n.fm.code),owner:str(n.fm.owner),version:str(n.fm.version),definition:str(n.fm.definition)||trunc(n.first,400),aka:akaList(n.fm.aliases||n.fm.aka),url:/^https:\/\//.test(str(n.fm.source||n.fm.url))?str(n.fm.source||n.fm.url):'',note:'From Obsidian: '+n.path,props:fmProps(n.fm),tags:n.tags,file:n.file,links:n.links,hash:hashOf(n.title+'|'+n.body+'|'+JSON.stringify(n.fm))}}),{vault:vault});
 });
}
// --- shared: write imported records, update changed ones, link wikilinks ---
function upsertRecords(fd,recs,extra){
 if(!T||fd.topic!==T.id)return Promise.reject(new Error('Another workspace was opened, so "'+fd.name+'" was not refreshed.'));
 var byRef={};I.forEach(function(i){if(i.ext&&i.ext.feed===fd.id)byRef[i.ext.ref]=i});
 var cnt={},added=0,changed=0,same=0,waits=0,auto=fd.auto,jobs=[],idOf={},srcNew={};
 KINDS.forEach(function(k){cnt[k[0]]=I.filter(function(i){return i.kind===k[0]}).reduce(function(m,i){return Math.max(m,parseInt(String(i.ref).replace(/^[A-Z]+/,''),10)||0)},0)});
 recs.forEach(function(r){var old=byRef[r.ref]||null;
  if(!old){var dup=findItem(r.name);if(dup){idOf[r.file||r.name]=dup.id;same++;return}}
  if(auto&&!old&&feedaGone(fd,r.ref))return;
  if(old&&old.ext.hash===r.hash){idOf[r.file||r.name]=old.id;same++;return}
  if(auto&&old&&!feedaMayChange(fd,old)){idOf[r.file||r.name]=old.id;waits++;return}
  var sp=null;if(r.props){try{sp=splitProps(r.kind,r.props)}catch(e){sp={f:{},props:r.props}}}
  var pre=(KINDS.filter(function(k){return k[0]===r.kind})[0]||KINDS[0])[2],id=old?old.id:uid();idOf[r.file||r.name]=id;
  var o={topic:T.id,kind:r.kind,ref:old?old.ref:pre+(++cnt[r.kind]),name:r.name,code:r.code||'',owner:r.owner||'',version:r.version||'',asOf:r.asOf||'',url:r.url||'',impact:old?old.impact:'Medium',status:'not checked',key:old?!!old.key:false,own:false,note:r.note,definition:r.definition||'',aka:r.aka||[],f:Object.assign({},old?old.f||{}:{},sp?sp.f:{}),props:sp?sp.props:(old&&old.props)||{},ext:{feed:fd.id,ref:r.ref,hash:r.hash,at:today(),rev:(old?old.rev||0:0)+1},fromFeed:fd.id,createdAt:old?old.createdAt:now()};
  if(r.tags&&r.tags.length||old&&old.tags)o.tags=typeof tagList==='function'?tagList([].concat(old&&old.tags||[],r.tags||[])):[].concat(old&&old.tags||[],r.tags||[]);
  if(old)changed++;else added++;jobs.push(old?opReplace('items',old,o):opNew('items',T.id,id,o));
  if(/^https:\/\//.test(o.url)&&!SR.some(function(x){return x.url===o.url})&&!srcNew[o.url]){var sid=uid();srcNew[o.url]=1;jobs.push(opNew('sources',T.id,sid,{topic:T.id,url:o.url,title:o.name||o.url,owner:o.owner||'',how:'linked',createdAt:now()}))}
 });
 var links=0;recs.forEach(function(r){var a=idOf[r.file||r.name];(r.links||[]).forEach(function(t){var b=idOf[t]||(findItem(t)||{}).id;if(!a||!b||a===b)return;if(R.some(function(x){return x.from===a&&x.to===b}))return;links++;jobs.push(opNew('relations',T.id,uid(),{topic:T.id,from:a,to:b,label:'references',status:'my link',note:'linked in the source',why:'The source note links to it.',by:'import',createdAt:now()}))})});
 if(auto){auto.say=added+' new, '+changed+' changed'+(waits?'. '+waits+(waits===1?' differs':' differ')+' at the source. Press Refresh to take the new words':'')+'.';auto.got=feedaGot(fd,recs);if(!jobs.length)return Promise.resolve([])}
 var cfg=Object.assign({},fd.config||{},extra||{}),cur=(S.feeds||[]).find(function(x){return x.id===fd.id})||fd;
 jobs.push(opUpd('feeds',cur,{lastRun:now(),lastCount:added+changed,config:cfg,got:feedaGot(cur,recs),lastResult:added+' new, '+changed+' changed, '+same+' unchanged or already here, '+links+' links'}));
 return withAct('Import: '+fd.name,{ids:[fd.id]},function(){return opsRun(jobs,fd.name+': '+added+' new, '+changed+' changed, '+links+' links. All not checked')})
}
// --- web and app: Claude picks out records from what the source returns ---
var FEED_SCHEMA='{"items":[{"kind":"one of the workspace kinds","name":"name first","code":"","owner":"","version":"","definition":"plain English, one sentence","aka":["other names"],"url":"https://... where it is stated"}]}';
function extractRecords(fd,content,web){
 var p='Pick out '+(fd.config.ask||'the key standards, frameworks and terms')+' from '+(web?'this page: '+content:'this data from '+fd.config.server+':\n'+trunc(content,12000))+'\nWorkspace kinds: '+kindIds().join(', ')+'. Only what the source states; no guesses. At most 20 records. Return ONLY JSON: '+FEED_SCHEMA;
 return S.sample(p,{webSearch:!!web,modelTier:'default',cache:false}).then(function(res){var d=parseJson(res.text)||{};
  return arr(d.items).slice(0,20).map(function(x){var nm=str(x&&x.name);var k=kindIds().indexOf(str(x&&x.kind))>=0?str(x.kind):fd.kind;var u=str(x&&x.url);
   return {ref:(web?content:fd.config.server+':'+fd.config.tool)+'#'+nm.toLowerCase(),kind:k,name:nm,code:str(x&&x.code),owner:str(x&&x.owner),version:str(x&&x.version),definition:str(x&&x.definition),aka:akaList(x&&x.aka),url:/^https:\/\//.test(u)?u:(web?content:''),note:'From '+fd.name+(web?': '+content:''),hash:hashOf(JSON.stringify(x))}}).filter(function(r){return r.name&&passes({title:r.name,body:r.definition||'',tags:[]},Object.assign({},fd.filters,{tags:[]}))});
 });
}
function runFeed(fd){
 if(fd.type==='obsidian'){var inp=h('input',{type:'file',multiple:true,webkitdirectory:true,style:'display:none'});document.body.append(inp);
  return new Promise(function(ok,no){inp.onchange=function(){var fs=[].slice.call(inp.files||[]);inp.remove();if(!fs.length)return ok();importNotes(fd,fs).then(ok,no)};inp.click()})}
 if(!S.sample)return Promise.reject(new Error('Claude is not available here, so web and app sources cannot run.'));
 if(fd.type==='web')return fd.config.urls.reduce(function(p,u){return p.then(function(all){return extractRecords(fd,u,true).then(function(r){return all.concat(r)})})},Promise.resolve([])).then(function(recs){recs.forEach(function(r){if(/^https:\/\//.test(r.url))addSource(r.url,r.name,r.owner,'search')});return upsertRecords(fd,recs)});
 return connCall(fd.config.server,fd.config.tool,fd.config.args||{}).then(function(c){var raw=typeof c==='string'?c:JSON.stringify(c),seen=hashOf(raw);
  /* the same answer as last time holds nothing new, so an automatic refresh does not ask Claude */
  if(fd.auto&&fd.config.seen===seen)return upsertRecords(fd,[]);
  return extractRecords(fd,raw,false).then(function(recs){return upsertRecords(fd,recs,{seen:seen})})});
}
function feedDue(fd){var d={daily:864e5,weekly:6048e5}[fd.refresh];return !!d&&(!fd.lastRun||now()-fd.lastRun>d)}
regView('feeds',{label:'Data sources',rank:35});
VIEWS.feeds=function(){
 if(!T)return noTopic();
 var fs=feedsHere(),root=h('div',{class:'stack'}),n=I.filter(function(i){return i.fromFeed}).length;
 root.append(sec('Data sources',h('p',{class:'sowhat',text:'Start this workspace from what you already have. Everything imported lands in Master data as not checked, with a link back to where it came from. Only your Confirm makes anything official.'+(n?' '+n+' items came from sources so far.':'')}),
  h('div',{class:'row'},btn('Add a data source',function(){feedForm()}),feedaAllBtn(fs)),
  fs.length?tbl(['Source','Filters','Last run',''],fs.map(function(fd){var fl=fd.filters||{};return h('tr',{'data-id':fd.id},td(h('b',{text:fd.name}),h('div',{class:'small mute',text:(FEED_TYPES.filter(function(t){return t[0]===fd.type})[0]||['',''])[1]+' \u2192 '+fd.kind}),feedDue(fd)?h('span',{class:'pill todo',text:'Refresh due'}):null),
   td([fl.folders&&fl.folders.length?'Folders: '+fl.folders.join(', '):'',fl.exclude&&fl.exclude.length?'Not: '+fl.exclude.join(', '):'',fl.tags&&fl.tags.length?'Tags: '+fl.tags.join(', '):'',fl.words&&fl.words.length?'Words: '+fl.words.join(', '):'',fd.type==='web'?(fd.config.urls||[]).length+' page(s)':'',fd.type==='connector'?fd.config.server+' / '+fd.config.tool:''].filter(Boolean).join('; ')||'Everything'),
   td(fd.lastRun?new Date(fd.lastRun).toLocaleString():'Never',fd.lastResult?h('div',{class:'small mute',text:fd.lastResult}):null,feedaPick(fd)),
   td(h('div',{class:'acts'},feedaBtn(fd),btn('Edit',function(){feedForm(fd)}),btn('Delete',function(){askConfirm('Delete data source','Delete "'+fd.name+'"? Items it imported stay in Master data.','Delete',function(){return del('feeds',fd.id)})},'danger'))))})):h('p',{class:'empty',text:'No data sources yet.'})));
 root.append(sec('How each kind of source works',h('ul',{class:'small'},
  h('li',null,h('b',{text:'Obsidian: '}),'choose the vault folder on this device. Sub-folders, tags and words pick which notes come in. A note\'s title, aliases, first paragraph and properties (code, owner, version, source) fill the record; [[links]] between notes become "references" links. Nothing is uploaded anywhere: the notes are read in this page.'),
  h('li',null,h('b',{text:'Web pages: '}),'Claude reads each page and picks out what you asked for, with the page as the source.'),
  h('li',null,h('b',{text:'Apps: '}),'the app calls one tool of your connector (for example a saved view or search in Notion or Google Drive) with your own sign-in, then Claude picks out the records. The app must list that connector, and you approve it the first time.'))));
 return root;
};
/* ---------- shared connector layer (streams G and E) ----------
   One place calls the viewer's connectors, so sources (read) and export (send) share errors and wording.
   The page must also declare each server+tool in its manifest; nothing here can add to that. */
var SEND_PRESETS=[
 {id:'applenotes',name:'Apple Notes (on this Mac)',server:'host:apple-notes',tool:'',args:'{"title":"{{title}}","body":"{{text}}"}',hint:'Needs a local Apple Notes MCP server added to the Claude desktop app. Set the tool name it offers.'},
 {id:'fastmail',name:'Fastmail note',server:'Fastmail',tool:'create_note',args:'{"title":"{{title}}","body":"{{text}}"}',hint:'Uses your Fastmail connector.'},
 {id:'custom',name:'Another connector',server:'',tool:'',args:'{"title":"{{title}}","text":"{{text}}"}',hint:'Any connector you have that can create a note, doc or message.'}];
function connCall(server,tool,args){var C=window.claude;
 if(!server||!tool)return Promise.reject(new Error('Pick a connector and a tool first.'));
 return (C&&C.use?C.use('mcp'):Promise.resolve(null)).then(function(mcp){
  if(!mcp)throw new Error('Your connectors are not available to this app here. The app must declare "'+server+'" and you must allow it.');
  return mcp.callTool(server,tool,args||{})}).then(function(res){return res&&res.payload!=null?res.payload:res},function(e){
  var c=e&&e.code;if(c==='server_not_connected')throw new Error('"'+server+'" is not connected for you. '+(/^host:/.test(server)?'Local servers only work in the Claude desktop app.':'Connect it in Claude settings.'));
  if(c==='tool_error')throw new Error('"'+server+'" refused: '+(e.message||'tool error'));throw e})}
/* {{title}}, {{text}} and {{md}} fill in as JSON strings, so a value can never break out of the template. */
function fillArgs(tpl,vals){var s=String(tpl||'{}').replace(/"\{\{(\w+)\}\}"/g,function(m,k){return JSON.stringify(vals[k]==null?'':String(vals[k]))});
 var o;try{o=JSON.parse(s)}catch(e){throw new Error('The arguments are not valid JSON.')}if(!o||typeof o!=='object'||Array.isArray(o))throw new Error('The arguments must be a JSON object.');return o}
function sendTargets(){var t=userSet('sendTargets');return Array.isArray(t)?t:[]}
function sendTargetForm(t,done){t=t||{};var pre=h('select',{id:'s_pre','aria-label':'Preset'},SEND_PRESETS.map(function(p){return h('option',{value:p.id,text:p.name})}));
 var nm=h('input',{id:'s_name',value:t.name||''}),sv=h('input',{id:'s_server',value:t.server||''}),tl=h('input',{id:'s_tool',value:t.tool||''}),ar=h('textarea',{id:'s_args',rows:3}),hint=h('p',{class:'small mute'}),err=h('p',{class:'ferr',role:'alert'});ar.value=t.args||SEND_PRESETS[0].args;
 var usePre=function(){var p=SEND_PRESETS.find(function(x){return x.id===pre.value});if(!nm.value||!t.id)nm.value=p.id==='custom'?'':p.name;sv.value=p.server;tl.value=p.tool;ar.value=p.args;hint.textContent=p.hint};
 pre.onchange=usePre;if(!t.id)usePre();
 var f=h('form',null,h('label',null,'Start from',pre),hint,h('label',null,'Name',nm),h('label',null,'Connector (its name in Claude, or host:NAME for a local server)',sv),h('label',null,'Tool',tl),
  h('label',null,'Arguments (JSON; "{{title}}", "{{text}}" and "{{md}}" fill in)',ar),err,h('div',{class:'frow'},h('button',{class:'btn primary',type:'submit',text:'Save'})));
 f.onsubmit=function(e){e.preventDefault();err.textContent='';
  if(!nm.value.trim()||!sv.value.trim()||!tl.value.trim()){err.textContent='Name, connector and tool are all needed.';return}
  try{fillArgs(ar.value,{title:'t',text:'x',md:'x'})}catch(x){err.textContent=x.message;return}
  var rec={id:t.id||uid(),name:nm.value.trim(),server:sv.value.trim(),tool:tl.value.trim(),args:ar.value.trim()};
  var all=sendTargets().filter(function(x){return x.id!==rec.id}).concat([rec]);saveUser({sendTargets:all});dlg.close();if(done)done(rec)};
 modal(t.id?'Edit send target':'Add a send target',f)}
function xSend(scope,t){var B=xBlocks(scope);var args=fillArgs(t.args,{title:xName(scope),text:toText(B),md:toMd(B)});
 return connCall(t.server,t.tool,args).then(function(){toast('Sent to '+t.name+'.')})}
function sendRow(scope){var ts=sendTargets();
 var b=function(label,fn){return h('button',{class:'btn',type:'button',onclick:function(){Promise.resolve().then(fn).catch(handleErr)},text:label})};
 return h('div',null,h('h3',{text:'Send to an app'}),
  ts.length?h('ul',{class:'sendl'},ts.map(function(t){return h('li',null,b('Send to '+t.name,function(){return xSend(scope,t)}),' ',
   h('button',{class:'btn ghost small',type:'button','aria-label':'Remove '+t.name,text:'Remove',onclick:function(){saveUser({sendTargets:sendTargets().filter(function(x){return x.id!==t.id})});toastUndo('Removed '+t.name+'.',function(){saveUser({sendTargets:sendTargets().concat([t])});exportDialog(scope)});exportDialog(scope)}}))})):h('p',{class:'small mute',text:'Send straight to Apple Notes, Fastmail or another connector you have.'}),
  h('div',{class:'row'},b('Add a send target',function(){sendTargetForm(null,function(){exportDialog(scope)})})))}
