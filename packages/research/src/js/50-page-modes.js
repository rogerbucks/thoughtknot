/* ---------- page modes: whiteboard (default), outline, slides, graph ----------
   Every page opens as its whiteboard. Outline shows the page's contents and its sub-pages as one indented list.
   Graph shows what the page holds, where it links to, and what sits just outside it. Both are built from the
   page each time and never saved. Slides shows the page, then each sub-page in tree order, one at a time. The mode is a view choice per person and page, kept in this browser. */
regView('whiteboard',{label:'Canvas',icon:'boards',scope:'page',rank:10});
regView('outline',{label:'Outline',scope:'page',rank:20,render:function(sc,pg){return outlineView(pg)}});
regView('slides',{label:'Slides',scope:'page',rank:30,render:function(sc,pg){return slidesView(pg)}});
regView('graph',{label:'Graph',scope:'page',rank:40,render:function(sc,pg){return graphView(pg)}});
function pmodeOf(pid){return pageViewOf(pid)||'whiteboard'}
function setPmode(pid,m){setPageViewOf(pid,m);render()}
/* what a page holds: each shown container with its items and notes */
function pageParts(pg){return (pg.containers||[]).filter(function(cid){return cById(cid)&&!pHidden(pg.id,cid)}).map(function(cid){var c=cById(cid),E=elemsOf(c);
 return {c:c,items:E.items,notes:E.notes}})}
function pageItemIds(pg,deep){var ids={};pageParts(pg).forEach(function(p){p.items.forEach(function(i){ids[i.id]=1});p.notes.forEach(function(n){(n.itemIds||(n.itemId?[n.itemId]:[])).forEach(function(x){ids[x]=1})})});
 if(deep)kidsOf(pg.id).forEach(function(k){Object.assign(ids,pageItemIds(k,true))});return ids}
function noteText(n){return String(n.text||'').split('\n')[0].slice(0,80)||'(empty note)'}
function itemLabel(i){return (i.ref?i.ref+' ':'')+i.name}
function outlineOf(pg,depth){
 var li=h('li',null,h(depth?'b':'strong',{text:pg.name}));var ul=h('ul',null);
 pageParts(pg).forEach(function(p){var one=function(e){return e.kind?h('li',null,itemLabel(e),' ',pill(e.status||'not checked')):h('li',{class:'mute'},(isImg(e)?'Picture: '+imgLabel(e):'Note: '+noteText(e)))};
  /* a canvas in the page's reading order (50c), its groups as branches; other sections as they list their rows */
  var inner=h('ul',null,p.c.kind==='board'?ordCanvas(pg,p.c).blocks.map(function(b){return b.g?h('li',null,h('span',{text:b.g.label||'Group'}),h('ul',null,b.els.map(one))):b.els.map(one)}):p.items.concat(p.notes).map(one));
  if(!inner.children.length)inner.append(h('li',{class:'mute',text:tvEx()?'Nothing here matches the filter':'Empty'}));
  ul.append(h('li',null,h('span',{text:p.c.name+' ('+(VIEWKINDS[p.c.kind]||p.c.kind)+')'}),inner))});
 if(depth<6)kidsOf(pg.id).forEach(function(k){ul.append(outlineOf(k,depth+1))});
 if(ul.children.length)li.append(ul);return li}
function outlineView(pg){return sec('Outline',h('p',{class:'sowhat',text:'This page and its sub-pages as one list: each section with what it holds. Built from the page, so it is always current.'}),h('ul',{class:'tree pagetree'},outlineOf(pg,0)))}
/* the sphere: what the page and its sub-pages hold; the links that leave it, and where they land */
function pageSphere(pg){
 var inside=pageItemIds(pg,true),out={},links=[];
 R.forEach(function(r){var a=inside[r.from],b=inside[r.to];if(a===b)return;var o=a?r.to:r.from,i=a?r.from:r.to;var oi=I.find(function(x){return x.id===o}),ii=I.find(function(x){return x.id===i});
  if(!oi||!ii)return;out[o]=oi;links.push({from:ii,to:oi,label:r.label||'links to',outward:!!a})});
 var where=function(id){return PG.filter(function(p){return p.id!==pg.id&&pageItemIds(p,false)[id]}).map(function(p){return p.name})};
 return {inside:I.filter(function(i){return inside[i.id]}),subs:kidsOf(pg.id),out:Object.keys(out).map(function(k){return out[k]}),links:links,where:where}}
