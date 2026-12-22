/* ---------- comments anywhere: display modes, pinned comments, hover and long-press popup (stream L) ----------
 Two kinds of thread:
   element thread  comments whose target is an item, note, group or container (no pin, no parent). The first comment is the root.
   pinned comment  a root with pin:true on a board (target = container id, or 'main' for the Board tab, plus x,y) or on a page
                   (target = page id). Replies carry parent = root id and the same target, so sharing and split follow the target.
 Each thread shows as an icon, a title link or a card. The root's display wins, then the page's cmDisplay, then the
 workspace setting (topic.settings.cmDisplay), then 'icon'. */
var CMMODES=[['icon','Icon'],['link','Title link'],['card','Card']];
function cmModeName(m){var x=CMMODES.find(function(k){return k[0]===m});return x?x[1]:''}
function pinThread(root){root=CM.find(function(x){return x.id===root.id})||root;return [root].concat(CM.filter(function(x){return x.parent===root.id}).sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0)}))}
function pinsOn(target,all){return CM.filter(function(x){return x.pin&&x.target===target&&(all||!x.resolved)}).sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0)})}
function cmPage(){return S.view==='pages'&&S.page?PG.find(function(p){return p.id===S.page}):null}
function cmMode(root,pg){var m=root&&root.display;if(!m&&pg)m=pg.cmDisplay;if(!m)m=wsSet('cmDisplay');return cmModeName(m)?m:'icon'}
function cmTitle(root){var t=String(root&&root.title||'').trim();if(t)return t;var w=String(root&&root.text||'').trim().split(/\s+/);return trunc(w.slice(0,6).join(' '),48)||'Comment'}
/* changes to more than one comment run as one journaled change (spec 12): all or nothing, with Undo */
function cmSetResolved(list,on){
 function f(x){return on?{resolved:true,resolvedBy:S.me||'',resolvedAt:now()}:{resolved:false}}
 if(list.length<2)return Promise.all(list.map(function(x){return patch('comments',x.id,f(x))}));
 return runOps(patchOps(list.map(function(x){return {k:'cms',o:x,f:Object.assign(f(x),{rev:(x.rev||0)+1})}})),on?'resolve a comment thread':'reopen a comment thread');
}
function cmDelete(list){
 if(list.length<2)return Promise.all(list.map(function(x){return del('comments',x.id)}));
 return runOps(dropOps(list.map(function(x){return {k:'cms',o:x}})),'delete a comment thread').then(function(log){toastUndo('Comment thread deleted.',function(){return undoOps(log)})});
}
function cmWho(x){return x.by==='claude'?'Claude':whoName(x.uid)}
function cmOpen(spec){
 if(spec.pin){var p=CM.find(function(x){return x.id===spec.pin});if(p)modal(cmTitle(p),commentsUI(p.target,p.talk?'choice':'comment on '+cmLabel(p.target),p));return}
 modal('Comments on '+cmLabel(spec.target),commentsUI(spec.target,cmLabel(spec.target)));
}
function cmSpecOf(node){var p=node.getAttribute('data-cmp');return p?{pin:p}:{target:node.getAttribute('data-cmt')}}
function cmThreadOf(spec){if(spec.pin){var r=CM.find(function(x){return x.id===spec.pin});return r?pinThread(r):[]}return cmFor(spec.target)}

/* element threads on the board: icon badge (count), title link above the box, or a card beside it */
function cmBadge(id,w){
 var open=cmFor(id,true),n=open.length;if(!n)return null;var root=cmFor(id)[0],m=cmMode(root,cmPage()),a={'data-cmt':id,tabindex:0,role:'button','aria-label':n+' open comment'+(n>1?'s':'')+': '+cmTitle(root)};
 if(m==='link')return s('g',Object.assign({class:'cml cmh cmgo'},a),s('text',{x:w,y:-7,'text-anchor':'end','font-size':12},'\u{1F4AC} '+trunc(cmTitle(root),34)+(n>1?' ('+n+')':'')));
 if(m==='card')return cmCardSvg(root,n,w+10,0,a,'cmgo');
 return s('g',Object.assign({class:'cmb cmh'},a),s('rect',{x:w-34,y:-9,width:30,height:18,rx:9}),s('text',{x:w-19,y:4,'text-anchor':'middle','font-size':11},'\u{1F4AC}'+n));
}
function cmCardSvg(root,n,x,y,a,extra){
 var L=wrapText(root.text,30,2),hh=34+L.length*15;
 return s('g',Object.assign({class:'cmcard cmh '+(extra||''),transform:'translate('+x+' '+y+')'},a),s('rect',{x:0,y:0,width:180,height:hh,rx:8}),
  s('text',{x:10,y:18,'font-size':12,'font-weight':600},'\u{1F4AC} '+trunc(cmTitle(root),24)),
  L.map(function(l,k){return s('text',{x:10,y:36+k*15,'font-size':11.5},l)}),
  s('text',{x:170,y:18,'font-size':10.5,'text-anchor':'end',class:'cmn'},n>1?String(n):''));
}
/* link and card sit outside the box: a tap on them opens the thread instead of picking the box up */
document.addEventListener('pointerdown',function(e){var g=e.target.closest&&e.target.closest('.cmgo');if(g)e.stopPropagation()},true);
document.addEventListener('click',function(e){var g=e.target.closest&&e.target.closest('.cmgo');if(!g||CMP.long)return;e.stopPropagation();cmOpen(cmSpecOf(g))},true);

