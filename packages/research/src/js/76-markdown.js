/* ---------- Markdown to safe DOM and back (spec/16) ----------
   Markdown stays the stored format. mdDom builds nodes with createElement and textContent only,
   so text from data can never become markup.
   A link keeps its address in data-href, never href: these elements are for editing and are not followed. domMd turns an edited DOM back into Markdown,
   dropping every tag and attribute it does not know. A single newline is a line break, as in GitHub comments. */
var MD_SAFE_URL=/^(https?:\/\/|mailto:)[^\s<>"']+$/i;
function mdSafeUrl(u){u=String(u||'').trim();return MD_SAFE_URL.test(u)?u:''}
function mdEl(tag,kids,attrs){var e=document.createElement(tag);if(attrs)Object.keys(attrs).forEach(function(k){if(attrs[k]!=null)e.setAttribute(k,attrs[k])});
 (kids||[]).forEach(function(k){if(k!=null)e.append(k)});return e}
/* ---------- inline: escapes, code, strong, em, strike, links, bare URLs ---------- */
var MD_PUNCT='\\`*_{}[]()#+-.!|~>=';
function mdInline(t){var out=[],buf='',i=0;t=String(t||'');
 function flush(){if(buf){out.push(document.createTextNode(buf));buf=''}}
 function closeAt(mark,from){var j=t.indexOf(mark,from);while(j>0&&t[j-1]==='\\')j=t.indexOf(mark,j+1);return j}
 while(i<t.length){var c=t[i],r=t.slice(i),m;
  if(c==='\\'&&i+1<t.length&&MD_PUNCT.indexOf(t[i+1])>=0){buf+=t[i+1];i+=2;continue}
  if(c==='\n'){flush();out.push(mdEl('br'));i++;continue}
  if(c==='`'&&(m=/^(`+)([^]*?[^`])\1(?!`)/.exec(r))){flush();out.push(mdEl('code',[m[2].replace(/^ (.*) $/,'$1')]));i+=m[0].length;continue}
  if((r.slice(0,2)==='**'||r.slice(0,2)==='~~')&&r.length>4&&!/\s/.test(r[2])){var mk=r.slice(0,2),j=closeAt(mk,i+3);
   if(j>0&&!/\s/.test(t[j-1])){flush();out.push(mdEl(mk==='**'?'strong':'del',mdInline(t.slice(i+2,j))));i=j+2;continue}}
  /* ==marked== as in Obsidian, never inside a word, so a comparison such as a==b stays as it is */
  if(r.slice(0,2)==='=='&&r.length>4&&!/[\s=]/.test(r[2])&&!/[A-Za-z0-9=]/.test(t[i-1]||'')){var e2=closeAt('==',i+3);
   if(e2>0&&!/\s/.test(t[e2-1])&&!/[A-Za-z0-9=]/.test(t[e2+2]||'')){flush();out.push(mdEl('mark',mdInline(t.slice(i+2,e2))));i=e2+2;continue}}
  if((c==='*'||(c==='_'&&!/[A-Za-z0-9]/.test(t[i-1]||'')))&&r.length>2&&!/[\s*_]/.test(r[1])){var k=i+1;
   while((k=closeAt(c,k+1))>0&&(/\s/.test(t[k-1])||t[k+1]===c||(c==='_'&&/[A-Za-z0-9]/.test(t[k+1]||''))));
   if(k>0){flush();out.push(mdEl('em',mdInline(t.slice(i+1,k))));i=k+1;continue}}
  if(c==='['&&(m=/^\[((?:\\.|[^\]\\])+)\]\(\s*([^\s()]+)\s*\)/.exec(r))){var u=mdSafeUrl(m[2]);flush();
   out.push(u?mdEl('a',mdInline(m[1]),{'data-href':u,title:u}):mdEl('span',mdInline(m[1])));i+=m[0].length;continue}
  if((c==='h'||c==='m')&&!/[A-Za-z0-9]/.test(t[i-1]||'')&&(m=/^(https?:\/\/|mailto:)[^\s<>"']*[^\s<>"'.,;:!?)]/i.exec(r))){flush();
   out.push(mdEl('a',[m[0]],{'data-href':m[0],title:m[0]}));i+=m[0].length;continue}
  buf+=c;i++}
 flush();return out}
/* ---------- blocks ---------- */
var MD_LI=/^( *)([-*+]|\d{1,9}[.)]) +(.*)$/,MD_DELIM=/^ *\|? *:?-+:? *(\| *:?-+:? *)*\|? *$/;
function mdCells(line){line=line.trim().replace(/^\|/,'').replace(/(^|[^\\])\|$/,'$1');var out=[],cur='';
 for(var i=0;i<line.length;i++){if(line[i]==='\\'&&line[i+1]==='|'){cur+='\\|';i++}else if(line[i]==='|'){out.push(cur.trim());cur=''}else cur+=line[i]}
 out.push(cur.trim());return out}
function mdIsBlockStart(l,next){return /^ {0,3}(#{1,6} |>|```)/.test(l)||MD_LI.test(l)||/^ {0,3}([-*_])( *\1){2,} *$/.test(l)||(l.indexOf('|')>=0&&next!=null&&MD_DELIM.test(next)&&next.indexOf('-')>=0)}
function mdTable(lines,i){var head=mdCells(lines[i]),al=mdCells(lines[i+1]).map(function(d){return /^:-+:$/.test(d)?'center':/-:$/.test(d)?'right':/^:/.test(d)?'left':null});
 var row=function(cells,tag){return mdEl('tr',head.map(function(_,k){return mdEl(tag,mdInline(cells[k]||''),{'data-align':al[k]||null,style:al[k]?'text-align:'+al[k]:null})}))};
 var body=[],j=i+2;while(j<lines.length&&lines[j].trim()&&lines[j].indexOf('|')>=0){body.push(row(mdCells(lines[j]),'td'));j++}
 return {el:mdEl('table',[mdEl('thead',[row(head,'th')]),mdEl('tbody',body)]),next:j}}
function mdList(lines,i){var m0=MD_LI.exec(lines[i]),ind=m0[1].length,ordered=/\d/.test(m0[2]),start=parseInt(m0[2],10);
 var list=mdEl(ordered?'ol':'ul',[],ordered&&start!==1?{start:start}:null),li=null,j=i;
 while(j<lines.length){var l=lines[j],m=MD_LI.exec(l);if(!l.trim())break;
  if(m&&m[1].length===ind){if(/\d/.test(m[2])!==ordered)break;var txt=m[3],tk=/^\[([ xX])\] +/.exec(txt);li=mdEl('li');
   if(tk){var cb=mdEl('input',[],{type:'checkbox'});if(tk[1]!==' ')cb.setAttribute('checked','');li.append(cb);txt=txt.slice(tk[0].length)}
   mdInline(txt).forEach(function(n){li.append(n)});list.append(li);j++;continue}
  if(m&&m[1].length>ind&&li){var sub=mdList(lines,j);li.append(sub.el);j=sub.next;continue}
  if(!m&&li&&/^ {2,}\S/.test(l)){li.append(mdEl('br'));mdInline(l.trim()).forEach(function(n){li.append(n)});j++;continue}
  break}
 return {el:list,next:j}}
function mdBlocks(lines){var out=[],i=0,para=[];
 function flush(){if(para.length){out.push(mdEl('p',mdInline(para.join('\n'))));para=[]}}
 while(i<lines.length){var l=lines[i],m;
  if(!l.trim()){flush();i++;continue}
  if(para.length&&!mdIsBlockStart(l,lines[i+1])){para.push(l);i++;continue}
  flush();
  if((m=/^ {0,3}```\s*([\w+-]*)\s*$/.exec(l))){var code=[],j=i+1;while(j<lines.length&&!/^ {0,3}```\s*$/.test(lines[j]))code.push(lines[j++]);
   out.push(mdEl('pre',[mdEl('code',[code.join('\n')],m[1]?{'data-lang':m[1]}:null)]));i=j+1;continue}
  if((m=/^ {0,3}(#{1,6}) +(.*?)( +#+)? *$/.exec(l))){out.push(mdEl('h'+m[1].length,mdInline(m[2])));i++;continue}
  if(/^ {0,3}([-*_])( *\1){2,} *$/.test(l)){out.push(mdEl('hr'));i++;continue}
  if(/^ {0,3}>/.test(l)){var q=[];while(i<lines.length&&/^ {0,3}>/.test(lines[i]))q.push(lines[i++].replace(/^ {0,3}> ?/,''));out.push(mdEl('blockquote',mdBlocks(q)));continue}
  if(MD_LI.test(l)){var li=mdList(lines,i);out.push(li.el);i=li.next;continue}
  if(l.indexOf('|')>=0&&lines[i+1]!=null&&MD_DELIM.test(lines[i+1])&&lines[i+1].indexOf('-')>=0){var tb=mdTable(lines,i);out.push(tb.el);i=tb.next;continue}
  para.push(l);i++}
 flush();return out}
function mdDom(md){var f=document.createDocumentFragment();mdBlocks(String(md||'').replace(/\r\n?/g,'\n').split('\n')).forEach(function(b){f.append(b)});return f}
/* ---------- DOM back to Markdown ---------- */
function mdEsc(t,cell){t=t.replace(/\u00a0/g,' ').replace(/([\\`*[\]])/g,'\\$1').replace(/~~/g,'\\~\\~').replace(/(^|[^A-Za-z0-9=])==(?=[^\s=])/g,'$1\\=\\=')
  .replace(/(^|[^A-Za-z0-9])_|_(?=[^A-Za-z0-9]|$)/g,function(m){return m.length>1?m[0]+'\\_':'\\_'});
 return cell?t.replace(/\|/g,'\\|'):t}
function mdLineStart(t){return t.replace(/(^|\n)( {0,3})(#{1,6} |>|[-+] |\d{1,9}([.)]) |```|([-*_])( *\5){2,} *(?=\n|$))/g,function(m,a,sp,mk){
 var d=/^\d/.exec(mk);return a+sp+(d?mk.replace(/^(\d+)/,'$1\\'):'\\'+mk)})}
function mdWrap(mark,inner){var m=/^(\s*)([^]*?)(\s*)$/.exec(inner);return m[2]?m[1]+mark+m[2]+mark+m[3]:inner}
function mdInlineOf(n,cell){var out='';n.childNodes.forEach(function(c){out+=mdInlineNode(c,cell)});return out}
function mdInlineNode(n,cell){if(n.nodeType===3)return mdEsc(n.nodeValue,cell);if(n.nodeType!==1)return '';var tg=n.tagName,inner;
 if(tg==='BR')return cell?' ':'\n';
 if(tg==='CODE'){var t=n.textContent,f='`';while(t.indexOf(f)>=0)f+='`';return t?f+(/^`|`$/.test(t)?' '+t+' ':t)+f:''}
 if(tg==='INPUT'||tg==='SCRIPT'||tg==='STYLE')return '';
 inner=mdInlineOf(n,cell);
 if(tg==='STRONG'||tg==='B')return mdWrap('**',inner);
 if(tg==='EM'||tg==='I')return mdWrap('*',inner);
 if(tg==='MARK')return mdWrap('==',inner);
 if(tg==='DEL'||tg==='S'||tg==='STRIKE')return mdWrap('~~',inner);
 if(tg==='A'){var u=mdSafeUrl(n.getAttribute('data-href'));if(!u)return inner;return n.textContent===u?u:'['+inner+']('+u+')'}
 return inner}
var MD_BLOCK=/^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|HR|TABLE|THEAD|TBODY|TR|SECTION|ARTICLE)$/;
function mdHasBlock(n){return [].some.call(n.childNodes,function(c){return c.nodeType===1&&MD_BLOCK.test(c.tagName)})}
function mdListMd(n,depth){var ol=n.tagName==='OL',k=parseInt(n.getAttribute('start')||'1',10)||1,pad='   '.repeat(depth),lines=[];
 [].forEach.call(n.children,function(li){if(li.tagName!=='LI')return;var mk=ol?(k++)+'. ':'- ',cb=li.querySelector(':scope > input[type=checkbox]'),txt='',subs=[];
  li.childNodes.forEach(function(c){if(c.nodeType===1&&(c.tagName==='UL'||c.tagName==='OL'))subs.push(mdListMd(c,depth+1));else if(c.nodeType===1&&MD_BLOCK.test(c.tagName))txt+=(txt?'\n':'')+mdInlineOf(c);else txt+=mdInlineNode(c)});
  txt=mdLineStart(txt.replace(/^\n+|\n+$/g,'')).replace(/\n/g,'\n'+pad+'   ');
  lines.push(pad+mk+(cb?(cb.checked||cb.hasAttribute('checked')?'[x] ':'[ ] '):'')+txt);subs.forEach(function(x){lines.push(x)})});
 return lines.join('\n')}
function mdTableMd(n){var rows=[].slice.call(n.querySelectorAll('tr')).filter(function(r){return r.closest('table')===n});if(!rows.length)return '';
 var w=Math.max.apply(null,rows.map(function(r){return r.cells.length}))||1,head=rows[0],al=[].map.call(head.cells,function(c){return c.getAttribute('data-align')||c.style.textAlign||''});
 var line=function(r){var cs=[];for(var k=0;k<w;k++)cs.push(r.cells[k]?mdInlineOf(r.cells[k],true).replace(/\s*\n\s*/g,' ').trim():'');return '| '+cs.join(' | ')+' |'};
 var dl=[];for(var k=0;k<w;k++){var a=al[k];dl.push(a==='center'?':---:':a==='right'?'---:':a==='left'?':---':'---')}
 return [line(head),'| '+dl.join(' | ')+' |'].concat(rows.slice(1).map(line)).join('\n')}
function mdBlockMd(n){var tg=n.tagName,m;
 if((m=/^H([1-6])$/.exec(tg)))return '#'.repeat(+m[1])+' '+mdInlineOf(n).replace(/\n/g,' ').trim();
 if(tg==='UL'||tg==='OL')return mdListMd(n,0);
 if(tg==='BLOCKQUOTE'){var q=domMd(n);return q?q.split('\n').map(function(l){return l?'> '+l:'>'}).join('\n'):''}
 if(tg==='PRE'){var c=n.querySelector('code'),lang=c&&c.getAttribute('data-lang')||'';return '```'+lang+'\n'+n.textContent.replace(/\n$/,'')+'\n```'}
 if(tg==='HR')return '---';
 if(tg==='TABLE')return mdTableMd(n);
 if(mdHasBlock(n))return domMd(n);
 return mdLineStart(mdInlineOf(n).replace(/^\n+|\n+$/g,''))}
function domMd(root){var blocks=[],run=[];
 function flushRun(){if(!run.length)return;var t='';run.forEach(function(c){t+=mdInlineNode(c)});run=[];t=mdLineStart(t.replace(/^\n+|\n+$/g,''));if(t.trim())blocks.push(t)}
 root.childNodes.forEach(function(c){if(c.nodeType===1&&MD_BLOCK.test(c.tagName)){flushRun();var b=mdBlockMd(c);if(b.trim())blocks.push(b)}else run.push(c)});
 flushRun();return blocks.join('\n\n')}
/* Markdown as plain lines, for places that draw text (board notes are SVG text) */
function mdPlain(md){var f=mdDom(md),out=[];
 function txt(n){var t='';n.childNodes.forEach(function(c){t+=c.nodeType===3?c.nodeValue:c.tagName==='BR'?'\n':c.tagName==='INPUT'?(c.hasAttribute('checked')?'\u2611 ':'\u2610 '):(/^(UL|OL)$/.test(c.tagName)?'':txt(c))});return t}
 function walk(n,pre){[].forEach.call(n.children,function(b){var tg=b.tagName;
  if(tg==='UL'||tg==='OL'){var k=parseInt(b.getAttribute('start')||'1',10);[].forEach.call(b.children,function(li){out.push(pre+(tg==='OL'?(k++)+'. ':'\u2022 ')+txt(li).replace(/\n/g,' '));[].forEach.call(li.children,function(s){if(/^(UL|OL)$/.test(s.tagName))walk({children:[s]},pre+'  ')})})}
  else if(tg==='TABLE')[].forEach.call(b.querySelectorAll('tr'),function(r){out.push(pre+[].map.call(r.cells,function(c){return txt(c).trim()}).join(' \u00b7 '))});
  else if(tg==='BLOCKQUOTE')walk(b,pre+'\u203a ');
  else if(tg==='HR')out.push(pre+'\u2014\u2014\u2014');
  else txt(b).split('\n').forEach(function(l){out.push(pre+l)})})}
 walk(f,'');return out.join('\n')}
