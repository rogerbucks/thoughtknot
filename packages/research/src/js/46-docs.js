/* ---------- the app's own docs: spec, to-do list, developer notes (stream I) ----------
   build.py embeds SPEC.md, spec/*.md, BACKLOG.md and DEVELOPING.md as script#app-docs,
   so what the app shows is exactly what GitHub holds for this version. Read-only. */
var APP_DOCS=(function(){var e=document.getElementById('app-docs');try{return e?JSON.parse(e.textContent):[]}catch(x){return []}})();
var DOC_TITLES={'SPEC.md':'Spec index','REQUIREMENTS.md':'Requirements','BACKLOG.md':'To-do list','DEVELOPING.md':'Developer notes'};
function docTitle(d){if(DOC_TITLES[d.path])return DOC_TITLES[d.path];var m=/^#\s+(.+)$/m.exec(d.text);return m?m[1]:d.path}
function docByPath(p){return APP_DOCS.find(function(d){return d.path===p})}
/* resolve a relative .md link against the doc it appears in */
function docResolve(from,href){var base=from.split('/').slice(0,-1),parts=href.split('#')[0].split('/');parts.forEach(function(x){if(x==='..')base.pop();else if(x&&x!=='.')base.push(x)});return base.join('/')}
function docInline(t,from){var parts=[],re=/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g,last=0,m;
 while((m=re.exec(t))){if(m.index>last)parts.push(t.slice(last,m.index));var x=m[0];
  if(x[0]==='*')parts.push(h('b',{text:x.slice(2,-2)}));
  else if(x[0]==='`')parts.push(h('code',{text:x.slice(1,-1)}));
  else{var lm=/^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(x),label=lm[1],href=lm[2];
   if(/^https:\/\//.test(href))parts.push(h('a',{href:href,target:'_blank',rel:'noopener',text:label}));
   else if(/\.md(#.*)?$/.test(href)){var tgt=docResolve(from,href);parts.push(docByPath(tgt)?h('a',{href:'#docs',text:label,onclick:function(e){e.preventDefault();S.doc=tgt;draw()}}):h('span',{text:label}))}
   else parts.push(h('span',{text:label}))}
  last=m.index+x.length}
 if(last<t.length)parts.push(t.slice(last));return parts}
function docCells(l){return l.trim().replace(/^\|/,'').replace(/\|$/,'').replace(/\\\|/g,'\u0000').split('|').map(function(c){return c.trim().replace(/\u0000/g,'|')})}
/* small Markdown subset used by the repo docs: headings, paragraphs, lists, tables, fenced code */
function docRender(d,q){var out=[],lines=d.text.split('\n'),i=0,list=null,kind='';
 if(lines[0]==='---'){i=1;while(i<lines.length&&lines[i]!=='---')i++;i++}
 for(;i<lines.length;i++){var l=lines[i],hm=/^(#{1,4})\s+(.*)$/.exec(l),b=/^\s*[-*] (.*)$/.exec(l),n=/^\s*(\d+)\. (.*)$/.exec(l);
  if(/^```/.test(l)){var code=[];i++;while(i<lines.length&&!/^```/.test(lines[i]))code.push(lines[i++]);out.push(h('pre',{class:'small'},h('code',{text:code.join('\n')})));list=null;continue}
  if(/^\|/.test(l)&&i+1<lines.length&&/^\|\s*:?-{3}/.test(lines[i+1])){var head=docCells(l),rows=[];i+=2;while(i<lines.length&&/^\|/.test(lines[i]))rows.push(docCells(lines[i++]));i--;
   out.push(tbl(head,rows.filter(function(r){return !q||r.join(' ').toLowerCase().indexOf(q)>=0}).map(function(r){return h('tr',null,r.map(function(c){return h('td',null,docInline(c,d.path))}))})));list=null;continue}
  if(hm){list=null;out.push(h('h'+Math.min(6,hm[1].length+1),{class:'doch'},docInline(hm[2],d.path)));continue}
  if(b||n){var k=b?'ul':'ol';if(!list||kind!==k){list=h(k,null);kind=k;out.push(list)}list.append(h('li',null,docInline(b?b[1]:n[2],d.path)));continue}
  list=null;if(l.trim())out.push(h('p',null,docInline(l,d.path)))}
 return out}
function docText(d){return (d.path+' '+d.text).toLowerCase()}
regView('docs',{label:'App docs',place:'app',rank:10});
VIEWS.docs=function(){
 var q=(S.docq||'').trim().toLowerCase(),root=h('div',{class:'stack'});
 if(!APP_DOCS.length){root.append(sec('App docs',h('p',{class:'empty',text:'This build carries no docs.'})));return root}
 var cur=docByPath(S.doc)||APP_DOCS[0],hits=APP_DOCS.filter(function(d){return !q||docText(d).indexOf(q)>=0});
 var inp=h('input',{type:'search',placeholder:'Find in the app docs',value:S.docq||'','aria-label':'Find in the app docs'});
 inp.addEventListener('input',function(){S.docq=inp.value;draw();var x=$('#view input[type=search]');if(x){x.focus();x.setSelectionRange(x.value.length,x.value.length)}});
 var list=h('ul',{class:'doclist'},hits.map(function(d){return h('li',null,h('a',{href:'#docs','aria-current':d===cur?'page':null,class:d===cur?'here':null,text:docTitle(d),onclick:function(e){e.preventDefault();S.doc=d.path;draw()}}),h('span',{class:'small mute',text:' '+d.path}))}));
 root.append(sec('App docs',h('p',{class:'sowhat',text:'ThoughtKnot\u2019s own spec, to-do list and developer notes, exactly as GitHub holds them for this version. Read-only: changes go through GitHub.'}),inp,hits.length?list:h('p',{class:'empty',text:'No doc mentions that.'})));
 root.append(sec(docTitle(cur),h('p',{class:'small mute',text:cur.path}),h('div',{class:'doc'},docRender(cur,q&&docText(cur).indexOf(q)>=0?q:''))));
 return root};