/* pinned comments on a board canvas */
function cmLayer(c){
 var cid=c&&c.cid||'main',pg=cmPage(),layer=s('g',{class:'cmpins','data-cid':cid});
 pinsOn(cid,true).forEach(function(r){if(typeof r.x!=='number'||typeof r.y!=='number')return;
  var n=pinThread(r).filter(function(x){return !x.resolved}).length,m=cmMode(r,pg),a={'data-cmp':r.id,tabindex:0,role:'button','aria-label':'Comment: '+cmTitle(r)+(r.resolved?' (resolved)':'')},g;
  if(m==='card')g=cmCardSvg(r,n,r.x,r.y,a,'cmpin');
  else if(m==='link')g=s('g',Object.assign({class:'cmpin cml cmh',transform:'translate('+r.x+' '+r.y+')'},a),s('text',{x:0,y:14,'font-size':12.5},'\u{1F4AC} '+trunc(cmTitle(r),40)));
  else g=s('g',Object.assign({class:'cmpin cmi cmh',transform:'translate('+r.x+' '+r.y+')'},a),s('circle',{cx:14,cy:14,r:14}),s('text',{x:14,y:18.5,'text-anchor':'middle','font-size':13},n>1?String(n):'\u{1F4AC}'));
  if(r.resolved)g.classList.add('res');
  pinDrag(g,r);layer.append(g);
 });
 return layer;
}
function pinDrag(g,r){
 var d=null;
 g.addEventListener('pointerdown',function(e){e.stopPropagation();var svg=g.ownerSVGElement;if(!svg)return;var p=svgPt(svg,e);d={p0:p,x:r.x,y:r.y,moved:false};try{g.setPointerCapture(e.pointerId)}catch(x){}});
 g.addEventListener('pointermove',function(e){if(!d)return;var p=svgPt(g.ownerSVGElement,e),dx=p.x-d.p0.x,dy=p.y-d.p0.y;if(Math.abs(dx)+Math.abs(dy)>4)d.moved=true;if(!d.moved)return;d.nx=Math.round(d.x+dx);d.ny=Math.round(d.y+dy);g.setAttribute('transform','translate('+d.nx+' '+d.ny+')')});
 g.addEventListener('pointerup',function(e){if(!d)return;var q=d;d=null;e.stopPropagation();
  if(q.moved){patch('comments',r.id,{x:q.nx,y:q.ny}).then(function(){bev('You moved the comment "'+cmTitle(r)+'"')}).catch(handleErr);return}
  if(CMP.long)return;cmHide();cmOpen({pin:r.id})});
 g.addEventListener('pointercancel',function(){d=null});
 ['click','dblclick'].forEach(function(t){g.addEventListener(t,function(e){e.stopPropagation()})});
}
/* "Add comment": a pinned comment beside the selected box, or at the top left of what is in view */
function cmAddBtn(c){return h('button',{class:'btn cmadd'+(c&&c.cid&&c.cid!=='main'?' small':''),type:'button','aria-label':'Add comment',title:'Add a comment on this canvas',onclick:function(){cmNewPin(c)},text:'\u{1F4AC}+'})}
function cmSpot(c){
 var cid=c&&c.cid||'main',b=S.sel?boxOf(S.sel,c&&c.cid?c:MAIN):null;if(b)return {x:Math.round(b.x+b.w+16),y:Math.round(b.y)};
 var l=document.querySelector('.cmpins[data-cid="'+cid+'"]'),svg=l&&l.ownerSVGElement,wrap=svg&&svg.closest('.boardwrap'),k=svg?svgScale(svg):1,vb=svg&&svg.viewBox&&svg.viewBox.baseVal,n=pinsOn(cid,true).length;
 return {x:Math.round((vb?vb.x:0)+(wrap?wrap.scrollLeft*k:0)+40+(n%5)*24),y:Math.round((vb?vb.y:0)+(wrap?wrap.scrollTop*k:0)+40+(n%5)*24)};
}
function cmNewPin(c,pg){
 var target=pg?pg.id:(c&&c.cid||'main'),where=pg?'page "'+pg.name+'"':cmLabel(target);
 var f=formEl([{id:'cmtitle',label:'Title (optional)',placeholder:'Shown as the link or card heading'},{id:'cmtext',label:'Comment',type:'textarea',rows:3,placeholder:'Type @ and a name to mention someone, or @Claude to ask Claude.'},
  {id:'cmshow',label:'Show as',type:'select',options:[['','Page or workspace setting']].concat(CMMODES)}],'Add comment',function(v){
  var t=String(v.cmtext||'').trim();if(!t)throw new Error('Write the comment first.');
  var rec={topic:T.id,target:target,pin:true,text:t,uid:S.me||'',by:'you',mentions:mentionsIn(t),createdAt:now()};
  if(String(v.cmtitle||'').trim())rec.title=String(v.cmtitle).trim();if(v.cmshow)rec.display=v.cmshow;
  if(!pg){var p=cmSpot(c);rec.x=p.x;rec.y=p.y}
  var id=uid();return put('comments',id,rec).then(function(){dlg.close();bev('You added a comment on '+where+': "'+trunc(t,140)+'"');if(rec.mentions.indexOf('claude')>=0)return claudeReply(target,where,t,Object.assign({id:id},rec))})});
 modal('Comment on '+where,f);
}

