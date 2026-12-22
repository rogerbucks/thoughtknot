/* ---------- Obsidian sync in place: the vault folder on disk. Spec: 19. ---------- */
/* In the installed desktop app, with full access, a workspace syncs with a vault folder directly, with no zip. Sync now
 reads the vault's changes first, through the same field-by-field merge as a folder read (81). Then it writes each
 note back. It writes over a note only when the app already holds everything in it. A note with a clash, a note that
 changed during the sync, or a note that is not ThoughtKnot's stays as it is. It never deletes a file. */
function vfKey(){return 'rb.vaultPath.'+(T?T.id:'')}
function vfPath(){try{return localStorage.getItem(vfKey())||''}catch(e){return ''}}
/* the vault: an absolute path or one in the home folder, with no part that climbs out */
function vfCheck(p){p=String(p||'').trim().replace(/\/+$/,'');
 if(!/^(~\/|\/)/.test(p)||p.split('/').some(function(x){return x==='..'||x==='.'}))return '';return p}
function vfSay(t){S.vfLast=t;render()}
function vfDesk(){var C=window.claude;return C&&C.use?Promise.resolve(C.use('desktop')).catch(function(){return null}):Promise.resolve(null)}
/* what this window can do: 'web' (no file access here), 'blocked' (full access not allowed) or 'ok' */
function vfState(){return vfDesk().then(function(D){if(!D||!D.fs)return {k:'web'};
 var P=D.permissions;return (P&&P.state?Promise.resolve(P.state('full-access')):Promise.resolve('prompt')).then(function(st){
  return {k:st==='denied'||st==='unavailable'?'blocked':'ok',D:D}},function(){return {k:'blocked'}})})}
var VF_WEB='Sync in place works in the ThoughtKnot desktop app, which can read and write your vault folder. Here, use Write to Obsidian (.zip).',
 VF_BLOCKED='The desktop app needs full access to your files to sync in place. Allow it in the app\'s Permissions, or use the zip.';
/* every Markdown note under a folder, as {rel, text}; a missing folder is empty */
function vfWalk(fs,base,rel){return fs.readdir(base+'/'+rel).then(function(es){
 return Promise.all(es.map(function(e){var r=rel+'/'+e.name;if(e.isSymbolicLink)return [];
  if(e.isDirectory)return vfWalk(fs,base,r);
  return e.isFile&&/\.md$/i.test(e.name)?fs.readFile(base+'/'+r,'utf8').then(function(t){return [{rel:r,text:t}]}):[]}))
  .then(function(ls){return [].concat.apply([],ls)})},function(e){if(/^ENOENT/.test(String(e&&e.message)))return [];throw e})}
/* one note, written beside its place and then moved over it, so a half-written note never stands in the vault */
function vfPut(fs,base,rel,text){var full=base+'/'+rel,dir=full.slice(0,full.lastIndexOf('/'));
 return fs.mkdir(dir,{recursive:true}).then(function(){return fs.writeFile(full+'.tk-tmp',text,'utf8')}).then(function(){return fs.rename(full+'.tk-tmp',full)})}
/* is every folder between the vault and this note a real folder? A linked folder could lead outside the vault. */
function vfNoLink(fs,base,rel){var parts=rel.split('/').slice(0,-1);
 return parts.reduce(function(p,name,i){return p.then(function(ok){if(!ok)return false;var dir=[base].concat(parts.slice(0,i)).join('/');
  return fs.readdir(dir).then(function(es){return !es.some(function(e){return e.name===name&&e.isSymbolicLink})},
   function(e){if(/^ENOENT/.test(String(e&&e.message)))return true;throw e})})},Promise.resolve(true))}
/* may the app's note replace what is at this place? */
function vfMay(it,had){if(had==null)return 'new';var n=vtRead(had);
 if(!n){var F=vtFront(had);return F&&String(F.fm['tk-workspace'])===String(T.name||'')&&!F.fm['tk-id']&&!it?'replace':'foreign'}
 if(!it||n.id!==it.id)return 'foreign';
 var v=it.vault||{};if(v.clash&&Object.keys(v.clash).length)return 'clash';
 /* unedited since the app wrote it, or everything in it already read into the app */
 if(vtHash(n.fields)===n.sync||(v.base&&vtJson(v.base)===vtJson(n.fields)))return 'replace';
 return 'unread'}
function vfSync(){if(!T)return Promise.reject(new Error('Open a workspace first.'));
 var inp=document.getElementById('vfPath'),base=vfCheck(inp?inp.value:vfPath());
 if(!base){vfSay('Choose your vault folder: a path that starts with ~/ or /, with no .. in it. Nothing was written.');return Promise.resolve()}
 try{localStorage.setItem(vfKey(),base)}catch(e){}
 return vfState().then(function(st){if(st.k!=='ok'){vfSay(st.k==='web'?VF_WEB:VF_BLOCKED);return}
  var fs=st.D.fs,root='ThoughtKnot/'+vtFile(T.name);
  return vfWalk(fs,base,root).then(function(seen){
   /* read first: the vault's changes come into the app, and clashes wait for a person */
   var files=seen.map(function(f){return {name:f.rel,text:function(){return Promise.resolve(f.text)}}});
   return (files.length?vsRead(files):Promise.resolve()).then(function(){return vfFresh(seen)}).then(function(){return vfWrite(fs,base,seen)})})
 }).catch(function(e){vfSay('The sync stopped: '+(e&&e.message||e)+'. Notes written before it stay; nothing was deleted.')})}
