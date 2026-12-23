/* ---------- citations in every export (spec/33). ---------- */
/* Each exported row that rests on a source gets a marker, and the export ends with its references.
 The styles are in 34g. The person picks one in Export.
 BibTeX, RIS and CSL-JSON of the workspace sources download together as one zip. */
function citeStyle(){if(CITE_AS)return CITE_AS;var v=typeof userSet==='function'?userSet('citeStyle'):'';return CITE_STYLES.some(function(x){return x[0]===v})?v:'numbered'}
function ctYear(s){var m=/(\d{4})/.exec(str(s.published||s.date));return m?m[1]:''}
/* authors as {family, given} or {literal}, from "Family, Given" strings */
function ctAuthors(s){return arr(s.authors).map(function(a){if(a&&typeof a==='object')return a.family?{family:str(a.family),given:str(a.given)}:{literal:str(a.literal||a.name)};
 var p=String(a).split(',');return p.length>1?{family:p[0].trim(),given:p.slice(1).join(',').trim()}:{literal:String(a).trim()}}).filter(function(a){return a.family||a.literal})}
function ctInitials(g){return str(g).split(/[\s.]+/).filter(Boolean).map(function(w){return w.split('-').map(function(x){return x.charAt(0).toUpperCase()+'.'}).join('-')}).join(' ')}
function ctFlags(s){var f=[];if(s.retracted)f.push('Retracted');if(s.status==='not checked')f.push('source not checked');return f.length?' ['+f.join('; ')+']':''}
/* a link with no title of its own is named by its site */
function ctTitle(s){var t=str(s.title),u=str(s.url);if(t&&t!==u)return t;var m=/^https:\/\/([^\/?#]+)/.exec(u);return m?m[1].replace(/^www\./,''):u}
function ctLink(s){var d=typeof normDoi==='function'?normDoi(s.doi):str(s.doi);return d?'https://doi.org/'+d:str(s.url).replace(/\s/g,'%20')}
/* APA 7 shape for author-date, IEEE shape for numbered and footnotes */
function ctApa(s,letter){var au=ctAuthors(s),t=ctTitle(s),c=str(s.owner||s.publisher),parts=[];
 var nm=au.map(function(a){return a.literal||(a.family+(a.given?', '+ctInitials(a.given):''))});
 if(nm.length>20)nm=nm.slice(0,19).concat(['\u2026 '+nm[nm.length-1]]);
 var who=nm.length>1?nm.slice(0,-1).join(', ')+', & '+nm[nm.length-1]:nm[0]||'';
 if(who){parts.push(who+(/\.$/.test(who)?'':'.'));parts.push('('+ctYearOr(s,'n.d.',letter)+').');parts.push(t+(/[.?!]$/.test(t)?'':'.'))}
 else{parts.push(t+(/[.?!]$/.test(t)?'':'.'));parts.push('('+ctYearOr(s,'n.d.',letter)+').')}
 if(c&&c!==who)parts.push(c+'.');parts.push(ctLink(s));return parts.join(' ')+ctFlags(s)}
function ctIeee(s){var au=ctAuthors(s).map(function(a){return a.literal||((a.given?ctInitials(a.given)+' ':'')+a.family)}),y=ctYear(s),t=ctTitle(s),c=str(s.owner||s.publisher);
 if(au.length>6)au=[au[0]+' et al.'];var who=au.length>2?au.slice(0,-1).join(', ')+', and '+au[au.length-1]:au.join(' and ');
 var out=(who?who+', ':'')+'\u201c'+t+',\u201d '+(c?c+', ':'')+(y?y+'. ':'')+'[Online]. Available: '+ctLink(s);
 if(s.seenAt)out+=' (accessed '+str(s.seenAt).slice(0,10)+')';return out+ctFlags(s)}
function ctShort(s,letter){var au=ctAuthors(s),y=ctYearOr(s,'n.d.',letter),f=function(a){return a.family||a.literal};
 var who=au.length>2?f(au[0])+' et al.':au.length===2?f(au[0])+' & '+f(au[1]):au.length?f(au[0]):str(s.owner)||'\u201c'+trunc(ctTitle(s),40)+'\u201d';
 return who+', '+y}
/* the sources behind one exported row; a link with no source record still cites its address */
function ctFind(u){u=str(u);if(!/^https:\/\//.test(u))return null;var k=typeof srcKey==='function'?srcKey({url:u}):'url:'+u;
 return SR.find(function(s){return (typeof srcKey==='function'?srcKey({url:s.url}):'url:'+s.url)===k})||{url:u,title:u}}
function ctSrcsOf(tag){var c=tag.slice(0,1),id=tag.slice(2),out=[],add=function(s){if(s&&out.indexOf(s)<0)out.push(s)};
 if(c==='i'){var it=itemById(id);if(!it)return out;if(typeof srcsOf==='function')srcsOf(it).forEach(add);if(it.url&&!out.some(function(s){return s.url===it.url}))add(ctFind(it.url))}
 else if(c==='r'){var r=R.find(function(x){return x.id===id});if(r&&r.sourceUrl)add(ctFind(r.sourceUrl))}
 else if(c==='n'){var n=EL.find(function(x){return x.id===id});if(n&&n.url)add(ctFind(n.url))}
 else if(c==='q'){var q=Q.find(function(x){return x.id===id});arr(q&&q.result&&q.result.sources).forEach(function(x){add(ctFind(x&&x.url))})}
 return out}
function ctKey(s){return (typeof srcKey==='function'?srcKey(s):'')||'url:'+str(s.url)}
/* adds markers and the references to export blocks; the last block, {cite}, tells the renderers what was done */
function citeBlocks(B,style){if(!Array.isArray(B))return B;var way=citeWay(style||citeStyle());if(!way)return B;
 var refs=[],byKey={},rowsOf=[];
 B.forEach(function(b){if(!b.ids)return;b.ids.forEach(function(tag,ix){var ks=ctSrcsOf(tag).map(function(s){var k=ctKey(s);if(!byKey[k]){byKey[k]={n:refs.length+1,s:s,key:k};refs.push(byKey[k])}return byKey[k]});if(ks.length)rowsOf.push({b:b,ix:ix,refs:ks})})});
 if(!refs.length)return B;
 if(way.short)citeLabels(refs,way);
 refs.forEach(function(r){r.text=way.ref(r.s,r.letter);if(way.note)r.note=way.note(r.s)});
 rowsOf.forEach(function(x){var m=way.short?' ('+x.refs.map(function(r){return r.label}).join('; ')+')':way.fn?x.refs.map(function(r){return '[^'+r.n+']'}).join(''):' '+(way.round?'('+x.refs.map(function(r){return r.n}).join(', ')+')':x.refs.map(function(r){return '['+r.n+']'}).join(', '));
  if(x.b.table)x.b.table.rows[x.ix]=[String(x.b.table.rows[x.ix][0])+m].concat(x.b.table.rows[x.ix].slice(1));else if(x.b.ul)x.b.ul[x.ix]=x.b.ul[x.ix]+m});
 var out=B.filter(function(b){return !b.srcList}),sorted=refs.slice();
 if(!way.num)sorted.sort(function(a,b){return a.text.localeCompare(b.text)});
 out.push({h:2,text:'References'},{ul:sorted.map(function(r){return (way.num?(way.round?r.n+'. ':'['+r.n+'] '):'')+r.text}),refList:true});
 if(way.fn)out.push({h:2,text:'Notes',fnNotes:true},{ul:refs.map(function(r){return '[^'+r.n+']: '+(r.note||r.text)}),fnNotes:true});
 out.push({cite:{fn:!!way.fn,refs:refs.map(function(r){return {n:r.n,text:r.text,note:r.note,s:r.s}}),list:sorted.map(function(r){return r.n})}});return out}
function citeInfo(B){var c=(B||[]).filter(function(b){return b&&b.cite})[0];return c?c.cite:null}
var ctBlocksW=xBlocks;
xBlocks=function(){return citeBlocks(ctBlocksW.apply(this,arguments))};
/* footnote markers in each renderer: Markdown footnotes, HTML links, [n] in plain text */
var ctMdW=toMd,ctHtmlW=toHtml,ctTextW=toText,ctCsvW=toCsv;
function ctPlainFn(t){return String(t).replace(/\[\^(\d+)\]/g,'[$1]')}
toMd=function(B){var c=citeInfo(B);if(!c||!c.fn)return ctMdW.apply(this,arguments);
 var B2=B.filter(function(b){return !b.fnNotes});B2.push({p:c.refs.map(function(r){return '[^'+r.n+']: '+(r.note||r.text)}).join('\n')});return ctMdW.call(this,B2)};
toHtml=function(B){var s=ctHtmlW.apply(this,arguments),c=citeInfo(B);if(!c||!c.fn)return s;
 return s.replace(/<li>\[\^(\d+)\]: /g,'<li id="fn-$1">[$1] ').replace(/\[\^(\d+)\]/g,'<sup><a href="#fn-$1">[$1]</a></sup>')};
toText=function(){return ctPlainFn(ctTextW.apply(this,arguments))};
toCsv=function(){return ctPlainFn(ctCsvW.apply(this,arguments))};
/* ---------- reference files. */
/* one pass, so the braces a replacement adds are not escaped again */
var BIB_ESC={'\\':'\\textbackslash{}','~':'\\textasciitilde{}','^':'\\textasciicircum{}'};
function bibEsc(t){return str(t).replace(/[\\{}%&$#_~^]/g,function(c){return BIB_ESC[c]||'\\'+c})}
function bibKey(s,used){var a=ctAuthors(s)[0],w=(a?(a.family||a.literal):'')+ctYear(s)+(str(s.title).split(/\s+/).filter(function(x){return x.length>3})[0]||'');
 var k=w.normalize('NFKD').replace(/[^A-Za-z0-9]/g,'').toLowerCase().slice(0,40)||'ref',q=k,n=0;while(used[q])q=k+String.fromCharCode(97+(n++));used[q]=1;return q}
function toBib(list){var used={};return list.map(function(s){var d=typeof normDoi==='function'?normDoi(s.doi):str(s.doi),f=[],y=ctYear(s),au=ctAuthors(s);
 if(au.length)f.push(['author',au.map(function(a){return a.literal?'{'+bibEsc(a.literal)+'}':bibEsc(a.family)+(a.given?', '+bibEsc(a.given):'')}).join(' and ')]);
 f.push(['title','{'+bibEsc(ctTitle(s))+'}']);if(s.owner)f.push([d?'journal':'publisher',bibEsc(s.owner)]);if(y)f.push(['year',y]);
 if(d)f.push(['doi',d.replace(/[{}]/g,'')]);if(s.url)f.push(['url',str(s.url).replace(/[{}\s]/g,'')]);if(s.seenAt)f.push(['urldate',str(s.seenAt).slice(0,10)]);
 var note=ctFlags(s).replace(/^ \[|\]$/g,'');if(note)f.push(['note',note]);
 return '@'+(d?'article':'misc')+'{'+bibKey(s,used)+',\n'+f.map(function(x){return '  '+x[0]+' = {'+x[1]+'}'}).join(',\n')+'\n}'}).join('\n\n')+'\n'}
function toRis(list){var L=function(t,v){v=str(v).replace(/[\r\n]+/g,' ').trim();return v?t+'  - '+v+'\r\n':''};return list.map(function(s){var d=typeof normDoi==='function'?normDoi(s.doi):str(s.doi),y=ctYear(s);
 return L('TY',d?'JOUR':'ELEC')+ctAuthors(s).map(function(a){return L('AU',a.literal||(a.family+(a.given?', '+a.given:'')))}).join('')+L('TI',ctTitle(s))+L('T2',s.owner)+L('PY',y)+L('DO',d)+L('UR',s.url)+L('Y2',str(s.seenAt).slice(0,10))+L('N1',ctFlags(s).replace(/^ \[|\]$/g,''))+'ER  - \r\n'}).join('\r\n')}
/* the workspace sources, without any that only content held back from sharing points to */
function citeSources(){var f=function(){return SR.slice()};return typeof vpWithout==='function'?vpWithout(f,null,[]):f()}
function refFiles(scope){var list=scope&&scope.kind==='selection'?citeRefs(scope).map(function(r){return r.s}):citeSources(),name=String((scope&&scope.kind==='selection'?xName(scope):T.name)||'references').replace(/[^\w .-]+/g,' ').trim().slice(0,60)||'references';
 var files=[{path:name+'.bib',text:toBib(list)},{path:name+'.ris',text:toRis(list)}];if(typeof cslOf==='function')files.push({path:name+'.csl.json',text:JSON.stringify(list.map(cslOf),null,1)});
 return {name:name,count:list.length,files:files}}
function refSave(scope){var x=refFiles(scope);if(!x.count)return Promise.reject(new Error(scope&&scope.kind==='selection'?'What you picked has no sources yet.':'This workspace has no sources yet.'));var data=vtZip(x.files),C=window.claude;
 return (C&&C.use?C.use('downloads'):Promise.resolve(null)).then(function(D){if(!D||!D.save){xCopyBox(x.files[0].text,'Saving files is not available here. Copy the BibTeX instead.');return}
  return D.save({filename:x.name+' references.zip',data:data}).then(function(r){toast(r&&r.status==='delivered'?'Sent.':'Saved '+x.count+' reference'+(x.count===1?'':'s')+' as BibTeX, RIS and CSL-JSON.')},function(e){if(e&&e.code==='declined')return;xCopyBox(x.files[0].text,'The file could not be saved. Copy the BibTeX instead.')})})}
function citeRow(scope){var sel=h('select',{'aria-label':'Citation style'},CITE_STYLES.map(function(x){var o=h('option',{value:x[0],text:x[1]});if(x[0]===citeStyle())o.selected=true;return o}));
 sel.onchange=function(){saveUser({citeStyle:sel.value});toast('Citations: '+sel.options[sel.selectedIndex].text+'.')};
 return h('div',{class:'row',style:'margin-top:8px'},h('label',{class:'small'},'Citations ',sel),
  h('button',{class:'btn',type:'button',onclick:function(){Promise.resolve().then(function(){return refSave(scope)}).catch(handleErr)},text:'References (BibTeX, RIS, CSL-JSON)'}),
  h('button',{class:'btn',type:'button',onclick:function(){var x=refFiles(scope);xCopyBox(x.files[0].text,x.count?'BibTeX for '+x.count+' source'+(x.count===1?'':'s')+'.':'No sources yet.')},text:'Copy BibTeX'}),h('button',{class:'btn',type:'button',onclick:function(){citeCopy(scope)},text:'Copy references'}))}
/* test hook: only under the mock runtime */
if(window.__calls&&window.__store)window.__cite={style:function(v){saveUser({citeStyle:v})},md:function(scope){return toMd(xBlocks(scope))},toBib:toBib,toRis:toRis,ctApa:ctApa,ctIeee:ctIeee,refs:function(scope){return citeRefs(scope)},text:citeText};
