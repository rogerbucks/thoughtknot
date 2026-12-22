/* ---------- context menu: right-click, or long-press on touch, anywhere in the app ----------
 Actions fit what was pressed. Any module can add its own, as
   ctxAction({id, label, group, when:function(t){...}, run:function(t){...}}).
 Here t = {kind, id, page, el, x, y, svg} from ctxTarget(). Kinds: item, note, group, link,
 relation, board (empty board), container (a block on a page), page, view.
 Text fields keep the browser's own menu (copy, paste, spelling), and so does anything with no
 actions. Keyboard: the menu opens with the Menu key or Shift+F10 on the focused element;
 arrows move, Enter runs, Escape closes (WAI-ARIA Menu pattern). */
var CTX=[];
function ctxMark(el,kind,id,page){if(el&&el.setAttribute){el.setAttribute('data-ctx',kind);el.setAttribute('data-id',id||'');if(page)el.setAttribute('data-page',page)}return el}
function ctxAction(a){CTX=CTX.filter(function(x){return x.id!==a.id});CTX.push(a)}
function ctxTarget(el,x,y){
 if(!el||!el.closest)return null;
 if(el.closest('input,textarea,select,[contenteditable="true"],dialog'))return null;
 var svg=el.closest('svg.board'),t={el:el,x:x,y:y,svg:svg,page:S.view==='pages'?S.page:''};
 var ed=el.closest('.bedge');if(ed){var did=ed.getAttribute('data-id')||'';t.kind=did.slice(0,2)==='l:'?'link':'relation';t.id=did.slice(2);return t}
 var d=el.closest('.drag');if(d&&svg){var id=d.getAttribute('data-id');t.id=id;t.kind=EL.some(function(e){return e.id===id&&e.type==='group'})?'group':(EL.some(function(e){return e.id===id&&e.type==='note'})?'note':'item');return t}
 if(svg){t.kind='board';return t}
 var blk=el.closest('[data-ctx]');if(blk){t.kind=blk.getAttribute('data-ctx');t.id=blk.getAttribute('data-id')||'';t.page=blk.getAttribute('data-page')||t.page;return t}
 var a=el.closest('a[href^="#"]');if(a&&a.closest('#sidebody,#tabs,.doclist')){t.kind='view';t.id=a.getAttribute('href').slice(1);t.label=a.textContent;return t}
 return null;
}
function ctxItems(t){return CTX.filter(function(a){try{return a.when(t)}catch(e){return false}})}
function ctxClose(){var m=$('#ctxmenu');if(m){m.remove();if(S.ctxBack&&S.ctxBack.focus)try{S.ctxBack.focus()}catch(e){}S.ctxBack=null}}
function ctxOpen(t){
 ctxClose();var acts=ctxItems(t);if(!acts.length)return false;
 S.ctxBack=document.activeElement;
 var groups=[];acts.forEach(function(a){var g=a.group||'';if(groups.indexOf(g)<0)groups.push(g)});
 var m=h('div',{id:'ctxmenu',class:'ctxmenu',role:'menu','aria-label':'Actions'});
 groups.forEach(function(g,gi){if(gi)m.append(h('div',{class:'ctxsep',role:'separator'}));
  acts.filter(function(a){return (a.group||'')===g}).forEach(function(a){m.append(h('button',{type:'button',role:'menuitem',class:'ctxi'+(a.danger?' danger':''),tabindex:'-1',text:typeof a.label==='function'?a.label(t):a.label,onclick:function(){ctxClose();try{var r=a.run(t);if(r&&r.catch)r.catch(handleErr)}catch(e){handleErr(e)}}}))})});
 document.body.append(m);
 var W=window.innerWidth,H=window.innerHeight,r=m.getBoundingClientRect();
 m.style.left=Math.max(4,Math.min(t.x,W-r.width-4))+'px';m.style.top=Math.max(4,Math.min(t.y,H-r.height-4))+'px';
 var its=[].slice.call(m.querySelectorAll('.ctxi'));its[0].focus();
 m.addEventListener('keydown',function(e){var i=its.indexOf(document.activeElement);
  if(e.key==='ArrowDown'){e.preventDefault();its[(i+1)%its.length].focus()}else if(e.key==='ArrowUp'){e.preventDefault();its[(i-1+its.length)%its.length].focus()}
  else if(e.key==='Home'){e.preventDefault();its[0].focus()}else if(e.key==='End'){e.preventDefault();its[its.length-1].focus()}
  else if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();ctxClose()}});
 return true;
}
document.addEventListener('contextmenu',function(e){if(S.ctxTouch){e.preventDefault();return}var t=ctxTarget(e.target,e.clientX,e.clientY);if(t&&ctxOpen(t))e.preventDefault()});
document.addEventListener('pointerdown',function(e){var m=$('#ctxmenu');if(m&&!m.contains(e.target))ctxClose()},true);
window.addEventListener('scroll',function(){ctxClose()},true);
window.addEventListener('resize',function(){ctxClose()});
document.addEventListener('keydown',function(e){if(!(e.key==='ContextMenu'||(e.key==='F10'&&e.shiftKey)))return;var el=document.activeElement;if(!el||el===document.body)return;var r=el.getBoundingClientRect(),t=ctxTarget(el,r.left+8,r.bottom);if(t&&ctxOpen(t))e.preventDefault()});
/* long-press on touch: hold still about half a second (iOS Safari sends no contextmenu event) */
(function(){var lp=null;
 document.addEventListener('pointerdown',function(e){if(e.pointerType!=='touch')return;var x=e.clientX,y=e.clientY,el=e.target;clearTimeout(lp&&lp.t);
  if(!e.isPrimary){lp=null;return} /* a second finger: a pinch, not a long-press */
  lp={x:x,y:y,t:setTimeout(function(){lp=null;if(typeof CMP!=='undefined'&&CMP.long)return; /* a comment popup took this press */var t=ctxTarget(el,x,y);if(t&&ctxItems(t).length){S.ctxTouch=true;S.skipClick=true;S.dragging=false;ctxOpen(t)}},550)}},true);
 document.addEventListener('pointermove',function(e){if(lp&&Math.abs(e.clientX-lp.x)+Math.abs(e.clientY-lp.y)>10){clearTimeout(lp.t);lp=null}},true);
 ['pointerup','pointercancel'].forEach(function(n){document.addEventListener(n,function(){if(lp){clearTimeout(lp.t);lp=null}},true);
  /* the finger lifts after the board has seen the press as a menu press, however long it was held */
  document.addEventListener(n,function(){if(S.ctxTouch)setTimeout(function(){S.ctxTouch=false})})});
})();
/* ---------- built-in actions ---------- */
function ctxBoardC(t){var b=t.svg&&t.svg.closest('[data-cid]');var cid=b?b.getAttribute('data-cid'):'main';return cid==='main'?MAIN:{cid:cid}}
function isBox(t){return t.kind==='item'||t.kind==='note'}
ctxAction({id:'box.edit',group:'a',label:function(t){return t.kind==='item'?'Edit item':'Edit note'},when:isBox,run:function(t){if(t.kind==='note'){var n=EL.find(function(e){return e.id===t.id});if(n)noteForm(n,n.x,n.y,ctxBoardC(t))}else{var it=itemById(t.id);if(it)itemForm(it.kind,it)}}});
ctxAction({id:'box.connect',group:'a',label:'Connect to\u2026',when:isBox,run:function(t){S.connect=true;S.from=t.id;render();toast('Now click the box to connect to.')}});
ctxAction({id:'box.pick',group:'a',label:function(t){return S.multi.indexOf(t.id)>=0?'Unpick':'Pick (add to selection)'},when:isBox,run:function(t){var i=S.multi.indexOf(t.id);if(i>=0)S.multi.splice(i,1);else S.multi.push(t.id);render()}});
ctxAction({id:'box.comment',group:'b',label:'Comments',when:function(t){return isBox(t)||t.kind==='group'},run:function(t){var n=t.kind==='item'?nameCode(itemById(t.id)):'note';modal('Comments',commentsUI(t.id,n))}});
ctxAction({id:'box.hide',group:'b',label:function(t){return S.multi.length>1&&S.multi.indexOf(t.id)>=0?'Hide '+S.multi.length+' for me':'Hide for me'},when:isBox,run:function(t){var c=ctxBoardC(t),ids=S.multi.length>1&&S.multi.indexOf(t.id)>=0?S.multi.slice():[t.id];S.multi=[];return saveBview(c,{hidden:bHiddenList(c).concat(ids)}).then(function(){toastUndo('Hidden '+ids.length+' from your view.',function(){return saveBview(c,{hidden:bHiddenList(c).filter(function(i){return ids.indexOf(i)<0})})})})}});
ctxAction({id:'box.copy',group:'b',label:'Copy text',when:isBox,run:function(t){var o=t.kind==='item'?itemById(t.id):EL.find(function(e){return e.id===t.id});var txt=o?(o.name?nameCode(o):o.text):'';return navigator.clipboard?navigator.clipboard.writeText(txt).then(function(){toast('Copied.')}):Promise.resolve()}});
ctxAction({id:'note.del',group:'z',danger:true,label:'Delete note',when:function(t){return t.kind==='note'},run:function(t){var n=EL.find(function(e){return e.id===t.id});if(n)askConfirm('Delete note','Remove this note and its links from the canvas?','Delete',function(){return delNote(n)})}});
ctxAction({id:'group.edit',group:'a',label:'Edit group',when:function(t){return t.kind==='group'},run:function(t){var g=EL.find(function(e){return e.id===t.id});if(g)groupForm(g)}});
ctxAction({id:'link.edit',group:'a',label:'Edit label or split\u2026',when:function(t){return t.kind==='link'},run:function(t){edgeEdit(t.id,ctxBoardC(t))}});
ctxAction({id:'link.del',group:'z',danger:true,label:'Delete link',when:function(t){return t.kind==='link'},run:function(t){return del('boardels',t.id).then(function(){bev('You removed a link between two boxes')})}});
ctxAction({id:'board.note',group:'a',label:'Add note here',when:function(t){return t.kind==='board'},run:function(t){var p=svgPt(t.svg,{clientX:t.x,clientY:t.y});noteForm(null,Math.round(p.x-TW/2),Math.round(p.y-20),ctxBoardC(t))}});
ctxAction({id:'board.all',group:'a',label:'Pick everything',when:function(t){return t.kind==='board'},run:function(t){var c=ctxBoardC(t);S.multi=boardBoxes(c).filter(function(b){return !bHidden(c,b.o.id)}).map(function(b){return b.o.id});render()}});
ctxAction({id:'board.fit',group:'b',label:function(){return S.fit?'Actual size':'Fit to screen'},when:function(t){return t.kind==='board'},run:function(){S.fit=!S.fit;render()}});
ctxAction({id:'board.show',group:'b',label:function(t){return 'Show '+bHiddenList(ctxBoardC(t)).length+' hidden'},when:function(t){return t.kind==='board'&&bHiddenList(ctxBoardC(t)).length>0},run:function(t){return saveBview(ctxBoardC(t),{hidden:[]})}});
ctxAction({id:'cn.focus',group:'a',label:'Focus',when:function(t){return t.kind==='container'&&t.page},run:function(t){if(S.page!==t.page){S.page=t.page;S.view='pages'}focusOn(t.id)}});
ctxAction({id:'cn.fold',group:'a',label:function(t){return pCollapsed(t.page,t.id)?'Expand':'Collapse'},when:function(t){return t.kind==='container'&&t.page},run:function(t){return savePview(t.page,{collapsed:toggleIn(pview(t.page).collapsed,t.id)})}});
ctxAction({id:'cn.hide',group:'a',label:'Hide for me',when:function(t){return t.kind==='container'&&t.page},run:function(t){return savePview(t.page,{hidden:toggleIn(pview(t.page).hidden,t.id)})}});
ctxAction({id:'cn.export',group:'b',label:'Export\u2026',when:function(t){return t.kind==='container'},run:function(t){exportDialog({kind:'container',id:t.id})}});
ctxAction({id:'cn.comments',group:'b',label:'Comments',when:function(t){return t.kind==='container'},run:function(t){var c=cById(t.id);if(c)modal(c.name,commentsUI(c.id,'section "'+c.name+'"'))}});
ctxAction({id:'view.open',group:'a',label:'Open',when:function(t){return t.kind==='view'},run:function(t){location.hash=t.id}});
ctxAction({id:'view.copy',group:'a',label:'Copy link to here',when:function(t){return t.kind==='view'&&navigator.clipboard},run:function(t){return navigator.clipboard.writeText(location.href.split('#')[0]+'#'+t.id).then(function(){toast('Link copied.')})}});
