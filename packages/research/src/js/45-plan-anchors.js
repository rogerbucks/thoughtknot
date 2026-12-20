/* ---------- .Plan anchors (stream N) ----------
   A .Plan action can be attached to a place: the workspace, a page (optionally with its subpages),
   an element (item, note, group or container), a table or list row, a range of pages, or a saved
   page filter. The anchor is stored on the plan row as `at`; the old free-text `where` stays as a note.
     at: {k:'ws'} | {k:'page',id,sub} | {k:'el',id} | {k:'row',c,id} | {k:'range',from,to} | {k:'filter',q,name}
   Every place shows a badge with the open actions that cover it, and lets people add one from there.
   Other modules are not edited: the decorations wrap commentsUI, cmBadge, rowActs, pageTree,
   navResults and VIEWS.pages, which every module calls by name. */
var AK=[['','Not attached'],['ws','This workspace'],['page','A page or subpage'],['el','An element'],['row','A table or list row'],['range','A range of pages'],['filter','A saved page filter']];
function akName(k){var a=AK.filter(function(x){return x[0]===(k||'')})[0];return a?a[1]:'Not attached'}
function planOpen(r){return (r.stage||'')!=='Done'}
/* pages in tree order (depth first, by `at`), the order ranges use */
function pageOrder(){var out=[],seen={};(function walk(pid,d){if(d>12)return;kidsOf(pid).forEach(function(p){if(seen[p.id])return;seen[p.id]=1;out.push(p);walk(p.id,d+1)})})('',0);
 PG.forEach(function(p){if(!seen[p.id])out.push(p)});return out}
function pageById(id){return PG.find(function(p){return p.id===id})}
function under(p,anc){var n=0;while(p&&n<12){if(p.id===anc)return true;p=p.parent?pageById(p.parent):null;n++}return false}
function elLabel(id){var it=itemById(id);if(it)return nameCode(it);var e=EL.find(function(x){return x.id===id});if(e)return e.type==='group'?'Group "'+(e.label||'')+'"':'Note "'+trunc(e.text,40)+'"';var c=CN.find(function(x){return x.id===id});return c?'Container "'+c.name+'"':'(removed element)'}
function rangePages(a){var o=pageOrder(),i=o.findIndex(function(p){return p.id===a.from}),j=o.findIndex(function(p){return p.id===a.to});if(i<0||j<0)return [];if(i>j){var t=i;i=j;j=t}return o.slice(i,j+1)}
function filterPages(a){var q=String(a.q||'').trim().toLowerCase();return q?PG.filter(function(p){return navMatch(q,pageText(p))}):[]}
function atLabel(a){if(!a||!a.k)return '';
 if(a.k==='ws')return 'Workspace';
 if(a.k==='page'){var p=pageById(a.id);return (p&&p.parent?'Subpage ':'Page ')+(p?p.name:'(removed)')+(a.sub?' and its subpages':'')}
 if(a.k==='el')return elLabel(a.id);
 if(a.k==='row')return 'Row '+elLabel(a.id).replace(/^Note /,'note ')+' in '+cName(a.c);
 if(a.k==='range'){var f=pageById(a.from),t=pageById(a.to);return 'Pages '+(f?f.name:'?')+' to '+(t?t.name:'?')+' ('+rangePages(a).length+')'}
 if(a.k==='filter'){var n=filterPages(a).length;return 'Filter '+(a.name?'"'+a.name+'" ('+a.q+', ':'"'+a.q+'" (')+n+' page'+(n===1?'':'s')+')'}
 return ''}
function whereText(r){var l=atLabel(r.at);return l?(r.where?l+' \u00b7 '+r.where:l):(r.where||'')}
/* does this plan row's anchor cover the place? place: {k:'ws'} | {k:'page',id} | {k:'el',id} | {k:'row',c,id} */
function covers(a,pl){if(!a||!a.k)return false;
 if(pl.k==='ws')return a.k==='ws';
 if(pl.k==='page'){var p=pageById(pl.id);if(!p)return false;
  if(a.k==='page')return a.id===p.id||(a.sub&&under(p,a.id));
  if(a.k==='range')return rangePages(a).some(function(x){return x.id===p.id});
  if(a.k==='filter')return filterPages(a).some(function(x){return x.id===p.id});return false}
 if(pl.k==='el')return (a.k==='el'||a.k==='row')&&a.id===pl.id;
 if(pl.k==='row')return (a.k==='row'&&a.id===pl.id&&a.c===pl.c)||(a.k==='el'&&a.id===pl.id);
 return false}
