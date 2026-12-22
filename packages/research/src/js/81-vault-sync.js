/* ---------- two-way sync with an Obsidian vault (spec/19) ----------
 Write: every item of the workspace becomes one note in a zip, to unpack into the vault. Each item keeps what it was
 when written (item.vault), so a later read knows which side changed what. Read: notes that carry a ThoughtKnot id are
 merged field by field (80-vault-core). A field only the vault changed comes in; a field both changed differently is
 a clash that keeps the app's value until a person picks. Notes never make anything official, and never delete. */
function vsItems(){return I.filter(function(i){return i.topic===T.id})}
function vsLinks(it){return R.filter(function(r){return r.from===it.id}).map(function(r){var to=I.find(function(x){return x.id===r.to});return to?{label:r.label,name:to.name}:null}).filter(Boolean)}
function vsKindDir(k){return vtFile((KINDS.find(function(x){return x[0]===k})||[k,k])[1])}
function vsNotes(){var used={},root='ThoughtKnot/'+vtFile(T.name)+'/';
 return vsItems().map(function(it){var p=root+vsKindDir(it.kind)+'/'+vtFile(it.name),q=p,n=2;while(used[q.toLowerCase()])q=p+' '+(n++);used[q.toLowerCase()]=1;
  return {it:it,path:q+'.md',text:vtNote(it,{id:it.id,ws:T.id,status:it.status,links:vsLinks(it)})}})}
function vsSave(name,data){var C=window.claude;
 return (C&&C.use?C.use('downloads'):Promise.resolve(null)).then(function(D){if(!D||!D.save)throw new Error('Saving files is not available here, so the vault zip cannot be written.');
  return D.save({filename:name,data:data}).then(function(){return true},function(e){if(e&&e.code==='declined')return false;throw new Error('The zip could not be saved ('+((e&&e.code)||'error')+').')})})}
/* writing the zip; each item then remembers what the vault holds */
/* the workspace's boards as one note with their layout, for Claude chat. The vault is the owner's own: nothing is held. */
function vsBoard(){if(typeof bnText!=='function'||typeof bnBoards!=='function')return null;var got=bnBoards({kind:'workspace'},{keepHeld:true});
 return got&&got.boards&&got.boards.length?{path:'ThoughtKnot/'+vtFile(T.name)+'/'+vtFile(T.name)+' board.md',text:bnText(got,{classification:'Confidential'})}:null}
function vsWrite(){var N=vsNotes();if(!N.length)throw new Error('This workspace has no items to write yet.');var B=vsBoard();
 return vsSave(vtFile(T.name)+' - Obsidian.zip',vtZip(B?N.concat([B]):N)).then(function(ok){if(!ok)return;
  var ops=N.map(function(n){var f=vtFields(n.it);return opUpd('items',n.it,{vault:{path:n.path,hash:vtHash(f),base:f,at:now()}})});
  return asSrc('sync',function(){return opsRun(ops,'Wrote '+N.length+' notes for Obsidian')}).then(function(){vsNote('Wrote '+N.length+' notes. Unpack the zip into your vault; the ThoughtKnot folder is replaced note by note.',true)})})}
/* the outcome stays under the buttons; a toast only when there is no Undo toast to keep */
function vsN(n,w){return n+' '+w+(n===1?'':'s')}
function vsNote(t,quiet){S.vsLast=t;if(!quiet)toast(t);render()}
/* the vault's copy of an item, merged into the app's */
function vsPlan(it,n){var app=vtFields(it),v=it.vault||{},base=v.hash&&v.hash===n.sync?v.base:null;
 if(vtHash(n.fields)===n.sync)return null;
 var m=vtMerge(base,app,n.fields);
 if(m.take.kind!==undefined&&kindIds().indexOf(m.take.kind)<0){m.clash.kind=m.take.kind;delete m.take.kind}
 if(m.take.name!==undefined&&!String(m.take.name).trim()){delete m.take.name}
 return m}
