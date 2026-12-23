/* ---------- board notes (spec/23) ----------
   A board becomes one Markdown note. It has front matter with its classification, then one gql BOARD block per board.
   Each item sits at its own place and size. ThoughtKnot's MCP App draws that block in Claude chat (its board tool).
   The Obsidian vault sync writes the same note. Nothing is saved in the app.
   Nothing leaves the device except the file the person saves.
   - Items are Cards, notes are Stickies, groups are Frames. Relationships and links are CONNECTS with their label.
   - Each card says its trust status in words, so nothing reads as official unless it is.
   - Obsidian items the owner has not cleared (82's vpHeld) are left out, with anything tied to them.
     The vault sync keeps them with keepHeld, as they came from that vault. The note says how many were left out. */
var BN_CLASS=/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/;
var BN_ESC={'\\':'\\\\',"'":"\\'",'\n':'\\n','\t':'\\t','\r':'\\r','\b':'\\b','\f':'\\f'};
/** A text quoted as the graph library writes it; other control characters are dropped. */
function bnQ(s){return "'"+Array.from(String(s==null?'':s)).map(function(c){return BN_ESC[c]||(/[\u0000-\u001f\u007f]/.test(c)?'':c)}).join('')+"'"}
/** A name the notation reads: letters, digits and _, starting with a letter. */
function bnName(s,fb){var n=String(s||'').replace(/[^A-Za-z0-9_]+/g,'_').replace(/^_+|_+$/g,'').slice(0,40);return /^[A-Za-z]/.test(n)?n:(fb||'board')+(n?'_'+n:'')}
function bnHeld(i,keep){if(keep||!i)return false;if(typeof vpHeld==='function')return !!vpHeld(i);return !!(i.obsidian||(i.ext&&/^obsidian:/i.test(String(i.ext.ref||''))))}
/** The boards a scope covers: the workspace's (main and every board container), a page's, or one container's. */
function bnScopeCs(scope){scope=scope||{kind:'workspace'};
 if(scope.kind==='container'){var c=cById(scope.id);return c&&c.kind==='board'?[c]:[]}
 if(scope.kind==='page'){var pg=PG.find(function(p){return p.id===scope.id});return ((pg&&pg.containers)||[]).map(cById).filter(function(c){return c&&c.kind==='board'})}
 return allCs().filter(function(c){return c.kind==='board'})}
/** Each board in the scope as plain data: items, notes, groups and connectors, with places. Writes nothing. */
function bnBoards(scope,opts){opts=opts||{};var left=0;
 var boards=bnScopeCs(scope).map(function(cn){var c={cid:cn.id,filter:cn.filter||{}},ids={},n=0,out={name:cn.name||'Canvas',items:[],connectors:[]},taken=[];
  var add=function(o,kind,box,text,style,more){var id=(kind==='Card'?'i':kind==='Sticky'?'n':'g')+(++n);ids[o.id]=id;
   out.items.push({id:id,kind:kind,x:Math.round(box.x),y:Math.round(box.y),w:Math.round(box.w),h:Math.round(box.h),text:text,style:style,more:more||{}})};
  itemsIn(c).forEach(function(it){if(bnHeld(it,opts.keepHeld)){left++;return}
   var l=layOf(it.id,c)||S.tmpPos[lkey(it.id,c)],z=itemSize(l);if(!l){l=freeSlot(taken,null)}
   var b={x:l.x,y:l.y,w:z.w,h:z.h};taken.push(b);var st=it.status||'not checked';
   add(it,'Card',b,it.name+'\n'+(it.kind||'item')+' \u00b7 '+st,{'official':'green','my link':'blue'}[st]||'orange',{status:st})});
  EL.forEach(function(e){if(!noteOn(e,c))return;var at=boxOf(e.id,c);
   if((e.itemIds||[]).concat(e.itemId?[e.itemId]:[]).some(function(x){return bnHeld(itemById(x),opts.keepHeld)})){left++;return}
   add(e,'Sticky',{x:at.x||0,y:at.y||0,w:noteW(e),h:noteBoxH(e)},trunc(str(e.text),600),e.by==='claude'?'cyan':undefined,e.by==='claude'?{by:'claude'}:{})});
  groupsIn(c).forEach(function(g){var gb=groupBox(g,c);if(gb)add(g,'Frame',gb,g.name||g.label||'Group')});
  /* an arrow shows wherever both ends show, so two copies of one arrow (a copied board) are written once */
  var said={},link=function(f,t,label){var k=f+'|'+t+'|'+(label||'');if(ids[f]&&ids[t]&&!said[k]){said[k]=1;out.connectors.push({from:ids[f],to:ids[t],label:label||''})}};
  R.forEach(function(r){link(r.from,r.to,relLabel(r)+(r.status==='official'?'':' (not checked)'))});
  EL.forEach(function(e){if(e.type==='link')link(e.from,e.to,e.label)});
  return out});
 return {boards:boards,left:left}}