function ring(list,r,cx,cy,max){var shown=list.slice(0,max);return shown.map(function(x,k){var a=-Math.PI/2+2*Math.PI*k/Math.max(1,shown.length);return {x:x,px:cx+r*Math.cos(a),py:cy+r*Math.sin(a)}})}
function nOf(n,one,many){return n+' '+(n===1?one:many)}
function svgEl(tag,attrs){var e=document.createElementNS('http://www.w3.org/2000/svg',tag);for(var k in attrs)e.setAttribute(k,attrs[k]);return e}
function graphPicture(pg,G){
 var W=640,H=480,cx=W/2,cy=H/2,svg=svgEl('svg',{viewBox:'0 0 '+W+' '+H,class:'pgraph',role:'img','aria-label':pg.name+': '+nOf(G.inside.length,'item','items')+' inside, '+nOf(G.subs.length,'sub-page','sub-pages')+', '+nOf(G.out.length,'linked item','linked items')+' outside'});
 var r1=ring(G.inside.map(function(i){return {id:i.id,t:itemLabel(i),k:'in'}}).concat(G.subs.map(function(s){return {id:'p'+s.id,t:s.name,k:'sub'}})),120,cx,cy,16),r2=ring(G.out.map(function(i){return {id:i.id,t:itemLabel(i),k:'out'}}),210,cx,cy,20),at={};
 r1.concat(r2).forEach(function(n){at[n.x.id]=n});
 svg.append(svgEl('circle',{cx:cx,cy:cy,r:165,class:'pg-edge'}));
 G.links.forEach(function(l){var a=at[l.from.id],b=at[l.to.id];if(a&&b)svg.append(svgEl('line',{x1:a.px,y1:a.py,x2:b.px,y2:b.py,class:'pg-link'}))});
 r1.forEach(function(n){if(n.x.k==='sub'||at[n.x.id])svg.append(svgEl('line',{x1:cx,y1:cy,x2:n.px,y2:n.py,class:'pg-spoke'}))});
 var node=function(x,y,t,cls){var g=svgEl('g',{class:'pg-node '+cls});g.append(svgEl('circle',{cx:x,cy:y,r:cls==='pg-centre'?14:7}));var tx=svgEl('text',{x:x,y:y+(cls==='pg-centre'?30:20),'text-anchor':'middle'});tx.textContent=t.length>22?t.slice(0,21)+'\u2026':t;g.append(tx);return g};
 r1.concat(r2).forEach(function(n){svg.append(node(n.px,n.py,n.x.t,'pg-'+n.x.k))});
 svg.append(node(cx,cy,pg.name,'pg-centre'));return svg}
function graphView(pg){var G=pageSphere(pg);
 var list=G.links.length?h('ul',null,G.links.map(function(l){var w=G.where(l.to.id);return h('li',null,itemLabel(l.from)+' '+(l.outward?'\u2192':'\u2190')+' '+l.label+' '+(l.outward?'\u2192':'\u2190')+' '+itemLabel(l.to),w.length?h('span',{class:'small mute',text:' (on '+w.join(', ')+')'}):h('span',{class:'small mute',text:' (on no other page)'}))})):h('p',{class:'empty',text:'Nothing on this page links outside it yet.'});
 return sec('Graph',h('p',{class:'sowhat',text:'The page in the middle, what it and its sub-pages hold in the inner ring, and what they link to outside the page in the outer ring.'}),
  h('div',{class:'row small mute'},h('span',{text:'Inside: '+nOf(G.inside.length,'item','items')+', '+nOf(G.subs.length,'sub-page','sub-pages')}),h('span',{text:'Outside, linked: '+nOf(G.out.length,'item','items')})),
  graphPicture(pg,G),h('h3',{text:'Links out of this page'}),list)}
/* slides: the page, then its sub-pages depth first, one per slide; each shows its containers in full */
function slidePages(pg){var out=[],walk=function(p,d,trail){out.push({pg:p,trail:trail});if(d<6)kidsOf(p.id).forEach(function(k){walk(k,d+1,trail.concat(p.name))})};walk(pg,0,[]);return out}
function slideBody(pg){var parts=pageParts(pg);if(!parts.length)return [h('p',{class:'empty',text:'This page shows no sections.'})];
 return parts.map(function(p){var list=h('ul',null,p.items.map(function(i){return h('li',null,itemLabel(i),' ',pill(i.status||'not checked'),i.definition?h('div',{class:'small mute',text:i.definition}):null)}),
  p.notes.map(function(n){var t=String(n.text||'');return h('li',{class:'slnote'},t&&typeof mdDom==='function'?mdDom(t):(t||'(empty note)'))}));
  if(!p.items.length&&!p.notes.length)list.append(h('li',{class:'mute',text:tvEx()?'Nothing here matches the filter':'Empty'}));
  return h('div',{class:'slpart'},h('h4',{text:p.c.name}),list)})}