/* the read's changes reach this page's copy of the items a moment after they are saved: wait for them, at most 3 s */
function vfFresh(seen){var want=seen.map(function(f){return vtRead(f.text)}).filter(function(n){return n&&n.ws===T.id&&vtHash(n.fields)!==n.sync});
 function ok(){return want.every(function(n){var it=recNow('items',n.id);return !it||(it.vault&&vtJson(it.vault.base)===vtJson(n.fields))})}
 return new Promise(function(done){var t=0;(function tick(){if(ok()||t++>=60)return done();setTimeout(tick,50)})()})}
function vfWrite(fs,base,seen){var had={},at={};seen.forEach(function(f){had[f.rel]=f.text;var n=vtRead(f.text);if(n&&n.ws===T.id&&!at[n.id])at[n.id]=f.rel});
 var N=vsNotes().map(function(n){return {it:n.it,path:at[n.it.id]||n.path,text:n.text}}),B=vsBoard();if(B)N.push({it:null,path:B.path,text:B.text});
 var cnt={wrote:0,same:0,clash:0,foreign:0,unread:0,link:0},done=[];
 return N.reduce(function(p,n){return p.then(function(){
  if(!vtSafePath(n.path))return;var old=had[n.path];
  if(old===n.text){cnt.same++;return}
  return vfNoLink(fs,base,n.path).then(function(ok){if(!ok){cnt.link++;return}
  return fs.exists(base+'/'+n.path).then(function(there){
   if(there&&old==null){cnt.foreign++;return}
   /* the note on disk now must be the one this sync read */
   return (there?fs.readFile(base+'/'+n.path,'utf8'):Promise.resolve(null)).then(function(now){
    if(now!==(old==null?null:old)){cnt.unread++;return}
    var may=vfMay(n.it&&recNow('items',n.it.id)||n.it,old==null?null:old);
    if(may==='new'||may==='replace')return vfPut(fs,base,n.path,n.text).then(function(){cnt.wrote++;if(n.it)done.push(n)});
    cnt[may]++})})})})},Promise.resolve()).then(function(){
  var ops=done.map(function(n){var it=recNow('items',n.it.id)||n.it,f=vtFields(it),v=it.vault||{};
   return opUpd('items',it,{vault:{path:n.path,hash:vtHash(f),base:f,at:now(),readAt:v.readAt||0,clash:null}})});
  var bits=[];if(cnt.clash)bits.push(vsN(cnt.clash,'note')+' with a clash to choose');if(cnt.unread)bits.push(vsN(cnt.unread,'note')+' with edits not taken in yet');
  if(cnt.foreign)bits.push(vsN(cnt.foreign,'note')+' not ThoughtKnot\'s');if(cnt.link)bits.push(vsN(cnt.link,'note')+' in a linked folder');
  var msg=(S.vsLast?S.vsLast+' ':'')+'Wrote '+vsN(cnt.wrote,'note')+', '+cnt.same+' already the same'+(bits.length?'. Left as they are: '+bits.join(', '):'')+'.';
  S.vsLast='';
  if(!ops.length){vfSay(msg);return}
  return asSrc('sync',function(){return opsRun(ops,'Synced with the vault folder')}).then(function(){vfSay(msg)})})}
function vfSection(){
 if(S.vfMode===undefined){S.vfMode='';vfState().then(function(st){S.vfMode=st.k;render()})}
 var hint=S.vfLast||(S.vfMode==='web'?VF_WEB:S.vfMode==='blocked'?VF_BLOCKED:S.vfMode==='ok'?'Reads the vault\'s changes, then writes each note in its ThoughtKnot folder. Notes with edits the app has not taken in stay as they are.':'');
 return sec('Sync with your vault folder',h('p',{class:'sowhat',text:'In the desktop app, sync this workspace with your Obsidian vault in place: no zip to unpack.'}),
  h('div',{class:'row'},h('label',{for:'vfPath',text:'Vault folder'}),h('input',{id:'vfPath',type:'text',placeholder:'~/Documents/My vault',value:vfPath(),spellcheck:'false'}),
   btn('Sync now',guard(vfSync),'primary')),
  h('p',{class:'small mute',text:hint}))}
var vfFeeds=VIEWS.feeds;
VIEWS.feeds=function(){var root=vfFeeds.apply(this,arguments);if(T&&root&&root.append)root.append(vfSection());return root};