/* page comments: a strip under the page title, plus the page's own display setting */
function cmPageStrip(pg){
 var open=pinsOn(pg.id),done=pinsOn(pg.id,true).filter(function(x){return x.resolved});
 var sel=h('select',{class:'small','aria-label':'Show comments on this page as'},[['','Comments: workspace setting ('+cmModeName(wsSet('cmDisplay'))+')']].concat(CMMODES.map(function(m){return [m[0],'Comments: '+m[1]]})).map(function(o){return h('option',{value:o[0],text:o[1]})}));
 sel.value=pg.cmDisplay||'';sel.addEventListener('change',function(){patch('pages',pg.id,{cmDisplay:sel.value}).catch(handleErr)});
 function one(r){var m=cmMode(r,pg),n=pinThread(r).filter(function(x){return !x.resolved}).length,a={class:'cmh cmp-'+m,type:'button','data-cmp':r.id,onclick:function(){if(!CMP.long){cmHide();cmOpen({pin:r.id})}}};
  if(m==='card')return h('button',Object.assign({},a,{class:a.class+' cmcardh'}),h('b',{text:'\u{1F4AC} '+cmTitle(r)}),h('span',{class:'small',text:trunc(r.text,160)}),h('span',{class:'small mute',text:cmWho(r)+(n>1?' \u00b7 '+(n-1)+' repl'+(n>2?'ies':'y'):'')}));
  if(m==='link')return h('button',Object.assign({},a,{class:a.class+' linkbtn'}),'\u{1F4AC} '+cmTitle(r));
  return h('button',Object.assign({},a,{class:a.class+' cmicon','aria-label':'Comment: '+cmTitle(r),title:cmTitle(r)}),n>1?'\u{1F4AC}'+n:'\u{1F4AC}');
 }
 return h('div',{class:'cmstrip'},open.map(one),
  h('button',{class:'btn small',type:'button',onclick:function(){cmNewPin(null,pg)},text:'Comment on this page'}),sel,
  done.length?h('details',{class:'small'},h('summary',{class:'mute',text:'Resolved ('+done.length+')'}),done.map(function(r){return h('div',null,h('button',{class:'linkbtn small',type:'button',onclick:function(){cmOpen({pin:r.id})},text:cmTitle(r)}))})):null);
}

