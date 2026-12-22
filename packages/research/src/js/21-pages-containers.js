/* ---------- pages, containers and elements (standard section 19) ---------- */
var CKINDS=[['board','Canvas (owns its notes)'],['table','Table (view)'],['list','List (view)'],['kanban','Kanban of .Plan (view)'],['spatial','Spatial: placed by rules (view)']];
var STAGES=['Backlog','Next','Doing','Blocked','Done'];
function allCs(){return [{id:'main',name:'Main canvas',kind:'board',filter:{},builtin:true}].concat(CN)}
function cById(id){return allCs().find(function(c){return c.id===id})}
function cName(id){var c=cById(id);return c?c.name:'board'}
function pagesShowing(cid){return PG.filter(function(p){return (p.containers||[]).indexOf(cid)>=0})}
function cPublic(cid){return pagesShowing(cid).some(function(p){return !/^\./.test(p.name)})}
function cInternal(cid){return pagesShowing(cid).some(function(p){return /^\./.test(p.name)})}
function kidsOf(pid){return PG.filter(function(p){return (p.parent||'')===(pid||'')}).sort(function(a,b){return (a.at||0)-(b.at||0)})}
function pageTree(pid,depth){var out=[];kidsOf(pid).forEach(function(p){var cur=S.page===p.id;
 out.push(h('li',{style:'padding-left:'+(depth*14)+'px'},cur?h('b',{text:'\u25cf '+p.name}):h('a',{href:'#pages',onclick:function(e){e.preventDefault();S.page=p.id;render()},text:p.name})));out=out.concat(pageTree(p.id,depth+1))});return out}