function vsRead(files){if(!T)return Promise.reject(new Error('Open a workspace first.'));
 var md=files.filter(function(f){return /\.md$/i.test(f.name)});
 return Promise.all(md.map(function(f){return f.text().then(function(t){return vtRead(t)})})).then(function(notes){
  var ops=[],cnt={changed:0,clash:0,other:0,gone:0,same:0,links:0,unofficial:0},seen={};
  notes.forEach(function(n){if(!n)return;if(n.ws!==T.id){cnt.other++;return}var it=I.find(function(x){return x.id===n.id});if(!it){cnt.gone++;return}if(seen[it.id])return;seen[it.id]=1;
   var m=vsPlan(it,n);if(!m||(!Object.keys(m.take).length&&!Object.keys(m.clash).length)){cnt.same++;return}
   var f=vtApply(it,m.take),v=it.vault||{},up={};
   ['name','kind','code','owner','version','definition','aka','url','note','props','tags'].forEach(function(k){if(vtJson(f[k])!==vtJson(vtFields(it)[k]))up[k]=k==='tags'&&!f[k]?[]:f[k]});
   /* tags only find things, so a change to tags alone leaves a checked item checked (spec/32) */
   if(Object.keys(m.take).length){cnt.changed++;if(it.status==='official'&&Object.keys(m.take).some(function(k){return k!=='tags'})){up.status='not checked';cnt.unofficial++}up.obsidian=vsMark(it,Object.keys(m.take))}
   if(Object.keys(m.clash).length)cnt.clash++;
   /* the base is now the note as read: the next read of the same note brings nothing new, and a clash waits for a person */
   var cl=Object.assign({},v.clash||{},m.clash);
   up.vault={path:v.path||'',hash:n.sync,base:n.fields,at:v.at||0,clash:Object.keys(cl).length?cl:null,readAt:now()};
   ops.push(opUpd('items',it,up));
   n.links.forEach(function(l){var to=findItem(l.name);if(!to||to.id===it.id||to.topic!==T.id)return;if(R.some(function(r){return r.from===it.id&&r.to===to.id}))return;cnt.links++;
    ops.push(opNew('relations',T.id,uid(),{topic:T.id,from:it.id,to:to.id,label:VERBS.indexOf(l.label)>=0?l.label:'references',status:'my link',note:'linked in Obsidian',why:'The vault note links to it.',by:'vault',createdAt:now()}))})});
  var msg=cnt.changed+' changed from the vault, '+cnt.clash+' with clashes to choose, '+cnt.same+' unchanged, '+vsN(cnt.links,'new link')+(cnt.unofficial?'. '+vsN(cnt.unofficial,'official item')+' changed, so '+(cnt.unofficial===1?'it needs':'they need')+' your Confirm again':'')+(cnt.gone?'. '+vsN(cnt.gone,'note')+' name items no longer here':'')+(cnt.other?'. '+vsN(cnt.other,'note')+' belong to another workspace':'');
  if(!ops.length){vsNote('Nothing to bring in: '+msg+'.');return}
  return asSrc('sync',function(){return opsRun(ops,'Read from Obsidian')}).then(function(){vsNote(msg+'.',true)})})}
/* a person settles a clash: the vault's value, or the app's (sent to the vault at the next write) */
function vsSettle(it,k,useVault){var v=Object.assign({},it.vault),cl=Object.assign({},v.clash||{}),flat={};flat[k]=cl[k];delete cl[k];
 v.clash=Object.keys(cl).length?cl:null;var up={vault:v};
 if(useVault){var f=vtApply(it,flat),root=k.split('.')[0];up[root]=f[root];if(it.status==='official')up.status='not checked';up.obsidian=vsMark(it,[k])}
 return opsRun([opUpd('items',it,up)],useVault?'Took the vault\'s '+k:'Kept the app\'s '+k)}