/** One board as its gql block, in the board's fixed form. */
function bnBlock(b,used){var nm=bnName(b.name,'board');while(used[nm])nm+='_';used[nm]=1;
 var lines=b.items.map(function(i){var p=['x: '+i.x,'y: '+i.y,'w: '+i.w,'h: '+i.h,'text: '+bnQ(i.text)];if(i.style)p.push('style: '+bnQ(i.style));
   Object.keys(i.more).forEach(function(k){p.push(k+': '+bnQ(i.more[k]))});return '('+i.id+':'+i.kind+' {'+p.join(', ')+'})'})
  .concat(b.connectors.map(function(c){return '('+c.from+')-[:CONNECTS'+(c.label?' {label: '+bnQ(c.label)+'}':'')+']->('+c.to+')'}));
 return ['```gql','// graph: '+nm+' \u00b7 BOARD'].concat(lines.map(function(l,k){return k<lines.length-1?l+',':l})).concat(['```']).join('\n')}
/** The note: front matter, a heading, and a block per board. A classification that is not one plain label is left out. */
function bnText(got,opts){opts=opts||{};var cls=String(opts.classification||'').trim(),used={};
 var fm=['---'];if(BN_CLASS.test(cls))fm.push('classification: '+cls);fm.push('tk-workspace: '+JSON.stringify(String(T.name||'')),'tk-made: '+new Date(now()).toISOString().slice(0,10),'---');
 var body=['# '+String(T.name||'Canvas').replace(/[\r\n]+/g,' ')];
 if(got.left)body.push('','Left out: '+got.left+' Obsidian '+(got.left===1?'record':'records')+' not yet cleared for sharing.');
 got.boards.forEach(function(b){body.push('','## '+String(b.name).replace(/[\r\n]+/g,' '),'',bnBlock(b,used))});
 if(!got.boards.length)body.push('','No canvas here.');
 return fm.concat(body).join('\n')+'\n'}
function bnSave(scope){var cls=$('#bnClass')?$('#bnClass').value.trim():'';
 if(cls&&!BN_CLASS.test(cls)){toast('A classification is one plain label, such as Internal.');return}
 try{localStorage.setItem('rb.bnClass',cls)}catch(e){}
 var data=bnText(bnBoards(scope),{classification:cls}),name=xName(scope)+' board',C=window.claude;
 return (C&&C.use?C.use('downloads'):Promise.resolve(null)).then(function(D){if(!D){xCopyBox(data,'Copy this into a note in your ThoughtKnot folder.');return}
  return D.save({filename:name+'.md',data:data}).then(function(r){toast(r&&r.status==='delivered'?'Sent.':'Saved '+name+'.md.')},function(e){if(e&&e.code==='declined')return;xCopyBox(data,'The file could not be saved. Copy this into a note in your ThoughtKnot folder.')})})}
/* Export gains a row, through the send row 41 adds (kept with orig.apply). */
(function(){var orig=typeof sendRow==='function'?sendRow:function(){return null};
 sendRow=function(scope){var r=orig.apply(this,arguments);if(!bnScopeCs(scope).length)return r;var last='';try{last=localStorage.getItem('rb.bnClass')||''}catch(e){}
  var inp=h('input',{id:'bnClass',type:'text',placeholder:'Classification, e.g. Internal','aria-label':'Classification for the canvas note',value:last,style:'max-width:220px'});
  return h('div',null,r,h('div',{class:'row',style:'margin-top:8px'},h('button',{class:'btn',type:'button',text:'Canvas note for Claude chat (.md)',onclick:function(){Promise.resolve().then(function(){return bnSave(scope)}).catch(handleErr)}}),inp),
   h('p',{class:'small mute',text:'Save it in your ThoughtKnot folder, then ask Claude to show the canvas. The classification decides whether Claude may read it.'}))}})();