function pageForm(p){
 var opts=[['','(top level)']].concat(PG.filter(function(x){return !p||x.id!==p.id}).map(function(x){return [x.id,x.name]}));
 openForm(p?'Edit page':'New page',[{id:'name',label:'Page name',value:p?p.name:'',hint:'A step in your thinking. Start the name with a dot (.Working) to keep it internal.'},{id:'parent',label:'Sits under',type:'select',options:opts,value:p?p.parent||'':(S.page||'')}],'Save',function(v){
  if(!v.name)throw new Error('Name the page.');
  if(p)return patch('pages',p.id,{name:v.name,parent:v.parent||''});
  var id=uid(),cid=uid();
  return put('containers',cid,{topic:T.id,name:v.name+' canvas',kind:'board',filter:{},createdAt:now()}).then(function(){
   return put('pages',id,{topic:T.id,name:v.name,parent:v.parent||'',at:now(),containers:[cid],createdAt:now()})}).then(function(){S.page=id});
 });
}
function cForm(c,addTo){
 openForm(c?'Edit section':'New section',[
  {id:'name',label:'Name',value:c?c.name:''},
  {id:'kind',label:'Shown as',type:'select',options:CKINDS,value:c?c.kind:'table'},
  {id:'fkind',label:'Items of kind (views)',type:'select',options:[['','Any']].concat(KINDS.map(function(k){return [k[0],k[1]]})),value:c&&c.filter?c.filter.kind||'':''},
  {id:'fstatus',label:'Items with status (views)',type:'select',options:[['','Any'],['not checked','Not checked'],['my link','My link'],['official','Official']],value:c&&c.filter?c.filter.status||'':'',hint:'A view holds no data: it shows items kept in Master data. A canvas owns its own notes.'}],'Save',function(v){
  if(!v.name)throw new Error('Name the section.');
  var o={name:v.name,kind:v.kind,filter:{kind:v.fkind,status:v.fstatus}};
  if(c)return patch('containers',c.id,o);
  var id=uid();o.topic=T.id;o.createdAt=now();
  return put('containers',id,o).then(function(){if(addTo)return showOn(addTo,id)});
 });
}
function showOn(page,cid){
 var list=(page.containers||[]).slice();if(list.indexOf(cid)>=0)return;
 var go2=function(){list.push(cid);return patch('pages',page.id,{containers:list}).then(function(){bev('You showed "'+cName(cid)+'" on page "'+page.name+'"')})};
 if(!/^\./.test(page.name)&&cInternal(cid)){askConfirm('Make it public?','"'+cName(cid)+'" is on an internal page. Showing it on "'+page.name+'" makes it publishable, because a section is as public as the most public page that shows it.','Show it anyway',go2);return}
 return go2();
}
function cBody(c){
 var ctx={cid:c.id,filter:c.filter||{},view:c.kind!=='board'};
 if(c.kind==='board'){
  return h('div',null,h('div',{class:'row'},
   h('button',{class:'btn small',type:'button',onclick:function(){var p=freeSlot(allBoxes(null,ctx),null);noteForm(null,p.x,p.y,ctx)},text:'Add note'}),
   h('button',{class:'btn small'+(S.connect?' primary':''),type:'button',onclick:function(){S.connect=!S.connect;S.from='';render()},text:S.connect?'Click two boxes':'Connect'}),cmAddBtn(ctx),bringSel(ctx),tidyBar(ctx)),boardSvg(ctx));
 }
 if(c.kind==='spatial')return spatialBody(c);
 if(c.kind==='kanban'){
  var kb=h('div',{class:'kanban','data-cid':c.id},STAGES.map(function(st){var rows=kbRows(c,P.filter(function(p){return (p.stage||'Backlog')===st}));
   return h('div',{class:'kcol','data-stage':st},h('h3',{text:st+' ('+rows.length+')'}),rows.map(function(p){var i=STAGES.indexOf(st);
    var why=kbReason(p),k=rows.indexOf(p);
    return h('div',{class:'kcard','data-id':p.id,title:'Drag to change its place or its stage'},h('div',{class:'small mute',text:(k+1)+' \u00b7 '+(p.pri||'Medium')+' priority'}),h('p',null,edField('plans',p,'action','Card')),why?h('p',{class:'small kwhy',text:why}):null,h('div',{class:'acts'},
     k>0?h('button',{class:'btn small',type:'button','aria-label':'Move up',text:'\u2191',onclick:function(){kbStep(c.id,p.id,-1).catch(handleErr)}}):null,
     k<rows.length-1?h('button',{class:'btn small',type:'button','aria-label':'Move down',text:'\u2193',onclick:function(){kbStep(c.id,p.id,1).catch(handleErr)}}):null,
     i>0?btn('\u2190',function(){patch('plans',p.id,{stage:STAGES[i-1]}).catch(handleErr)}):null,
     i<STAGES.length-1?btn('\u2192',function(){patch('plans',p.id,{stage:STAGES[i+1]}).catch(handleErr)}):btn('Remove',function(){askConfirm('Remove done row','Done rows are removed from .Plan. Remove it?','Remove',function(){return del('plans',p.id)})},'danger')))}))}));
  kanbanDrag(kb);return kb;
 }
 var its=itemsIn(ctx);
 if(c.kind==='list')return listView(c,its,[]);
 return tableView(c,its,[]);
}
regView('pages',{label:'Pages',place:'tree',rank:20});
VIEWS.pages=function(){
 if(!T)return noTopic();
 if(S.page&&!PG.find(function(p){return p.id===S.page}))S.page='';
 if(!S.page&&PG.length)S.page=kidsOf('')[0]?kidsOf('')[0].id:PG[0].id;
 var pg=PG.find(function(p){return p.id===S.page});
 var root=h('div',{class:'stack'});
 if(pg&&S.fc&&(pg.containers||[]).indexOf(S.fc)>=0&&cById(S.fc))return focusView(pg,cById(S.fc));
 if(S.fc)S.fc='';
 root.append(sec('Pages',h('p',{class:'sowhat',text:'Pages are your threads of thought. Each page shows sections (canvases, tables, lists, a Kanban), and a section can appear on several pages without copying anything.'}),
  PG.length?h('ul',{class:'tree'},pageTree('',0)):h('p',{class:'empty',text:'No pages yet. Start a thread of thought.'}),
  h('div',{class:'row'},h('button',{class:'btn primary',type:'button',onclick:function(){pageForm()},text:'New page'}),pg?h('button',{class:'btn',type:'button',onclick:function(){pageForm(pg)},text:'Rename or move this page'}):null,pg?h('button',{class:'btn',type:'button',onclick:function(){exportDialog({kind:'page',id:pg.id})},text:'Export page'}):null,pg?h('button',{class:'btn',type:'button',onclick:function(){searchFrom('tree',pg.id)},text:'Search this page'}):null)));
 if(pg){
  var ids=pg.containers||[],avail=allCs().filter(function(c){return ids.indexOf(c.id)<0});
  var addSel=h('select',{'aria-label':'Show a section on this page'},h('option',{value:'',text:'Show an existing section\u2026'}),avail.map(function(c){return h('option',{value:c.id,text:c.name})}));
  addSel.addEventListener('change',function(){if(addSel.value)guard(showOn)(pg,addSel.value)});
  root.append(h('div',{class:'row'},h('h2',{text:pg.name,style:'margin:0'}),/^\./.test(pg.name)?pill('my link'):null,h('span',{class:'sp'}),addSel,h('button',{class:'btn',type:'button',onclick:function(){cForm(null,pg)},text:'New section'})));
  var hiddenHere=ids.filter(function(cid){return pHidden(pg.id,cid)});
  if(hiddenHere.length)root.append(h('p',{class:'small mute hidnote'},hiddenHere.length+' hidden from your view: ',h('button',{class:'btn small',type:'button',onclick:function(){savePview(pg.id,{hidden:[]})},text:'Show'}),' (others still see them)'));
  root.append(cmPageStrip(pg));
  ids.forEach(function(cid){var c=cById(cid);if(!c||pHidden(pg.id,cid))return;var folded=pCollapsed(pg.id,cid);
   var vsel=h('select',{'aria-label':'Show as','class':'small'},viewsFor(c).map(function(v){return h('option',{value:v,text:'Show as: '+VIEWKINDS[v]})}));vsel.value=viewOf(pg,c);vsel.addEventListener('change',function(){var vs=Object.assign({},pg.views||{});vs[cid]=vsel.value;patch('pages',pg.id,{views:vs}).catch(handleErr)});
   root.append(sec(c.name,h('div',{class:'row small mute',style:'margin-bottom:8px'},h('button',{type:'button',class:'caret','aria-expanded':folded?'false':'true','aria-label':(folded?'Expand ':'Collapse ')+c.name,onclick:function(){savePview(pg.id,{collapsed:toggleIn(pview(pg.id).collapsed,cid)})},text:folded?'\u25b8':'\u25be'}),(c.kind==='board'?'Canvas, owns its notes':CKINDS.filter(function(k){return k[0]===c.kind})[0][1])+(pagesShowing(cid).length>1?' \u00b7 also on '+pagesShowing(cid).filter(function(p){return p.id!==pg.id}).map(function(p){return p.name}).join(', '):''),h('span',{class:'sp'}),
     vsel,btn('Focus',function(){focusOn(cid)}),btn('Export',function(){exportDialog({kind:'container',id:c.id})}),btn('Comments ('+cmFor(c.id).length+')',function(){modal(c.name,commentsUI(c.id,'section "'+c.name+'"'))}),c.builtin?null:btn('Edit',function(){cForm(c)}),ids.length>1?btn('\u2191',function(){moveBlock(pg,cid,-1)}):null,ids.length>1?btn('\u2193',function(){moveBlock(pg,cid,1)}):null,btn('Hide for me',function(){savePview(pg.id,{hidden:toggleIn(pview(pg.id).hidden,cid)})}),btn('Remove from page',function(){hideBlock(pg,cid)})),folded?null:renderView(c,viewOf(pg,c))));ctxMark(root.lastChild,'container',cid,pg.id);
  });
  if(!ids.length)root.append(h('p',{class:'empty',text:'This page shows no sections yet.'}));
 }
 return root;
};
regView('containers',{label:'Sections',place:'tree',rank:30});
VIEWS.containers=function(){
 if(!T)return noTopic();
 return h('div',{class:'stack'},sec('Sections',h('p',{class:'sowhat',text:'Every section and the pages that show it. A canvas owns its notes. A view holds no data: it shows items kept in Master data, so one fact appears in many places without being copied.'}),
  tbl(['Section','Shown as','Holds','Pages','Visibility',''],allCs().map(function(c){var ps=pagesShowing(c.id),n=c.kind==='board'?EL.filter(function(e){return e.type==='note'&&inC(e,{cid:c.id})}).length+' notes':(c.kind==='kanban'?P.length+' plan rows':itemsIn({filter:c.filter}).length+' items');
   return h('tr',null,td(c.name),td(CKINDS.filter(function(k){return k[0]===c.kind})[0][1]),td(n),td(ps.length?ps.map(function(p){return p.name}).join(', '):(c.builtin?'Canvas tab':'none')),td(cPublic(c.id)&&cInternal(c.id)?h('span',{class:'pill bad',text:'Public, also on an internal page'}):cPublic(c.id)||c.builtin?'Publishable':'Internal'),
    td(c.builtin?null:h('div',{class:'acts'},btn('Edit',function(){cForm(c)}),btn('Delete',function(){askConfirm('Delete section','Remove "'+c.name+'"'+(c.kind==='board'?' and its notes':'')+'? Items in Master data are not affected.','Delete',function(){var keep=noteKeepOps(c.id),stay={};keep.forEach(function(op){stay[gwPathRec(op.upd||op.del).id]=1});var jobs=EL.filter(function(e){return inC(e,{cid:c.id})&&!stay[e.id]}).map(function(e){return del('boardels',e.id)});if(keep.length)jobs.push(runOps(keep,'Keep shared notes'));return Promise.all(jobs.concat(ps.map(function(p){return patch('pages',p.id,{containers:(p.containers||[]).filter(function(x){return x!==c.id})})}))).then(function(){return del('containers',c.id)})})},'danger'))))})),
  h('div',{class:'row',style:'margin-top:10px'},h('button',{class:'btn primary',type:'button',onclick:function(){cForm()},text:'New section'}))));
};