function plansAt(pl,all){return P.filter(function(r){return (all||planOpen(r))&&covers(r.at,pl)})}
function plansAtTopic(tid){return S.plans.filter(function(r){return r.topic===tid&&planOpen(r)})}
function placeKey(a){return a?[a.k,a.c||'',a.id||'',a.from||'',a.to||'',a.q||''].join(':'):''}
function placeTitle(pl){return pl.k==='ws'?'Workspace '+(T?T.name:''):(pl.k==='page'?atLabel({k:'page',id:pl.id}):(pl.k==='row'?atLabel(pl):elLabel(pl.id)))}
/* the small count badge; click lists the actions here */
function planBadge(pl,opts){var n=plansAt(pl).length;if(!n&&!(opts&&opts.always))return null;
 return h('button',{type:'button',class:'pbd'+(n?'':' zero'),title:n+' open .Plan action'+(n===1?'':'s')+' here. Click to see or add.','aria-label':n+' open .Plan actions at '+placeTitle(pl),onclick:function(e){e.preventDefault();e.stopPropagation();placeDialog(pl)},text:'\u2610 '+n})}
function placeDialog(pl){var rows=plansAt(pl);
 modal('.Plan: '+placeTitle(pl),h('div',{class:'stack'},planHere(pl,rows),
  h('div',{class:'frow'},h('button',{class:'btn',type:'button',onclick:function(){S.planF={place:pl};dlg.close();go('plan')},text:'Open in .Plan'}),h('button',{class:'btn primary',type:'button',onclick:function(){planForm(null,anchorFor(pl))},text:'Add action here'}))))}
function anchorFor(pl){return pl.k==='ws'?{k:'ws'}:(pl.k==='page'?{k:'page',id:pl.id,sub:false}:(pl.k==='row'?{k:'row',c:pl.c,id:pl.id}:{k:'el',id:pl.id}))}
function planHere(pl,rows){rows=rows||plansAt(pl);
 return rows.length?h('ul',{class:'navl planhere'},rows.map(function(r){return h('li',null,h('span',{class:'pill '+priCls(r.pri),text:r.pri}),' ',h('b',{text:r.action}),h('div',{class:'small mute',text:[r.status||'Open',r.stage||'',r.owner?'owner '+r.owner:'',atLabel(r.at)].filter(Boolean).join(' \u00b7 ')}),
  h('div',{class:'acts'},btn('Edit',function(){planForm(r)}),btn('Done',guard(function(){return del('plans',r.id).then(function(){dlg.close()})}))))})):h('p',{class:'empty',text:'No open actions here yet.'})}
