/* ---------- WYSIWYG inline editing of notes (spec/16) ----------
   Double-click a note: its Markdown shows formatted, headings, lists, tables and links included,
   and is edited in place. Saving turns the edited page back into Markdown (76-markdown).
   Pasted HTML is never used: a paste is read as Markdown text. Item names and group labels keep the plain field. */
var RICH_CSS='.rich-wrap{display:flex;flex-direction:column;height:100%;box-sizing:border-box}'+
 '.rich-bar{display:flex;flex-wrap:wrap;gap:2px;padding:2px 0 4px;border-bottom:1px solid var(--line)}'+
 '.rich-bar button{font:600 11px/1 var(--body);min-width:22px;height:22px;padding:0 5px;border:1px solid var(--line);border-radius:5px;background:var(--panel);color:var(--ink);cursor:pointer}'+
 '.rich-bar button:hover,.rich-bar button:focus-visible{border-color:var(--accent)}.rich-bar .sep{width:6px}'+
 '.inl.rich{flex:1;overflow:auto;white-space:normal;word-wrap:break-word;cursor:text}'+
 '.inl.rich p,.md p{margin:0 0 6px}.inl.rich h1,.inl.rich h2,.inl.rich h3,.inl.rich h4,.inl.rich h5,.inl.rich h6{margin:4px 0 6px;line-height:1.25}'+
 '.inl.rich h1{font-size:18px}.inl.rich h2{font-size:16px}.inl.rich h3{font-size:14px}.inl.rich h4,.inl.rich h5,.inl.rich h6{font-size:13px}'+
 '.inl.rich ul,.inl.rich ol{margin:0 0 6px;padding-left:20px}.inl.rich blockquote{margin:0 0 6px;padding-left:8px;border-left:3px solid var(--line);color:var(--mute)}'+
 '.inl.rich code{font:12px var(--mono);background:var(--neu);padding:0 3px;border-radius:3px}.inl.rich pre{background:var(--neu);padding:6px;border-radius:5px;margin:0 0 6px;white-space:pre-wrap}'+
 '.inl.rich pre code{background:none;padding:0}.inl.rich a{color:var(--accent);text-decoration:underline}'+
 '.inl.rich table{border-collapse:collapse;margin:0 0 6px;font-size:12px}.inl.rich th,.inl.rich td{border:1px solid var(--line);padding:2px 6px;min-width:30px;vertical-align:top}.inl.rich th{background:var(--neu)}';