function bringSel(ctx){var here={};itemsIn(ctx).forEach(function(i){here[i.id]=1});var rest=I.filter(function(i){return !here[i.id]});if(!rest.length)return null;
 var sel=h('select',{'aria-label':'Bring an item onto this canvas'},h('option',{value:'',text:'Bring an item here\u2026'}),rest.map(function(i){return h('option',{value:i.id,text:nameCode(i)})}));
 sel.addEventListener('change',function(){var id=sel.value;if(!id)return;var p=freeSlot(allBoxes(null,ctx),null),k=lkey(id,ctx);S.tmpPos[k]=p;put('layout',k,{topic:T.id,item:id,container:ctx.cid,x:p.x,y:p.y,by:'you'}).then(function(){bev('You brought '+nameCode(itemById(id))+' onto canvas "'+cName(ctx.cid)+'"')}).catch(handleErr)});
 return sel}

/* ---------- Focus (stream J): one element fills the single view; Back returns to the page ---------- */
function focusOn(cid){S.fc=cid;S.sel='';draw();window.scrollTo(0,0)}
function focusView(pg,c){
 var back=h('button',{class:'btn',type:'button',onclick:function(){S.fc='';draw()},text:'\u2190 Back to '+pg.name});
 var vsel=h('select',{'aria-label':'Show as','class':'small'},viewsFor(c).map(function(v){return h('option',{value:v,text:'Show as: '+VIEWKINDS[v]})}));vsel.value=viewOf(pg,c);vsel.addEventListener('change',function(){var vs=Object.assign({},pg.views||{});vs[c.id]=vsel.value;patch('pages',pg.id,{views:vs}).catch(handleErr)});
 return h('div',{class:'stack focusv'},
  h('div',{class:'row'},back,h('span',{class:'small mute',text:pg.name+' \u203a '}),h('h2',{text:c.name,style:'margin:0'}),h('span',{class:'sp'}),vsel,
   btn('Export',function(){exportDialog({kind:'container',id:c.id})}),btn('Comments ('+cmFor(c.id).length+')',function(){modal(c.name,commentsUI(c.id,'section "'+c.name+'"'))}),c.builtin?null:btn('Edit',function(){cForm(c)})),
  h('section',{class:'card focused','data-ctx':'container','data-id':c.id,'data-page':pg.id},renderView(c,viewOf(pg,c))));
}
/* images (stream K, 42-images): a board container gets an Add image button next to Add note */
var _imgCBody=cBody;cBody=function(c){var el=_imgCBody(c);if(c.kind==='board'){var row=el.querySelector('.row');if(row)row.insertBefore(imgAddBtn({cid:c.id,filter:{}}),row.children[1]||null)}return el};