function slideAt(pid,n){S.slideAt=S.slideAt||{};if(n!==undefined)S.slideAt[pid]=n;return S.slideAt[pid]||0}
function slidesView(pg){
 var sl,all=slidePages(pg),at=Math.min(slideAt(pg.id),all.length-1),cur=all[at];
 var go=function(n){if(n<0||n>=all.length)return;slideAt(pg.id,n);render();setTimeout(function(){var d=document.querySelector('.slide[data-page="'+pg.id+'"]');if(d)d.focus()},0)};
 var slide=h('div',{class:'slide','data-page':pg.id,tabindex:'0',role:'group','aria-roledescription':'slide','aria-label':(at+1)+' of '+all.length+': '+cur.pg.name,
  onkeydown:function(e){var k=e.key;if(k==='ArrowRight'||k==='PageDown'||k===' '){e.preventDefault();go(at+1)}else if(k==='ArrowLeft'||k==='PageUp'){e.preventDefault();go(at-1)}else if(k==='Home'){e.preventDefault();go(0)}else if(k==='End'){e.preventDefault();go(all.length-1)}}},
  cur.trail.length?h('div',{class:'small mute',text:cur.trail.join(' \u203a ')}):null,h('h3',{text:cur.pg.name}),slideBody(cur.pg));
 var full=function(){var el=sl;if(!el)return;if(document.fullscreenElement)document.exitFullscreen();else if(el.requestFullscreen)el.requestFullscreen().catch(function(){})};
 var nav=h('div',{class:'row slnav'},h('button',{type:'button',class:'btn small',text:'\u2190 Previous',disabled:at===0,onclick:function(){go(at-1)}}),
  h('span',{class:'small','aria-live':'polite',text:'Slide '+(at+1)+' of '+all.length}),
  h('button',{type:'button',class:'btn small',text:'Next \u2192',disabled:at===all.length-1,onclick:function(){go(at+1)}}),
  h('button',{type:'button',class:'btn small ghost',text:'Full screen',onclick:full}));
 sl=sec('Slides',h('p',{class:'sowhat',text:'This page, then each sub-page in order, one slide at a time. Use the arrow keys, Page Up and Page Down, Home and End.'}),nav,slide);
 sl.classList.add('slides');return sl}
/* sub-pages on the whiteboard: each shows on its parent's whiteboard as a card. It can also show as its own
   whiteboard, outline, slides or graph, editable in place. A sub-page links back to its parent. Adding a page here makes it a
   sub-page; Move up takes it out. Both have Undo. */
function pageUnder(a,b){for(var p=pageById(a),n=0;p&&n<50;p=pageById(p.parent),n++)if(p.id===b)return true;return false}
function reparent(pg,parent,msg){var was=pg.parent||'';return patch('pages',pg.id,{parent:parent||''}).then(function(){toastUndo(msg,function(){return patch('pages',pg.id,{parent:was})})}).catch(handleErr)}
var SUBFMTS=[['card','Card'],['whiteboard','Canvas'],['outline','Outline'],['slides','Slides'],['graph','Graph']];
function subFmtAll(){try{return JSON.parse(localStorage.getItem('rb.subfmt')||'{}')||{}}catch(e){return {}}}
function subFmt(pid,kid){var m=(subFmtAll()[pid]||{})[kid];return SUBFMTS.some(function(x){return x[0]===m})?m:'card'}
function setSubFmt(pid,kid,m){var all=subFmtAll(),o=all[pid]||{};if(m==='card')delete o[kid];else o[kid]=m;all[pid]=o;try{localStorage.setItem('rb.subfmt',JSON.stringify(all))}catch(e){}render()}
/* a sub-page's own whiteboard, inline: its containers in their chosen views, editable as on the page itself */
function subBoard(k){var cs=(k.containers||[]).filter(function(cid){return cById(cid)&&!pHidden(k.id,cid)});
 if(!cs.length)return h('p',{class:'empty',text:'This page shows no sections yet.'});
 return h('div',{class:'stack'},cs.map(function(cid){var c=cById(cid);return h('section',{class:'card subc','data-ctx':'container','data-id':c.id,'data-page':k.id},h('h4',{text:c.name}),renderView(c,viewOf(k,c)))}))}
