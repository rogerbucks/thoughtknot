/* ---------- research tools, release 3: reference manager link (spec/26). ---------- */
/* Zotero (or another reference manager) is reached only through the person's own connector, so
 the shared connector layer asks first and uses their sign-in. Import searches their library and
 keeps picked results as sources. Send adds a source to their library. CSL-JSON downloads all
 sources for any reference manager, and sends nothing anywhere. */
var ZT={rows:[],q:''};
var ZT_DEF={server:'Zotero',search:'search_items',add:'add_item',args:'{"doi":"{{doi}}","url":"{{url}}","title":"{{title}}"}'};
function ztCfg(){var c=userSet('zotero');return Object.assign({},ZT_DEF,c&&typeof c==='object'?c:{})}
function ztForm(){var c=ztCfg();openForm('Reference manager',[
  {id:'server',label:'Connector name',value:c.server,hint:'Your reference manager\'s connector in Claude, such as Zotero.'},
  {id:'search',label:'Search tool',value:c.search},{id:'add',label:'Add tool',value:c.add},
  {id:'args',label:'Add tool input (JSON; "{{doi}}", "{{url}}" and "{{title}}" fill in)',type:'textarea',value:c.args}],'Save',function(v){
  if(!v.server||!v.search||!v.add)throw new Error('Name the connector and both tools.');fillArgs(v.args,{doi:'x',url:'x',title:'x'});saveUser({zotero:v});render()})}
/* a library entry in any of the usual shapes: Zotero's own, CSL-JSON, or plain */
function ztItem(x){x=(x&&x.data)||x||{};var u=str(x.url||x.URL),doi=normDoi(x.DOI||x.doi),au=arr(x.creators||x.author||x.authors).map(function(a){return typeof a==='string'?a:[a.lastName||a.family,a.firstName||a.given].filter(Boolean).join(', ')}).filter(Boolean);
 if(!u&&doi)u='https://doi.org/'+doi;
 return {key:str(x.key||x.id),title:trunc(str(x.title),300),url:/^https:\/\//.test(u)?u:'',doi:doi,date:trunc(str(x.date||(x.issued&&x.issued['date-parts']&&x.issued['date-parts'][0].join('-'))),20),owner:trunc(str(x.publicationTitle||x['container-title']||x.publisher),200),authors:au.slice(0,30)}}
function ztRows(res){var d=res;if(typeof d==='string')d=parseJson(d)||[];var list=Array.isArray(d)?d:arr(d.items||d.results||d.data);
 var seen={};return list.map(ztItem).filter(function(r){var k=srcKey(r);if(!r.url||!k||seen[k])return false;seen[k]=1;return true}).slice(0,50).map(function(r){r.have=!!srcByKey(srcKey(r));r.pick=!r.have;return r})}
function ztSearch(q){var c=ztCfg();ZT.q=q;return connCall(c.server,c.search,{query:q}).then(function(res){ZT.rows=ztRows(res);if(!ZT.rows.length)toast('Nothing with a web address came back for "'+q+'".');render()})}
function ztImport(){var pick=ZT.rows.filter(function(r){return r.pick&&!r.have});if(!pick.length)return Promise.resolve();
 var ops=pick.map(function(r){return opNew('sources',T.id,uid(),{topic:T.id,url:r.url,title:r.title||r.url,owner:r.owner,how:'linked',by:'zotero',zkey:r.key,doi:r.doi,date:r.date,authors:r.authors,createdAt:now()})});
 return opsRun(ops,pick.length+' sources from your library').then(function(){ZT.rows=[];render()})}
function ztSend(s){var c=ztCfg();return connCall(c.server,c.add,fillArgs(c.args,{doi:s.doi||'',url:s.url,title:s.title||s.url})).then(function(){return opsRun([opUpd('sources',s,{zSent:now()})],'Sent to '+c.server)}).then(function(){toast('Added to '+c.server+'.')})}
/* CSL-JSON, the format reference managers import */
function cslOf(s){var o={id:s.id,type:s.doi?'article-journal':'webpage',title:s.title||s.url,URL:s.url};if(s.doi)o.DOI=s.doi;if(s.owner)o['container-title']=s.owner;
 if((s.authors||[]).length)o.author=s.authors.map(function(a){var p=String(a).split(',');return p.length>1?{family:p[0].trim(),given:p.slice(1).join(',').trim()}:{literal:a}});
 var dt=str(s.published||s.date).split('-').map(function(x){return parseInt(x,10)}).filter(function(x){return x>0});if(dt.length)o.issued={'date-parts':[dt]};
 if(s.seenAt)o.accessed={'date-parts':[s.seenAt.split('-').map(function(x){return parseInt(x,10)})]};return o}
function cslDownload(){var data=JSON.stringify(SR.map(cslOf),null,1),name=String(T.name||'sources').replace(/[^\w .-]+/g,' ').trim().slice(0,60)||'sources';
 var C=window.claude;return (C&&C.use?C.use('downloads'):Promise.resolve(null)).then(function(D){if(!D||!D.save){xCopyBox(data,'Saving files is not available here. Copy this instead.');return}
  return D.save({filename:name+'.csl.json',data:data}).then(function(){toast('Saved '+name+'.csl.json.')},function(e){if(e&&e.code==='declined')return;xCopyBox(data,'Copy this instead.')})})}
function ztSec(){var c=ztCfg();
 return sec('Reference manager',h('p',{class:'sowhat',text:'Search your '+c.server+' library through your own connector, or download every source as CSL-JSON.'}),
  h('div',{class:'row'},btn('Search my library',function(){openForm('Search '+c.server,[{id:'q',label:'Search for',value:ZT.q||(T&&T.name)||'',hint:'These words go to your '+c.server+' connector.'}],'Search',function(v){if(!v.q)throw new Error('Say what to search for.');dlg.close();guard(function(){return ztSearch(v.q)})();return false})}),
   btn('Download CSL-JSON',guard(cslDownload)),btn('Set up',ztForm)),
  ZT.rows.length?h('div',null,h('ul',{class:'zt'},ZT.rows.map(function(r){var cb=h('input',{type:'checkbox','aria-label':'Keep '+r.title});cb.checked=r.pick;cb.disabled=r.have;cb.onchange=function(){r.pick=cb.checked};
   return h('li',null,h('label',{class:'chk'},cb,h('b',{text:r.title||r.url})),h('span',{class:'small mute',text:' '+[r.owner,r.date,r.have?'already here':''].filter(Boolean).join(' \u00b7 ')}))})),
   h('div',{class:'row'},talkActs([{label:'Keep ticked',run:guard(ztImport),cls:'primary'},{label:'Discard',run:function(){ZT.rows=[];render()}}],function(){return {key:'zt'+ZT.q,title:'Which of these sources to keep?',about:'Found in your reference manager for '+ZT.q,
    details:ZT.rows.map(function(r){return (r.pick?'Ticked: ':'Not ticked: ')+[r.title||r.url,r.owner,r.date,r.have?'already here':''].filter(Boolean).join(' \u00b7 ')})}}))):null)}
var ztRowW=evRow;
evRow=function(s){var tr=ztRowW.apply(this,arguments),acts=tr.querySelector('.acts');if(acts&&!s.zSent&&s.by!=='zotero')acts.append(btn('Send to '+ztCfg().server,guard(function(){return ztSend(s)})));return tr};
var ztView=VIEWS.evidence;
VIEWS.evidence=function(){var root=ztView.apply(this,arguments);if(!T)return root;root.append(ztSec());return root};
if(window.__ev)Object.assign(window.__ev,{cslOf:cslOf,ztRows:ztRows});