/* provenance: which fields came from the vault, and when; new vault content is not cleared for sharing (82) */
function vsMark(it,keys){var o=it.obsidian||{},f=(o.fields||[]).slice();keys.forEach(function(k){if(f.indexOf(k)<0)f.push(k)});return {at:now(),fields:f,shareOk:null}}
function vsShow(v){return v===undefined||v===null||v===''?'(empty)':typeof v==='string'?v:JSON.stringify(v)}
/* the vault's words never go to Claude, so a clash that is talked over sends no values (spec/42) */
function vsClashes(){var rows=[];vsItems().forEach(function(it){var cl=(it.vault||{}).clash||{};Object.keys(cl).forEach(function(k){var app=vtFlat(vtFields(it))[k];
 rows.push(h('tr',{'data-id':it.id},td(ctxItem(it)),td(k),td(trunc(vsShow(app),200)),td(trunc(vsShow(cl[k]),200)),
  td(h('div',{class:'acts'},talkActs([{label:'Keep the app\'s',run:guard(function(){return vsSettle(it,k,false)})},{label:'Use Obsidian\'s',cls:'primary',run:guard(function(){return vsSettle(it,k,true)})}],function(){return {key:'clash'+it.id+k,title:'Which '+k+' to keep for '+it.name+'?',about:'The app and the vault differ',items:[it],held:true}})))))})});return rows}
function vsPick(){var inp=h('input',{type:'file',multiple:true,webkitdirectory:true,style:'display:none'});document.body.append(inp);
 return new Promise(function(ok,no){inp.onchange=function(){var fs=[].slice.call(inp.files||[]);inp.remove();if(!fs.length)return ok();vsRead(fs).then(ok,no)};inp.click()})}
function vsSection(){var cl=vsClashes(),w=vsItems().filter(function(i){return i.vault&&i.vault.at}).length;
 return sec('Two-way sync with Obsidian',h('p',{class:'sowhat',text:'Write this workspace to your vault as one note per item, edit the notes in Obsidian, then read the vault back. Only what changed comes in, field by field. Where both sides changed the same field, you choose. Notes never make anything official.'}),
  h('div',{class:'row'},btn('Write to Obsidian (.zip)',guard(vsWrite),'primary'),btn('Read changes from the vault',guard(vsPick))),
  h('p',{class:'small mute',text:(w?w+' items written to the vault so far. ':'Nothing written to the vault yet. ')+(S.vsLast||'')}),
  cl.length?h('div',null,h('h3',{text:'Clashes to choose ('+cl.length+')'}),tbl(['Item','Field','In the app','In Obsidian',''],cl)):null)}
var vsFeeds=VIEWS.feeds;
VIEWS.feeds=function(){var root=vsFeeds.apply(this,arguments);if(T&&root&&root.append)root.append(vsSection());return root};
/* a data source run over the vault merges ThoughtKnot's own notes, so they never come back as new items; the board note is skipped */
var vsImport=importNotes;
importNotes=function(fd,files){var self=this,args=arguments;
 return Promise.all(files.map(function(f){return /\.md$/i.test(f.name)?f.text().then(function(t){var F=vtFront(t);return !!(F&&F.fm['tk-workspace'])}):false})).then(function(own){
  var mine=files.filter(function(f,i){return own[i]}),rest=files.filter(function(f,i){return !own[i]});
  return (mine.length?vsRead(mine):Promise.resolve()).then(function(){return rest.length||!mine.length?vsImport.apply(self,[fd,rest].concat([].slice.call(args,2))):null})})};
/* an edit form saves the whole item; it keeps what the vault holds, and where the item came from */
var vsPut=put;
put=function(c,id,o){if(c==='items'&&o&&typeof o==='object'){var ex=recNow('items',id);
 if(ex)['vault','ext','fromFeed','obsidian'].forEach(function(k){if(!(k in o)&&ex[k]!==undefined)o[k]=ex[k]})}return vsPut.apply(this,arguments)};
