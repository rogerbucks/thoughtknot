/* ---------- notes formatted beyond the board (spec/16) ----------
   The note dialog edits with the same surface as the board, behind the form's own textarea, so saving,
   Cancel and comments work as before. Table and list views show a note's Markdown formatted, and the
   page outline shows its first line as plain text. Everything is built by 76-markdown, never from HTML. */
var MDV_CSS=(function(){var x=['p{margin:0 0 4px}','p:last-child{margin-bottom:0}','h1,.md h2,.md h3,.md h4,.md h5,.md h6{font-size:14px;margin:0 0 4px}',
 'ul,.md ol{margin:0 0 4px;padding-left:18px}','blockquote{margin:0 0 4px;padding-left:8px;border-left:3px solid var(--line);color:var(--mute)}',
 'code{font:12px var(--mono);background:var(--neu);padding:0 3px;border-radius:3px}','pre{background:var(--neu);padding:4px 6px;border-radius:5px;margin:0 0 4px;white-space:pre-wrap}',
 'table{border-collapse:collapse;font-size:12px;margin:0 0 4px}','th,.md td{border:1px solid var(--line);padding:1px 5px}','th{background:var(--neu)}','a{color:var(--accent);text-decoration:underline}'];
 return x.map(function(r){return '.md '+r}).join('')+'.md{display:inline-block;vertical-align:top;max-width:100%}li>.md{display:inline-block}'+
 '.rich-dlg{border:1px solid var(--line);border-radius:8px;padding:4px 6px;background:var(--panel)}.rich-dlg .inl.rich{min-height:110px;max-height:50vh;font-size:14px;line-height:1.45}'+
 '.inl.rich:empty::before{content:attr(data-ph);color:var(--mute)}'})();
(function(){var st=document.createElement('style');st.textContent=MDV_CSS;document.head.appendChild(st)})();
function mdView(text){var d=h('div',{class:'md'});d.append(mdDom(text));return d}
function mdRowSel(id){return '[data-row="'+(window.CSS&&CSS.escape?CSS.escape(String(id)):String(id).replace(/["\\]/g,''))+'"]'}
/* ---------- the note dialog ---------- */
var _richNoteForm=noteForm;
noteForm=function(){var out=_richNoteForm.apply(this,arguments),ta=dlg.querySelector('textarea#f_text');if(!ta||!ta.form)return out;
 var orig=ta.value,R=richSurface(orig,'Note',{input:sync,key:function(e){if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();sync();ta.form.requestSubmit();return true}}});
 /* an untouched note keeps its text exactly, even when its Markdown was written another way */
 function sync(){var v=R.md();ta.value=v===R.base.trim()?orig:v}
 if(ta.placeholder)R.ed.setAttribute('data-ph',ta.placeholder);
 R.wrap.classList.add('rich-dlg');ta.hidden=true;ta.after(R.wrap);
 var lb=ta.form.querySelector('label[for="f_text"]');if(lb){lb.removeAttribute('for');lb.id='f_text_lb';R.ed.setAttribute('aria-labelledby','f_text_lb');lb.addEventListener('click',function(){R.ed.focus()})}
 R.ed.focus();return out};
/* ---------- table and list views ---------- */
var _richTableView=tableView;
tableView=function(c,its,ns){var out=_richTableView.apply(this,arguments);
 (ns||[]).forEach(function(n){if(n.type!=='note')return;var tr=out.querySelector('tr'+mdRowSel(n.id));if(tr&&tr.cells[1])tr.cells[1].replaceChildren(mdView(n.text))});return out};
var _richListView=listView;
listView=function(c,its,ns){var out=_richListView.apply(this,arguments);
 (ns||[]).forEach(function(n){if(n.type!=='note')return;var li=out.querySelector('li'+mdRowSel(n.id));if(!li)return;
  [].some.call(li.childNodes,function(x){if(x.nodeType===3&&x.nodeValue.indexOf('Note: ')===0){x.replaceWith(document.createTextNode('Note: '),mdView(n.text));return true}})});return out};
/* ---------- page outline: a note's first line, without Markdown marks ---------- */
if(typeof noteText==='function'){var _richNoteText=noteText;noteText=function(n){return _richNoteText.call(this,Object.assign({},n,{text:mdPlain(n&&n.text)}))}}