function subBody(k,fmt){return fmt==='whiteboard'?subBoard(k):fmt==='outline'?outlineView(k):fmt==='slides'?slidesView(k):fmt==='graph'?graphView(k):null}
function subCard(k,pg){var its=Object.keys(pageItemIds(k,false)).length,cs=(k.containers||[]).length,ks=kidsOf(k.id).length,fmt=subFmt(pg.id,k.id);
 var sel=h('select',{class:'small','aria-label':'Show '+k.name+' here as'},SUBFMTS.map(function(f){return h('option',{value:f[0],text:'Show as: '+f[1]})}));sel.value=fmt;
 sel.addEventListener('change',function(){setSubFmt(pg.id,k.id,sel.value)});
 return h('li',{class:'subpg'+(fmt==='card'?'':' open'),'data-ctx':'page','data-id':k.id},
  h('div',{class:'row subpg-head'},h('a',{href:'#pages',class:'subpg-name',onclick:function(e){e.preventDefault();S.page=k.id;S.fc='';render();window.scrollTo(0,0)},text:k.name}),h('span',{class:'sp'}),sel,
   h('button',{type:'button',class:'btn small ghost','aria-label':'Rename '+k.name,text:'Rename',onclick:function(){pageForm(k)}}),
   h('button',{type:'button',class:'btn small ghost','aria-label':'Move '+k.name+' up a level',text:'Move up',onclick:function(){reparent(k,pg.parent||'','"'+k.name+'" moved up a level.')}})),
  h('div',{class:'small mute',text:[nOf(cs,'container','containers'),nOf(its,'item','items'),ks?nOf(ks,'sub-page','sub-pages'):''].filter(Boolean).join(', ')}),
  subBody(k,fmt))}
function subPagesBlock(pg){var kids=kidsOf(pg.id);
 var others=PG.filter(function(p){return p.id!==pg.id&&(p.parent||'')!==pg.id&&!pageUnder(pg.id,p.id)});
 var sel=others.length?h('select',{'aria-label':'Add an existing page here as a sub-page'},h('option',{value:'',text:'Add an existing page here\u2026'}),others.map(function(p){return h('option',{value:p.id,text:p.name})})):null;
 if(sel)sel.addEventListener('change',function(){var p=pageById(sel.value);if(p)reparent(p,pg.id,'"'+p.name+'" is now a sub-page of "'+pg.name+'".')});
 var s=sec('Sub-pages',kids.length?h('ul',{class:'subpgs'},kids.map(function(k){return subCard(k,pg)})):h('p',{class:'empty',text:'No sub-pages yet.'}),
  h('div',{class:'row'},h('button',{type:'button',class:'btn small',text:'+ New sub-page',onclick:function(){S.page=pg.id;pageForm()}}),sel));
 s.classList.add('subpgsec');return s}
function parentLink(pg){var up=pageById(pg.parent);if(!up)return null;
 return h('p',{class:'small partof'},'Part of ',h('a',{href:'#pages',onclick:function(e){e.preventDefault();S.page=up.id;render();window.scrollTo(0,0)},text:up.name}))}
(function(){var vP=VIEWS.pages;VIEWS.pages=function(){var root=vP();if(!T||!S.page||S.fc)return root;var pg=pageById(S.page);if(!pg)return root;
 var kids=[].slice.call(root.children),row=kids.find(function(x){return x.classList&&x.classList.contains('row')&&x.querySelector('h2')});if(!row)return root;
 var mode=pmodeOf(pg.id),bar=h('div',{class:'seg pmodes',role:'group','aria-label':'Show this page as'},pageModesFor(pg).map(function(m){return h('button',{type:'button',class:'btn small'+(m[0]===mode?' primary':''),'aria-pressed':m[0]===mode?'true':'false',onclick:function(){setPmode(pg.id,m[0])},text:m[1]})}));
 row.after(bar);var pl=parentLink(pg);if(pl)bar.after(pl);if(mode==='whiteboard'){root.append(subPagesBlock(pg));return root}
 kids.slice(kids.indexOf(row)+1).forEach(function(x){if(x.tagName==='SECTION'||(x.classList&&x.classList.contains('empty')))x.remove()});
 var e=pageViewEntry(mode);root.append(e&&e.render?e.render({page:pg.id},pg):graphView(pg));return root}})();
