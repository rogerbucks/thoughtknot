/* ---------- Word, PDF and PowerPoint export (spec/33). ---------- */
/* Each file is built in the page from the same export blocks as Markdown, so it says the same thing.
 Nothing leaves the page except through the downloads capability. Word files carry real footnotes. */
function ocX(t){return String(t==null?'':t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function ocFnPlain(t){return String(t==null?'':t).replace(/\[\^(\d+)\]/g,'[$1]')}
/* blocks for a file: the cite note dropped, footnote markers kept only where the format has footnotes */
function ocPrep(B,keepFn){return (B||[]).filter(function(b){return b&&!b.cite&&!(keepFn&&b.fnNotes)}).map(function(b){if(keepFn)return b;var o=Object.assign({},b);
 if(o.text!=null)o.text=ocFnPlain(o.text);if(o.p!=null)o.p=ocFnPlain(o.p);if(o.ul)o.ul=o.ul.map(ocFnPlain);if(o.table)o.table={head:o.table.head,rows:o.table.rows.map(function(r){return r.map(ocFnPlain)})};return o})}
function ocIso(){return new Date().toISOString().replace(/\.\d+Z$/,'Z')}
/* the document font: the primary font named in pdf-fonts.json, else Calibri. Word and PowerPoint name it, and
 the reader's own fonts stand in where it is not installed. */
var OC_FONT=(function(){var e=document.getElementById('doc-font');try{return (e&&JSON.parse(e.textContent).name)||'Calibri'}catch(x){return 'Calibri'}})();
var OC_NS_W='http://schemas.openxmlformats.org/wordprocessingml/2006/main',OC_REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships',OC_PKG='http://schemas.openxmlformats.org/package/2006/relationships';
var OC_XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
function ocRels(list){return OC_XML+'<Relationships xmlns="'+OC_PKG+'">'+list.map(function(r,i){return '<Relationship Id="rId'+(i+1)+'" Type="'+(/^http/.test(r[0])?r[0]:OC_REL+'/'+r[0])+'" Target="'+ocX(r[1])+'"'+(r[2]?' TargetMode="External"':'')+'/>'}).join('')+'</Relationships>'}
function ocTypes(over){return OC_XML+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>'+
 over.map(function(o){return '<Override PartName="'+o[0]+'" ContentType="'+o[1]+'"/>'}).join('')+'</Types>'}
function ocCore(title){return OC_XML+'<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>'+ocX(title)+'</dc:title><dc:creator>ThoughtKnot</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">'+ocIso()+'</dcterms:created></cp:coreProperties>'}
var OC_CORE_T=['/docProps/core.xml','application/vnd.openxmlformats-package.core-properties+xml'];
/* ---------- Word (ECMA-376 WordprocessingML). */
function toDocx(B,title,refs){B=ocPrep(B,true);var notes=[],refText={},pics=[],urls=[],noteUrls=[];(refs||[]).forEach(function(r){refText[r.n]=r.note||r.text});
 /* words with their links: `urls` holds the addresses in the order of the links, for the part's relationships */
 var linked=function(t,lead,urls,id,rpr,each){return ocSegs(t,lead).map(function(sg){if(!sg.u)return each(sg.t,rpr);urls.push(sg.u);
  return '<w:hyperlink r:id="'+id+urls.length+'" w:history="1">'+each(sg.t,'<w:rPr><w:rStyle w:val="Hyperlink"/>'+(rpr||'<w:rPr>').replace('<w:rPr>','').replace('</w:rPr>','')+'</w:rPr>')+'</w:hyperlink>'}).join('')};
 var runs=function(t,rpr,lead){return linked(t,lead,urls,'link',rpr,plain)};
 var plain=function(t,rpr){return String(t==null?'':t).split(/(\[\^\d+\])/).map(function(seg){var m=/^\[\^(\d+)\]$/.exec(seg);
  if(m&&refText[m[1]]){notes.push(refText[m[1]]);return '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="'+notes.length+'"/></w:r>'}
  if(!seg)return '';return seg.split('\n').map(function(l,i){return '<w:r>'+(rpr||'')+(i?'<w:br/>':'')+'<w:t xml:space="preserve">'+ocX(l)+'</w:t></w:r>'}).join('')}).join('')};
 var para=function(style,t,rpr){return '<w:p>'+(style?'<w:pPr><w:pStyle w:val="'+style+'"/></w:pPr>':'')+runs(t,rpr)+'</w:p>'};
 var pic=function(p){pics.push(p);return '<w:p>'+ocWordPic(p,pics.length)+'</w:p>'};
 var body=B.map(function(b){if(b.h)return para(b.h===1?'Title':'Heading'+(b.h-1),b.text);if(b.p!=null)return para('',b.p);if(b.pic)return pic(b.pic);if(b.ul)return b.ul.map(function(x){return para('ListBullet','\u2022\t'+x)}).join('');
  if(b.table){var n=b.table.head.length,ws=b.table.head.map(function(_,i){return n<2?9000:i===0?3600:Math.floor(5400/(n-1))});
   var row=function(r,head,lead){return '<w:tr>'+(head?'<w:trPr><w:tblHeader/></w:trPr>':'')+r.map(function(c,i){return '<w:tc><w:tcPr><w:tcW w:w="'+ws[i]+'" w:type="dxa"/></w:tcPr><w:p>'+runs(c,head?'<w:rPr><w:b/></w:rPr>':'',i?null:lead)+'</w:p></w:tc>'}).join('')+'</w:tr>'};
   return '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>'+ws.map(function(w){return '<w:gridCol w:w="'+w+'"/>'}).join('')+'</w:tblGrid>'+
    row(b.table.head,true)+b.table.rows.map(function(r,i){return row(r,false,(b.links||[])[i])}).join('')+'</w:tbl>'+para('',' ')}return ''}).join('');
 var doc=OC_XML+'<w:document xmlns:w="'+OC_NS_W+'" xmlns:r="'+OC_REL+'"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>';
 var fns=OC_XML+'<w:footnotes xmlns:w="'+OC_NS_W+'" xmlns:r="'+OC_REL+'"><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>'+
  notes.map(function(t,i){return '<w:footnote w:id="'+(i+1)+'"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>'+linked(' '+t,null,noteUrls,'link','',plain)+'</w:p></w:footnote>'}).join('')+'</w:footnotes>';
 var hd=function(id,name,sz,lvl){return '<w:style w:type="paragraph" w:styleId="'+id+'"><w:name w:val="'+name+'"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/>'+(lvl!=null?'<w:outlineLvl w:val="'+lvl+'"/>':'')+'</w:pPr><w:rPr><w:b/><w:sz w:val="'+sz+'"/></w:rPr></w:style>'};
 var styles=OC_XML+'<w:styles xmlns:w="'+OC_NS_W+'"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="'+ocX(OC_FONT)+'" w:hAnsi="'+ocX(OC_FONT)+'" w:eastAsia="'+ocX(OC_FONT)+'" w:cs="'+ocX(OC_FONT)+'"/><w:sz w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'+
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'+hd('Title','Title',40,null)+hd('Heading1','heading 1',30,0)+hd('Heading2','heading 2',25,1)+hd('Heading3','heading 3',23,2)+
  '<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/><w:ind w:left="360" w:hanging="360"/></w:pPr></w:style>'+
  '<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style>'+
  '<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>'+
  '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0B57D0"/><w:u w:val="single"/></w:rPr></w:style>'+
  '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:left w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:right w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/></w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>';
 var settings=OC_XML+'<w:settings xmlns:w="'+OC_NS_W+'"><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr></w:settings>';
 var W='application/vnd.openxmlformats-officedocument.wordprocessingml.';
 return vtZip([{path:'[Content_Types].xml',text:ocTypes([['/word/document.xml',W+'document.main+xml'],['/word/styles.xml',W+'styles+xml'],['/word/settings.xml',W+'settings+xml'],['/word/footnotes.xml',W+'footnotes+xml'],OC_CORE_T])},
  {path:'_rels/.rels',text:ocRels([['officeDocument','word/document.xml'],[OC_PKG+'/metadata/core-properties','docProps/core.xml']])},
  {path:'word/_rels/document.xml.rels',text:ocRels([['styles','styles.xml'],['settings','settings.xml'],['footnotes','footnotes.xml']]).replace('</Relationships>',ocWordRels(pics,urls)+'</Relationships>')},
  {path:'word/_rels/footnotes.xml.rels',text:ocRels([]).replace('</Relationships>',ocWordRels([],noteUrls)+'</Relationships>')},
  {path:'word/document.xml',text:doc},{path:'word/styles.xml',text:styles},{path:'word/settings.xml',text:settings},{path:'word/footnotes.xml',text:fns},{path:'docProps/core.xml',text:ocCore(title)}].concat(pics.map(function(p,i){return {path:'word/media/picture'+(i+1)+'.'+p.file.ext,bytes:p.file.bytes}})))}
/* ---------- PowerPoint (ECMA-376 PresentationML), one slide per section. */
function ocSlides(B,title){B=ocPrep(B,false);var S=[],cur=null,start=function(t,kind){cur={title:t,kind:kind||'',lines:[]};S.push(cur)};
 B.forEach(function(b){if(b.h===1){start(b.text,'title');return}if(b.h){start(b.text);return}if(!cur)start(title);
  if(b.p!=null)cur.lines.push(b.p);else if(b.ul)cur.lines=cur.lines.concat(b.ul);else if(b.table)b.table.rows.forEach(function(r){cur.lines.push(r.filter(function(x){return x!==''&&x!=null}).join(' \u2014 '))})});
 /* a section too long for one slide carries on over more, so nothing is cut */
 var out=[];S.forEach(function(s){if(s.kind==='title'||!s.lines.length){out.push(s);return}var page=[],chars=0,n=0;
  s.lines.forEach(function(l){if(page.length&&(page.length>=7||chars+l.length>650)){out.push({title:s.title+(n?' (cont.)':''),lines:page});n++;page=[];chars=0}page.push(l);chars+=l.length});
  out.push({title:s.title+(n?' (cont.)':''),lines:page})});return out}
function toPptx(B,title){var P='http://schemas.openxmlformats.org/presentationml/2006/main',A='http://schemas.openxmlformats.org/drawingml/2006/main',NS=' xmlns:a="'+A+'" xmlns:r="'+OC_REL+'" xmlns:p="'+P+'"';
 var grp='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
 var run=function(t,sz,b){return '<a:r><a:rPr lang="en-GB" sz="'+sz+'"'+(b?' b="1"':'')+' dirty="0"/><a:t>'+ocX(t)+'</a:t></a:r>'};
 var box=function(id,name,x,y,cx,cy,paras,anchor){return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+name+'"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'+
  '<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="'+(anchor||'t')+'"><a:normAutofit/></a:bodyPr><a:lstStyle/>'+paras+'</p:txBody></p:sp>'};
 var deck=ocSlides(B,title),slides=deck.map(function(s){var sh,pics=ocPicked(s),beside=pics.length&&s.lines.length;
  if(s.kind==='title')sh=box(2,'Title',838200,2286000,10515600,1371600,'<a:p>'+run(s.title,4000,true)+'</a:p>','b')+box(3,'Subtitle',838200,3810000,10515600,1600200,s.lines.map(function(l){return '<a:p>'+run(l,1800)+'</a:p>'}).join('')||'<a:p><a:endParaRPr lang="en-GB"/></a:p>');
  else{var total=s.lines.join('').length,sz=total>450||s.lines.length>6?1600:2000;
   sh=box(2,'Title',838200,457200,10515600,914400,'<a:p>'+run(s.title,3200,true)+'</a:p>','b')+(pics.length&&!s.lines.length?'':box(3,'Content',838200,1600200,beside?5638800:10515600,4572000,s.lines.map(function(l){return '<a:p><a:pPr marL="285750" indent="-285750"><a:spcBef><a:spcPts val="600"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="\u2022"/></a:pPr>'+run(l,sz)+'</a:p>'}).join('')||'<a:p><a:endParaRPr lang="en-GB"/></a:p>'))+ocPicXml(pics,beside)}
  return OC_XML+'<p:sld'+NS+'><p:cSld><p:spTree>'+grp+sh+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'});
 if(!slides.length)throw new Error('Nothing to put on slides here.');
 var clr=function(n,v){return '<a:'+n+'><a:srgbClr val="'+v+'"/></a:'+n+'>'},x3=function(t){return t+t+t};
 var theme=OC_XML+'<a:theme xmlns:a="'+A+'" name="ThoughtKnot"><a:themeElements><a:clrScheme name="ThoughtKnot">'+clr('dk1','1F2328')+clr('lt1','FFFFFF')+clr('dk2','2F3B4C')+clr('lt2','F2F4F7')+clr('accent1','2F6FED')+clr('accent2','D9822B')+clr('accent3','3A9D5D')+clr('accent4','8E5BD0')+clr('accent5','C2410C')+clr('accent6','0F766E')+clr('hlink','2F6FED')+clr('folHlink','6B4FA3')+'</a:clrScheme>'+
  '<a:fontScheme name="ThoughtKnot"><a:majorFont><a:latin typeface="'+ocX(OC_FONT)+'"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="'+ocX(OC_FONT)+'"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>'+
  '<a:fmtScheme name="ThoughtKnot"><a:fillStyleLst>'+x3('<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>')+'</a:fillStyleLst><a:lnStyleLst>'+x3('<a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>')+'</a:lnStyleLst><a:effectStyleLst>'+x3('<a:effectStyle><a:effectLst/></a:effectStyle>')+'</a:effectStyleLst><a:bgFillStyleLst>'+x3('<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>')+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
 var master=OC_XML+'<p:sldMaster'+NS+'><p:cSld><p:spTree>'+grp+'</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>';
 var layout=OC_XML+'<p:sldLayout'+NS+' preserve="1"><p:cSld name="Blank"><p:spTree>'+grp+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
 var n=slides.length,pres=OC_XML+'<p:presentation'+NS+'><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+slides.map(function(_,i){return '<p:sldId id="'+(256+i)+'" r:id="rId'+(3+i)+'"/>'}).join('')+'</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>';
 var PM='application/vnd.openxmlformats-officedocument.presentationml.',files=[
  {path:'[Content_Types].xml',text:ocTypes([['/ppt/presentation.xml',PM+'presentation.main+xml'],['/ppt/slideMasters/slideMaster1.xml',PM+'slideMaster+xml'],['/ppt/slideLayouts/slideLayout1.xml',PM+'slideLayout+xml'],['/ppt/theme/theme1.xml','application/vnd.openxmlformats-officedocument.theme+xml'],['/ppt/presProps.xml',PM+'presProps+xml'],['/ppt/viewProps.xml',PM+'viewProps+xml'],['/ppt/tableStyles.xml',PM+'tableStyles+xml'],OC_CORE_T].concat(slides.map(function(_,i){return ['/ppt/slides/slide'+(i+1)+'.xml',PM+'slide+xml']})))},
  {path:'_rels/.rels',text:ocRels([['officeDocument','ppt/presentation.xml'],[OC_PKG+'/metadata/core-properties','docProps/core.xml']])},
  {path:'ppt/presentation.xml',text:pres},
  {path:'ppt/_rels/presentation.xml.rels',text:ocRels([['slideMaster','slideMasters/slideMaster1.xml'],['theme','theme/theme1.xml']].concat(slides.map(function(_,i){return ['slide','slides/slide'+(i+1)+'.xml']}),[['presProps','presProps.xml'],['viewProps','viewProps.xml'],['tableStyles','tableStyles.xml']]))},
  {path:'ppt/presProps.xml',text:OC_XML+'<p:presentationPr'+NS+'/>'},{path:'ppt/viewProps.xml',text:OC_XML+'<p:viewPr'+NS+'/>'},
  {path:'ppt/tableStyles.xml',text:OC_XML+'<a:tblStyleLst xmlns:a="'+A+'" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>'},
  {path:'ppt/slideMasters/slideMaster1.xml',text:master},{path:'ppt/slideMasters/_rels/slideMaster1.xml.rels',text:ocRels([['slideLayout','../slideLayouts/slideLayout1.xml'],['theme','../theme/theme1.xml']])},
  {path:'ppt/slideLayouts/slideLayout1.xml',text:layout},{path:'ppt/slideLayouts/_rels/slideLayout1.xml.rels',text:ocRels([['slideMaster','../slideMasters/slideMaster1.xml']])},
  {path:'ppt/theme/theme1.xml',text:theme},{path:'docProps/core.xml',text:ocCore(title)}];
 slides.forEach(function(s,i){files.push({path:'ppt/slides/slide'+(i+1)+'.xml',text:s},{path:'ppt/slides/_rels/slide'+(i+1)+'.xml.rels',text:ocRels([['slideLayout','../slideLayouts/slideLayout1.xml']].concat(ocPicked(deck[i]).map(function(p,k){return ['image','../media/'+ocPicFile(i,k,p)]})))});
  ocPicked(deck[i]).forEach(function(p,k){files.push({path:'ppt/media/'+ocPicFile(i,k,p),bytes:p.file.bytes})})});
 return vtZip(files)}
/* ---------- PDF (ISO 32000-1) with the built-in Helvetica fonts, A4. */
/* Helvetica and Helvetica-Bold widths for characters 32 to 126, in thousandths of the font size (Adobe's metrics). */
var OC_HW=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
var OC_HWB=[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
/* widths above 126: punctuation from the metrics, accented letters as their base letter */
var OC_HX={128:[556,556],130:[222,278],132:[333,500],133:[1000,1000],134:[556,556],135:[556,556],137:[1000,1000],145:[222,278],146:[222,278],147:[333,500],148:[333,500],149:[350,350],150:[556,556],151:[1000,1000],153:[1000,1000],160:[278,278],169:[737,737],171:[556,556],174:[737,737],176:[400,400],183:[278,278],187:[556,556],198:[1000,1000],215:[584,584],223:[611,611],230:[889,889],247:[584,584]};
function ocCw(c,bold){if(c>=32&&c<=126)return (bold?OC_HWB:OC_HW)[c-32];if(OC_HX[c])return OC_HX[c][bold?1:0];
 if(c>=192&&c<=255){var b=String.fromCharCode(c).normalize('NFD').charCodeAt(0);if(b>=32&&b<=126)return (bold?OC_HWB:OC_HW)[b-32]}return 556}
var OC_WIN={8364:128,8218:130,402:131,8222:132,8230:133,8224:134,8225:135,710:136,8240:137,352:138,8249:139,338:140,381:142,8216:145,8217:146,8220:147,8221:148,8226:149,8211:150,8212:151,732:152,8482:153,353:154,8250:155,339:156,382:158,376:159};
/* text to WinAnsi codes; a character the built-in fonts cannot show becomes "?" and is counted */
function ocWin(t,miss){var out=[];Array.from(String(t==null?'':t).replace(/\u2192/g,'->').replace(/[\u00a0\u2009\u202f]/g,' ').replace(/\t/g,' ')).forEach(function(ch){var c=ch.codePointAt(0);
 if(c>=32&&c<127)out.push(c);else if(c>=160&&c<256)out.push(c);else if(OC_WIN[c])out.push(OC_WIN[c]);else if(c===10)out.push(32);else if(c>=32){out.push(63);if(miss)miss.n++}});return out}
function ocW(codes,size,bold){var w=0;codes.forEach(function(c){w+=ocCw(c,bold)});return w*size/1000}
function ocPdfStr(codes){return '('+codes.map(function(c){return c===40||c===41||c===92?'\\'+String.fromCharCode(c):c>=32&&c<127?String.fromCharCode(c):'\\'+('00'+c.toString(8)).slice(-3)}).join('')+')'}
function toPdf(B,title){B=ocPrep(B,false);var miss={n:0},PW=595.28,PH=841.89,M=56,TW=PW-2*M,pages=[],ops=null,y=0;
 var newPage=function(){ops=[];ops.links=[];ops.pics=[];pages.push(ops);y=PH-M};newPage();
 /* segments of {t, b (bold), u (address)} wrap word by word into lines that fit the width */
 var lines=function(segs,size,width){var out=[],line=[],lw=0;segs.forEach(function(sg){String(sg.t).split(/(\s+)/).forEach(function(w){if(!w)return;var c=ocWin(w,miss);
  if(/^\s+$/.test(w)){if(line.length){line.push({c:[32],b:sg.b,u:sg.u});lw+=ocW([32],size,sg.b)}return}var ww=ocW(c,size,sg.b);
  while(ww>width&&c.length>1){var k=c.length;while(k>1&&ocW(c.slice(0,k),size,sg.b)>width-lw)k--;if(lw>0&&k<c.length&&ocW(c.slice(0,k),size,sg.b)<width/3){out.push(line);line=[];lw=0;continue}
   line.push({c:c.slice(0,k),b:sg.b,u:sg.u});out.push(line);line=[];lw=0;c=c.slice(k);ww=ocW(c,size,sg.b)}
  if(lw+ww>width&&line.length){while(line.length&&line[line.length-1].c.length===1&&line[line.length-1].c[0]===32)line.pop();out.push(line);line=[];lw=0}
  line.push({c:c,b:sg.b,u:sg.u});lw+=ww})});if(line.length)out.push(line);return out};
 var put=function(segs,size,indent,before,bullet){var ls=lines(segs,size,TW-indent),lh=size*1.35;y-=before;
  ls.forEach(function(l,i){if(y-lh<M+20)newPage();y-=lh;var x=M+indent;
   if(i===0&&bullet)ops.push('BT /F1 '+size+' Tf '+(M+indent-11).toFixed(2)+' '+y.toFixed(2)+' Td '+ocPdfStr([149])+' Tj ET');
   l.forEach(function(sg){var w=ocW(sg.c,size,sg.b),show='BT /F'+(sg.b?2:1)+' '+size+' Tf '+x.toFixed(2)+' '+y.toFixed(2)+' Td '+ocPdfStr(sg.c)+' Tj ET',last=ops.links[ops.links.length-1];
    ops.push(sg.u?PDF_LINK[0]+' '+show+' '+PDF_LINK[1]:show);
    if(sg.u&&last&&last.url===sg.u&&last.y===y&&last.x1===x)last.x1=x+w;else if(sg.u)ops.links.push({url:sg.u,x0:x,x1:x+w,y:y,size:size});x+=w})})};
 var pic=function(p){var z=ocPicSize(p.file,TW);if(y-z.h-8<M+20)newPage();y-=z.h+8;ops.pics.push(p.pdf);ops.push('q '+z.w.toFixed(2)+' 0 0 '+z.h.toFixed(2)+' '+M+' '+y.toFixed(2)+' cm /Im'+ops.pics.length+' Do Q')};
 B.forEach(function(b){if(b.h){if(y<M+120)newPage();put([{t:b.text,b:true}],b.h===1?20:b.h===2?15:12.5,0,b.h===1?0:12)}
  else if(b.p!=null)put(ocSegs(b.p),10.5,0,4);else if(b.pic)pic(b.pic);
  else if(b.ul)b.ul.forEach(function(x){put(ocSegs(x),10.5,14,3,true)});
  else if(b.table){put([{t:b.table.head.join(' \u00b7 '),b:true}],9,0,4);b.table.rows.forEach(function(r,i){var rest=r.slice(1).filter(function(x){return x!==''&&x!=null});put(ocSegs(r[0],(b.links||[])[i],true).concat(rest.length?ocSegs('  '+rest.join(' \u00b7 ')):[]),10,14,3,true)})}});
 var N=pages.length,objs=[],tcodes=ocWin(title);
 var hexTitle='<FEFF'+Array.from(String(title)).map(function(ch){var c=ch.codePointAt(0),u=c>0xffff?[0xd800+((c-0x10000)>>10),0xdc00+((c-0x10000)&1023)]:[c];return u.map(function(x){return ('000'+x.toString(16)).slice(-4).toUpperCase()}).join('')}).join('')+'>';
 objs[1]='<< /Type /Catalog /Pages 2 0 R >>';objs[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';objs[4]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
 objs[5]='<< /Title '+hexTitle+' /Producer (ThoughtKnot) >>';var kids=[],add=function(v){objs.push(v);return objs.length-1};
 pages.forEach(function(o,i){var pn=add(null),cn=add(null),foot=ocWin('Page '+(i+1)+' of '+N),tl=tcodes.slice(0,90);
  o.links.forEach(function(l){o.push(pdfUnder(l))});
  o.push('BT /F1 8 Tf '+M+' 30 Td '+ocPdfStr(tl)+' Tj ET','BT /F1 8 Tf '+(PW-M-ocW(foot,8)).toFixed(2)+' 30 Td '+ocPdfStr(foot)+' Tj ET');var s=o.join('\n');
  objs[pn]='<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>'+pdfPicNames(o.pics.map(function(p){return add({dict:p.dict,bytes:p.bytes})}))+' >>'+pdfAnnots(o.links.map(function(l){return add(pdfLinkObj(l))}))+' /Contents '+cn+' 0 R >>';objs[cn]={dict:'',bytes:pdfAscii(s)};kids.push(pn+' 0 R')});
 objs[2]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+N+' >>';
 var bytes=pdfBytes('1.4',objs.slice(1),'/Root 1 0 R /Info 5 0 R');bytes.missing=miss.n;return bytes}
/* ---------- save and the Export dialog row. */
var OC_FMT={docx:'Word',pdf:'PDF',pptx:'PowerPoint'};
function officeFile(scope,fmt){return officeOf(xBlocks(scope),xName(scope),fmt)}
/* the file made from blocks that are ready: their pictures are read (34f) */
function officeOf(B,name,fmt){var c=citeInfo(B);
 var data=fmt==='docx'?toDocx(B,name,c&&c.style==='footnotes'?c.refs:null):fmt==='pptx'?toPptx(B,name):toPdf(B,name);var m=data.missing||0;return {name:name+'.'+fmt,data:data,missing:m,note:m?m+' character'+(m===1?'':'s')+' outside Western European letters show as "?" in the PDF.':''}}
function officeSave(scope,fmt){var f,C=window.claude;
 return Promise.resolve(officeFile(scope,fmt)).then(function(x){f=x;return C&&C.use?C.use('downloads'):null}).then(function(D){if(!D||!D.save){toast('Saving files is not available here. Open the app in a browser to save a '+OC_FMT[fmt]+' file.');return}
  return D.save({filename:f.name,data:f.data}).then(function(r){toast((r&&r.status==='delivered'?'Sent.':'Saved '+f.name+'.')+(f.note?' '+f.note:''))},
   function(e){if(e&&e.code==='declined')return;if(e&&e.code==='host_unavailable'){toast('This app cannot save files. Open it in a browser to save.');return}toast('The '+OC_FMT[fmt]+' file could not be saved ('+((e&&e.code)||'error')+').')})})}
function officeRow(scope){var b=function(label,fmt){return h('button',{class:'btn',type:'button',onclick:function(){Promise.resolve().then(function(){return officeSave(scope,fmt)}).catch(handleErr)},text:label})};
 return h('div',{class:'row',style:'margin-top:8px'},b('Word (.docx)','docx'),b('PDF (.pdf)','pdf'),b('Slides (.pptx)','pptx'))}
/* test hook: only under the mock runtime */
if(window.__calls&&window.__store)window.__office={file:function(scope,fmt){return Promise.resolve(officeFile(scope,fmt)).then(function(f){return {name:f.name,missing:f.missing,tagged:!!f.tagged,note:f.note||'',bytes:Array.from(f.data)}})},slides:ocSlides};