function priCls(p){return p==='High'?'bad':(p==='Medium'?'todo':'link')}
/* ---------- the anchor picker used by the action form ---------- */
function anchorPicker(a0){a0=a0||{};var box=h('div',{class:'fld apick'}),cur=Object.assign({},a0);
 var kind=h('select',{id:'f_atk','aria-label':'Attached to'},AK.map(function(k){return h('option',{value:k[0],text:k[1]})}));kind.value=cur.k||'';
 var more=h('div',{class:'stack'});
 var pageSel=function(id,val,label){var s0=h('select',{id:id,'aria-label':label},pageOrder().map(function(p){var d=0,x=p;while(x&&x.parent&&d<6){x=pageById(x.parent);d++}return h('option',{value:p.id,text:'\u00a0\u00a0'.repeat(d)+p.name})}));if(val)s0.value=val;return s0};
 var elOpts=function(){return I.map(function(i){return [i.id,nameCode(i)]}).concat(EL.filter(function(e){return e.type==='note'||e.type==='group'}).map(function(e){return [e.id,elLabel(e.id)+' in '+cName(e.container||'main')]})).concat(CN.map(function(c){return [c.id,'Container "'+c.name+'"']}))};
 var sel=function(id,opts,val,label){var s0=h('select',{id:id,'aria-label':label},opts.map(function(o){return h('option',{value:o[0],text:trunc(o[1],70)})}));if(val)s0.value=val;return s0};
 var lab=function(t,el){return h('div',{class:'fld'},h('label',{for:el.id,text:t}),el)};
 var draw=function(){var k=kind.value;more.replaceChildren();
  if(k==='page'){var ps=pageSel('f_atpage',cur.id,'Page'),sb=h('input',{id:'f_atsub',type:'checkbox'});sb.checked=!!cur.sub;if(!PG.length)more.append(h('p',{class:'small mute',text:'No pages yet.'}));else more.append(lab('Page',ps),h('label',{class:'chk',for:'f_atsub'},sb,'Include its subpages'))}
  else if(k==='el'){var eo=elOpts();more.append(eo.length?lab('Element',sel('f_atel',eo,cur.id,'Element')):h('p',{class:'small mute',text:'No elements yet.'}))}
  else if(k==='row'){var cs=CN.filter(function(c){return c.kind!=='board'});if(!cs.length){more.append(h('p',{class:'small mute',text:'No table or list containers yet.'}));return}
   var cSel=sel('f_atc',cs.map(function(c){return [c.id,c.name+' ('+(VIEWKINDS[c.kind]||c.kind)+')']}),cur.c,'Container'),rWrap=h('div');
   var rows=function(){var c=cById(cSel.value),E=c?elemsOf(c):{items:[],notes:[]},ro=E.items.map(function(i){return [i.id,nameCode(i)]}).concat(E.notes.map(function(n){return [n.id,'Note "'+trunc(n.text,40)+'"']}));rWrap.replaceChildren(ro.length?lab('Row',sel('f_atrow',ro,cur.id,'Row')):h('p',{class:'small mute',text:'That container has no rows.'}))};
   cSel.addEventListener('change',rows);more.append(lab('Container',cSel),rWrap);rows()}
  else if(k==='range'){if(PG.length<2){more.append(h('p',{class:'small mute',text:'A range needs two pages.'}));return}var o=pageOrder();more.append(lab('From page',pageSel('f_atfrom',cur.from||o[0].id,'From page')),lab('To page',pageSel('f_atto',cur.to||o[o.length-1].id,'To page')),h('p',{class:'small mute',text:'In page-tree order, both ends included. Pages added between them later are covered too.'}))}
  else if(k==='filter'){var q=h('input',{id:'f_atq',type:'text',value:cur.q||S.navq||''}),nm=h('input',{id:'f_atname',type:'text',value:cur.name||''});more.append(lab('Filter words',q),lab('Name for this filter (optional)',nm),h('p',{class:'small mute',text:'Covers every page whose name, containers or elements mention the words, now and later, like the Navigator filter.'}))}
 };
 kind.addEventListener('change',function(){cur={k:kind.value};draw()});draw();
 box.append(h('label',{for:'f_atk',text:'Attached to'}),kind,more,h('small',{text:'The place shows a badge with its open actions.'}));
 box.read=function(){var k=kind.value,v=function(id){var e=box.querySelector('#'+id);return e?(e.type==='checkbox'?e.checked:e.value.trim()):''};
  if(!k)return null;if(k==='ws')return {k:'ws'};
  if(k==='page'){if(!v('f_atpage'))throw new Error('Pick a page.');return {k:'page',id:v('f_atpage'),sub:!!v('f_atsub')}}
  if(k==='el'){if(!v('f_atel'))throw new Error('Pick an element.');return {k:'el',id:v('f_atel')}}
  if(k==='row'){if(!v('f_atrow'))throw new Error('Pick a row.');return {k:'row',c:v('f_atc'),id:v('f_atrow')}}
  if(k==='range'){if(!v('f_atfrom')||!v('f_atto'))throw new Error('Pick both ends of the range.');return {k:'range',from:v('f_atfrom'),to:v('f_atto')}}
  if(k==='filter'){if(!v('f_atq'))throw new Error('Type the filter words.');var o={k:'filter',q:v('f_atq')};if(v('f_atname'))o.name=v('f_atname');return o}
  return null};
 return box}