/* popup: hover with a mouse, long-press on touch or pen, or keyboard focus */
var CMP={el:null,node:null,showT:0,hideT:0,lp:0,x:0,y:0,long:false};
function cmHide(){clearTimeout(CMP.showT);clearTimeout(CMP.hideT);if(CMP.el)CMP.el.remove();CMP.el=null;CMP.node=null}
function cmShow(node){
 clearTimeout(CMP.hideT);if(CMP.node===node&&CMP.el)return;cmHide();
 var spec=cmSpecOf(node),th=cmThreadOf(spec);if(!th.length)return;
 var open=th.filter(function(x){return !x.resolved}),root=th[0];
 var pop=h('div',{id:'cmpop',role:'dialog','aria-label':'Comment preview'},
  h('div',{class:'cmpt',text:cmTitle(root)}),
  h('div',{class:'small mute',text:spec.pin?'On '+cmLabel(root.target):'On '+cmLabel(spec.target)}),
  scrolls(h('div',{class:'cmall fulllist'},th.map(function(x){return h('div',{class:'cmpc'},h('b',{text:cmWho(x)+': '}),x.text,x.resolved&&open.length?h('span',{class:'small mute',text:' (resolved)'}):null)})),'Comments'),
  open.length?null:h('div',{class:'small mute',text:'Resolved'}),
  h('div',{class:'frow'},h('button',{class:'btn small primary',type:'button',onclick:function(){cmHide();cmOpen(spec)},text:'Open thread'}),
   open.length?h('button',{class:'btn small',type:'button',onclick:function(){cmSetResolved(open,true).then(function(){bev('You resolved a comment thread on '+cmLabel(root.target))}).catch(handleErr);cmHide()},text:'Resolve'}):null));
 document.body.append(pop);CMP.el=pop;CMP.node=node;var all=pop.querySelector('.cmall');all.scrollTop=all.scrollHeight;
 var r=node.getBoundingClientRect(),pw=pop.offsetWidth,ph=pop.offsetHeight,left=Math.max(8,Math.min(r.left,innerWidth-pw-8)),top=r.bottom+6;
 if(top+ph>innerHeight-8)top=Math.max(8,r.top-ph-6);pop.style.left=left+'px';pop.style.top=top+'px';
}
function cmNode(t){return t&&t.closest?t.closest('.cmh'):null}
/* a badge can sit over a box's resize edge, so look under the pointer too */
function cmAt(e){var n=cmNode(e.target);if(n||!document.elementsFromPoint||!isFinite(e.clientX)||!isFinite(e.clientY))return n;var l=document.elementsFromPoint(e.clientX,e.clientY);for(var i=0;i<l.length&&i<6;i++){n=cmNode(l[i]);if(n)return n}return null}
function cmInPop(t){return !!(t&&t.closest&&t.closest('#cmpop'))}
document.addEventListener('pointerover',function(e){if(e.pointerType!=='mouse')return;var n=cmAt(e);if(n){clearTimeout(CMP.hideT);clearTimeout(CMP.showT);CMP.showT=setTimeout(function(){if(n.isConnected)cmShow(n)},220)}else if(cmInPop(e.target))clearTimeout(CMP.hideT)});
document.addEventListener('pointerout',function(e){if(e.pointerType!=='mouse')return;if(!cmAt(e)&&!cmInPop(e.target))return;var to=e.relatedTarget;if(cmInPop(to)||(to&&CMP.node&&CMP.node.contains(to)))return;clearTimeout(CMP.showT);CMP.hideT=setTimeout(cmHide,320)});
document.addEventListener('pointerdown',function(e){
 if(!cmInPop(e.target)&&CMP.el&&!(CMP.node&&CMP.node.contains(e.target)))cmHide();
 if(e.pointerType==='mouse')return;if(!e.isPrimary){clearTimeout(CMP.lp);CMP.lp=0;return}var n=cmAt(e);if(!n)return;CMP.x=e.clientX;CMP.y=e.clientY;clearTimeout(CMP.lp);
 CMP.lp=setTimeout(function(){CMP.lp=0;CMP.long=true;cmShow(n)},500)},true);
document.addEventListener('pointermove',function(e){if(CMP.lp&&Math.abs(e.clientX-CMP.x)+Math.abs(e.clientY-CMP.y)>10){clearTimeout(CMP.lp);CMP.lp=0}},true);
function cmUp(){clearTimeout(CMP.lp);CMP.lp=0;if(CMP.long){clearTimeout(S.tapT);S.lastTap=null;setTimeout(function(){CMP.long=false},450)}}
document.addEventListener('pointerup',cmUp);document.addEventListener('pointercancel',cmUp);
/* a long-press shows the popup only: the tap that ends it does not also open the box or the thread */
document.addEventListener('click',function(e){if(CMP.long&&cmAt(e)){e.preventDefault();e.stopPropagation()}},true);
document.addEventListener('contextmenu',function(e){if(e.pointerType!=='mouse'&&cmAt(e))e.preventDefault()});
document.addEventListener('focusin',function(e){var n=cmNode(e.target);if(n)cmShow(n);else if(CMP.el&&!cmInPop(e.target))cmHide()});
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&CMP.el){cmHide();return}var n=cmNode(e.target);if(n&&(e.key==='Enter'||e.key===' ')&&n.namespaceURI===NS){e.preventDefault();cmHide();cmOpen(cmSpecOf(n))}});