(function(){var st=document.createElement('style');st.textContent=RICH_CSS;document.head.appendChild(st)})();
/* board notes draw their Markdown as plain lines: no ** or # marks, bullets and table rows kept readable */
var _richNoteG=noteG;
noteG=function(b,cls){if(!b||!b.o||typeof b.o.text!=='string')return _richNoteG.apply(this,arguments);
 var bare_=noMarks(b.o.text),md=/[*_`#>|[\]~\-+]|==|^\s*\d+[.)] /m.test(bare_);
 if(!md&&bare_===b.o.text)return _richNoteG.apply(this,arguments);
 var a=[].slice.call(arguments);a[0]=Object.assign({},b,{o:Object.assign({},b.o,{text:md?mdPlain(b.o.text):bare_})});return _richNoteG.apply(this,a)};
/* ---------- editing helpers ---------- */
function richCell(ed){var sel=window.getSelection(),n=sel&&sel.anchorNode;if(!n)return null;var el=n.nodeType===1?n:n.parentNode,c=el&&el.closest&&el.closest('td,th');return c&&ed.contains(c)?c:null}
function richCaret(el,end){var r=document.createRange(),sel=window.getSelection();r.selectNodeContents(el);r.collapse(!end);sel.removeAllRanges();sel.addRange(r)}
function richTable(ed){var t=mdDom('| Column 1 | Column 2 |\n| --- | --- |\n|  |  |').firstChild,sel=window.getSelection(),blk=null;
 if(sel&&sel.rangeCount&&ed.contains(sel.anchorNode)){blk=sel.anchorNode.nodeType===1?sel.anchorNode:sel.anchorNode.parentNode;while(blk&&blk.parentNode!==ed)blk=blk.parentNode}
 if(blk&&blk!==ed)blk.after(t);else ed.append(t);var p=document.createElement('p');p.append(document.createElement('br'));t.after(p);richCaret(t.querySelector('th'),false);return t}
function richRow(ed,dir){var c=richCell(ed);if(!c)return;var tr=c.parentNode,tb=tr.closest('table');
 if(dir<0){var body=tb.tBodies[0];if(tr.parentNode.tagName==='THEAD'||!body)return;if(body.rows.length+1<=1)return;var nx=tr.nextElementSibling||tr.previousElementSibling||tb.tHead.rows[0];tr.remove();richCaret(nx.cells[0],false);return}
 var nr=document.createElement('tr');for(var k=0;k<tr.cells.length;k++)nr.append(document.createElement('td'));
 if(tr.parentNode.tagName==='THEAD'){var b2=tb.tBodies[0]||tb.appendChild(document.createElement('tbody'));b2.prepend(nr)}else tr.after(nr);richCaret(nr.cells[c.cellIndex]||nr.cells[0],false)}
function richCol(ed,dir){var c=richCell(ed);if(!c)return;var tb=c.closest('table'),i=c.cellIndex,rows=[].slice.call(tb.rows);
 if(dir<0){if(rows[0].cells.length<=1)return;rows.forEach(function(r){if(r.cells[i])r.cells[i].remove()});richCaret(rows[0].cells[Math.max(0,i-1)],false);return}
 rows.forEach(function(r,k){var n=document.createElement(k===0&&r.parentNode.tagName==='THEAD'?'th':'td');if(r.cells[i])r.cells[i].after(n);else r.append(n)});richCaret(rows[0].cells[i+1],false)}
function richLink(ed){var sel=window.getSelection();if(!sel||!sel.rangeCount||!ed.contains(sel.anchorNode))return;var range=sel.getRangeAt(0),txt=sel.toString();
 /* no browser dialogs while editing: a selected address links itself, otherwise a small field asks for one */
 var url=mdSafeUrl(txt);
 if(!url){var box=document.createElement('input');box.className='rich-url';box.placeholder='https://';box.setAttribute('aria-label','Link address');
  var bar=ed.parentNode.querySelector('.rich-bar');bar.append(box);box.focus();
  box.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();e.stopPropagation();var v=mdSafeUrl(box.value);box.remove();ed.focus();sel.removeAllRanges();sel.addRange(range);
   if(e.key==='Enter'){if(v)richWrapLink(range,v,txt);else toast('Links need an https, http or mailto address.')}}});return}
 richWrapLink(range,url,txt)}
function richWrapLink(range,url,txt){var a=document.createElement('a');a.setAttribute('data-href',url);a.title=url;
 if(range.collapsed){a.textContent=txt||url;range.insertNode(a)}else{a.append(range.extractContents());range.insertNode(a)}}
/* Markdown typed at the start of a line becomes formatting as you type */
function richShortcut(ed){var sel=window.getSelection();if(!sel||!sel.isCollapsed)return false;var n=sel.anchorNode;if(!n||n.nodeType!==3)return false;
 var off=sel.anchorOffset,t=n.nodeValue.slice(0,off),m,blk=n.parentNode;
 var cmd=(m=/^(#{1,6})$/.exec(t))?['formatBlock','h'+m[1].length]:/^[-*+]$/.test(t)?['insertUnorderedList']:/^1[.)]$/.test(t)?['insertOrderedList']:t==='>'?['formatBlock','blockquote']:null;
 if(!cmd)return false;
 /* text typed straight into an empty editor has no paragraph yet: give it one */
 if(blk===ed&&(!n.previousSibling||n.previousSibling.nodeName==='BR')){blk=document.createElement('p');ed.insertBefore(blk,n);blk.append(n)}
 if(!blk||blk===ed||blk.closest('li,td,th,pre')||blk.firstChild!==n)return false;
 n.nodeValue=n.nodeValue.slice(off);if(!n.nodeValue)blk.insertBefore(document.createElement('br'),n);richCaret(n.nodeValue?n:blk,false);document.execCommand(cmd[0],false,cmd[1]);return true}
function richTab(ed,e){var c=richCell(ed);if(!c)return false;e.preventDefault();var cells=[].slice.call(c.closest('table').querySelectorAll('th,td')),i=cells.indexOf(c)+(e.shiftKey?-1:1);
 if(i>=cells.length){richRow(ed,1);var tr=c.closest('table').rows;richCaret(tr[tr.length-1].cells[0],false);return true}if(i>=0)richCaret(cells[i],false);return true}
function richBar(ed){var b=function(label,title,fn){return h('button',{type:'button',title:title,'aria-label':title,text:label,onmousedown:function(e){e.preventDefault()},onclick:function(e){e.preventDefault();ed.focus();fn();ed.dispatchEvent(new Event('input'))}})};
 var ex=function(c,v){return function(){document.execCommand(c,false,v)}},sep=function(){return h('span',{class:'sep'})};
 return h('div',{class:'rich-bar',role:'toolbar','aria-label':'Formatting'},b('B','Bold (Ctrl+B)',ex('bold')),b('I','Italic (Ctrl+I)',ex('italic')),b('S','Strikethrough',ex('strikeThrough')),
  b('</>','Code',function(){var s=window.getSelection();if(!s.rangeCount||s.isCollapsed)return;var r=s.getRangeAt(0),c=document.createElement('code');c.textContent=r.toString();r.deleteContents();r.insertNode(c)}),
  b('\u{1F517}','Link (Ctrl+K)',function(){richLink(ed)}),sep(),b('H','Heading',ex('formatBlock','h3')),b('\u00b6','Paragraph',ex('formatBlock','p')),
  b('\u2022','Bulleted list',ex('insertUnorderedList')),b('1.','Numbered list',ex('insertOrderedList')),b('\u201d','Quote',ex('formatBlock','blockquote')),sep(),
  b('\u25a6','Insert table',function(){richTable(ed)}),b('+Row','Add a row below (Tab in the last cell)',function(){richRow(ed,1)}),b('+Col','Add a column to the right',function(){richCol(ed,1)}),
  b('\u2212Row','Delete this row',function(){richRow(ed,-1)}),b('\u2212Col','Delete this column',function(){richCol(ed,-1)}))}
/* ---------- the editing surface: toolbar, keys, paste. o.key(e) may take a key first; o.input runs after each change ---------- */
function richSurface(val,label,o){o=o||{};
 var ed=h('div',{class:'inl rich',contenteditable:'true',role:'textbox','aria-multiline':'true','aria-label':label,spellcheck:'true'});
 ed.append(mdDom(val));var base=domMd(ed),wrap=h('div',{class:'rich-wrap'},richBar(ed),ed),changed=function(){if(o.input)o.input()};
 try{document.execCommand('defaultParagraphSeparator',false,'p')}catch(e){}
 ed.addEventListener('input',changed);
 ed.addEventListener('keydown',function(e){var k=e.key,mod=e.metaKey||e.ctrlKey;e.stopPropagation();/* board keys (arrows, Enter, Delete) must not act while typing */
  if(o.key&&o.key(e))return;
  if(k==='Tab'&&richTab(ed,e))return;
  if(k===' '&&!mod&&richShortcut(ed)){e.preventDefault();return}
  if(mod&&!e.shiftKey&&!e.altKey){var c2={b:'bold',i:'italic'}[k.toLowerCase()];if(c2){e.preventDefault();document.execCommand(c2);changed();return}if(k.toLowerCase()==='k'){e.preventDefault();richLink(ed)}}});
 ed.addEventListener('paste',function(e){var t=e.clipboardData&&e.clipboardData.getData('text/plain');e.preventDefault();if(!t)return;var sel=window.getSelection();if(!sel.rangeCount)return;var r=sel.getRangeAt(0);r.deleteContents();
  var f=/\n/.test(t)||mdIsBlockStart(t,null)?mdDom(t):(function(){var x=document.createDocumentFragment();mdInline(t).forEach(function(n){x.append(n)});return x})(),last=f.lastChild;r.insertNode(f);if(last){var r2=document.createRange();r2.setStartAfter(last);r2.collapse(true);sel.removeAllRanges();sel.addRange(r2)}changed()});
 ed.addEventListener('drop',function(e){e.preventDefault()});
 ed.addEventListener('click',function(e){if(e.target.closest('a'))e.preventDefault()});
 return {ed:ed,wrap:wrap,base:base,md:function(){return domMd(ed).trim()}}}
/* ---------- the editor on the board ---------- */
var _richInlineEdit=inlineEdit;
inlineEdit=function(svg,id,c){var b=boxOf(id,c),g=svg&&svg.querySelector('.drag[data-id="'+id+'"]');if(!b||!g||b.kind!=='note')return _richInlineEdit.apply(this,arguments);
 var val=String(b.o.text||''),w=Math.max(b.w,320),hh=Math.max(b.h,noteContentH(Object.assign({},b.o,{w:w}))+76,170);
 S.dragging=true;S.sel=id;g.parentNode.append(g);g.classList.add('editing');var rect=g.querySelector('rect');rect.setAttribute('width',w);rect.setAttribute('height',hh);
 g.querySelectorAll('text,.rsz').forEach(function(t){t.style.display='none'});
 var done=false,fo=s('foreignObject',{x:6,y:6,width:w-12,height:hh-12}),R=richSurface(val,'Edit note',{input:grow,key:function(e){var mod=e.metaKey||e.ctrlKey;
  /* Escape puts the editor away and keeps the words, like a click elsewhere; Undo takes them back */
  if(e.key==='Escape'){e.preventDefault();finish(true);return true}if(e.key==='Enter'&&mod){e.preventDefault();finish(true);return true}}}),ed=R.ed,wrap=R.wrap;
 /* S.noteTools (the interface) puts its own tools above the formatting buttons */
 var tools=S.noteTools&&S.noteTools(id,R);if(tools)wrap.prepend(tools);
 fo.append(wrap);g.append(fo);
 function grow(){var need=wrap.scrollHeight-ed.clientHeight+ed.scrollHeight+12;if(need>hh){hh=Math.min(need,900);rect.setAttribute('height',hh);fo.setAttribute('height',hh-12)}}
 /* S.endEdit saves and closes the open editor; S.edited (the interface) may take over what happens to the words */
 S.endEdit=function(){finish(true)};
 function finish(keep){if(done)return;done=true;S.endEdit=null;var v=R.md();S.dragging=false;fo.remove();
  if(S.edited&&S.edited(id,keep&&v!==R.base.trim()?v:'',b.o))return;
  if(!keep||!v||v===R.base.trim()){render();return}
  patch('boardels',id,{text:v}).then(function(){bev('You edited a note: "'+trunc(v,140)+'" (note '+id+')')}).catch(handleErr).then(render)}
 wrap.addEventListener('focusout',function(){setTimeout(function(){if(!wrap.contains(document.activeElement))finish(true)},0)});
 wrap.addEventListener('pointerdown',function(e){e.stopPropagation()});
 ed.focus();var sel=window.getSelection(),r=document.createRange();r.selectNodeContents(ed);sel.removeAllRanges();sel.addRange(r);grow()};