/* ---------- decorations on other modules' views ---------- */
(function(){
 var cmUI=commentsUI;commentsUI=function(target,label){var el=cmUI.apply(this,arguments);if(!T)return el;var pl={k:'el',id:target};
  return h('div',null,el,h('div',{class:'planat'},h('div',{class:'row'},h('b',{text:'.Plan here'}),h('span',{class:'sp'}),btn('Add action here',function(){planForm(null,{k:'el',id:target})})),planHere(pl)))};
 var cmB=cmBadge;cmBadge=function(id,w){var a=cmB(id,w),n=T?plansAt({k:'el',id:id}).length:0;if(!n)return a;
  var b=s('g',{class:'plb'},s('rect',{x:4,y:-9,width:30,height:18,rx:9}),s('text',{x:19,y:4,'text-anchor':'middle','font-size':11},'\u2610'+n),s('title',null,n+' open .Plan action'+(n===1?'':'s')+'. Open the box to see them.'));
  return a?s('g',null,a,b):b};
 var rA=rowActs;rowActs=function(c,vis,r,k){var a=rA(c,vis,r,k),pl={k:'row',c:c.id,id:r.id},bd=planBadge(pl);
  var add=btn('+ action',function(){planForm(null,{k:'row',c:c.id,id:r.id})});add.title='Add a .Plan action for this row';
  if(a){if(bd)a.prepend(bd);a.append(add);return a}return h('div',{class:'acts'},bd,add)};
 var pT=pageTree,deep=0;pageTree=function(pid,depth){deep++;var out;try{out=pT(pid,depth)}finally{deep--}
  if(deep||!T)return out;var flat=[];(function w(id,d){if(d>12)return;kidsOf(id).forEach(function(p){flat.push(p);w(p.id,d+1)})})(pid,0);
  if(flat.length===out.length)out.forEach(function(li,i){var b=planBadge({k:'page',id:flat[i].id});if(b)li.append(' ',b)});return out};
 var nR=navResults;navResults=function(q){var out=nR(q);if(!T)return out;q=(q||'').trim().toLowerCase();
  var lis=function(prefix){var sc=[].find.call(out.querySelectorAll('section'),function(x){var t=x.querySelector('h2');return t&&t.textContent.indexOf(prefix)===0});return sc?[].slice.call(sc.querySelectorAll('ul.navl > li')):[]};
  var ws=S.topics.filter(function(t){return navMatch(q,t.name)||!q||t.id===S.topicId}),wl=lis('Workspaces (');
  if(ws.length===wl.length)wl.forEach(function(li,i){var cur=ws[i].id===S.topicId,all=plansAtTopic(ws[i].id).length;var wb=cur?planBadge({k:'ws'}):null;if(wb)li.append(' ',wb);if(!cur&&all)li.append(' ',h('span',{class:'small mute',title:'Open .Plan actions in that workspace',text:'\u2610 '+all}))});
  var pg=PG.filter(function(p){return navMatch(q,pageText(p))}),pl=lis('Pages (');
  if(pg.length===pl.length)pl.forEach(function(li,i){var b=planBadge({k:'page',id:pg[i].id});if(b)li.append(' ',b)});
  var els=I.filter(function(i){return navMatch(q,i.name+' '+(i.code||'')+' '+(i.note||''))}).map(function(i){return i.id}).concat(EL.filter(function(e){return e.type==='note'&&navMatch(q,e.text)}).map(function(n){return n.id})).slice(0,200),el=lis('Elements (');
  if(els.length===el.length)el.forEach(function(li,i){var b=planBadge({k:'el',id:els[i]});if(b)li.append(' ',b)});
  if(q&&pg.length){var hd=[].find.call(out.querySelectorAll('section'),function(x){var t=x.querySelector('h2');return t&&t.textContent.indexOf('Pages (')===0});
   if(hd)hd.append(h('div',{class:'row',style:'margin-top:6px'},btn('Add action for these '+pg.length+' pages',function(){planForm(null,{k:'filter',q:q})}),h('span',{class:'small mute',text:'Saves this filter on the action, so pages that match later are covered too.'})))}
  return out};
 var vP=VIEWS.pages;VIEWS.pages=function(){var root=vP();if(!T||!S.page)return root;var pg=pageById(S.page);if(!pg)return root;
  var row=[].find.call(root.children,function(x){return x.classList&&x.classList.contains('row')&&x.querySelector('h2')});
  if(row){var t=row.querySelector('h2'),n=plansAt({k:'page',id:pg.id}).length;t.after(h('button',{type:'button',class:'btn small',title:'Open .Plan actions on this page. Click to see or add.',onclick:function(){placeDialog({k:'page',id:pg.id})},text:'\u2610 .Plan '+n}))}
  return root};
})();
/* Claude's add_plan tool can attach the action to the workspace, a page (by name) or an element (item name or code). */
(function(){var cT=chatTools;chatTools=function(){return cT().map(function(t){if(t.name!=='add_plan')return t;
 return {name:'add_plan',description:'Add a follow-up to the .Plan. Optionally attach it to a place: the workspace, a page (by name, with or without its subpages) or an item (by name or code); that place then shows a badge.',
  inputSchema:{type:'object',properties:{priority:{type:'string'},action:{type:'string'},why:{type:'string'},owner:{type:'string'},workspace:{type:'boolean',description:'Attach to the whole workspace'},page:{type:'string',description:'Page name'},subpages:{type:'boolean'},item:{type:'string',description:'Item name or code'}},required:['action']},
  execute:function(a){var at=null;
   if(a.page){var pn=str(a.page).trim().toLowerCase(),pg=PG.find(function(p){return p.name.toLowerCase()===pn});if(!pg)throw new Error('No page named '+a.page+'.');at={k:'page',id:pg.id,sub:!!a.subpages}}
   else if(a.item){var it=findItem(str(a.item));if(!it)throw new Error('No item '+a.item+'.');at={k:'el',id:it.id}}
   else if(a.workspace)at={k:'ws'};
   var o={topic:T.id,pri:['High','Medium','Low'].indexOf(a.priority)>=0?a.priority:'Medium',action:str(a.action),why:str(a.why),where:'',owner:str(a.owner),when:'',status:'Open',note:'',createdAt:now()};if(at)o.at=at;
   return put('plans',uid(),o).then(function(){return 'added'+(at?' at '+atLabel(at):'')})}}})}})();
