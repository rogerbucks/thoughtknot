/* ---------- accessible PDF: tagged, with embedded fonts for every script (spec/33). ---------- */
/* The PDF is tagged for screen readers (PDF/UA-1): headings, paragraphs, lists and real tables in reading order.
 Text is shaped by HarfBuzz and laid out right to left where it should be. Each font is embedded as a subset.
 The fonts, HarfBuzz and bidi-js are files beside the page, so nothing is fetched from anywhere else.
 If they cannot load, the basic PDF is saved instead and the message says so. */
var PDF_PACK=null;
function pdfAsset(name){if(window.__pdfAsset)return Promise.resolve(window.__pdfAsset(name));
 return fetch('pdf/'+name).then(function(r){if(!r.ok)throw new Error('pdf/'+name+': '+r.status);return r.arrayBuffer()})}
function pdfBidi(){if(window.bidi_js)return Promise.resolve(window.bidi_js());
 return new Promise(function(ok,no){var s=document.createElement('script');s.src='pdf/bidi.min.js';s.onload=function(){window.bidi_js?ok(window.bidi_js()):no(new Error('bidi-js did not load'))};s.onerror=function(){no(new Error('bidi-js did not load'))};document.head.appendChild(s)})}
/* HarfBuzz through its C API: memory is managed by hand, and each call reads fresh views. */
function pdfHb(shapeBuf,subBuf){var mem,grow=function(size){var need=Math.ceil((size-mem.buffer.byteLength)/65536);try{if(need>0)mem.grow(need);return 1}catch(e){return 0}};
 var env={_emscripten_runtime_keepalive_clear:function(){},_abort_js:function(){throw new Error('HarfBuzz stopped')},_setitimer_js:function(){return 0},emscripten_resize_heap:function(s){return grow(s)}};
 return Promise.all([WebAssembly.instantiate(shapeBuf,{env:env,wasi_snapshot_preview1:{proc_exit:function(){}}}),WebAssembly.instantiate(subBuf,{})]).then(function(r){
  var x=r[0].instance.exports,y=r[1].instance.exports;mem=x.memory;x.__wasm_call_ctors();y._initialize();return {x:x,y:y}})}
function pdfPut(w,bytes){var p=w.malloc(bytes.length||1);new Uint8Array(w.memory.buffer,p,bytes.length).set(bytes);return p}
function pdfFace(w,bytes){var p=pdfPut(w,bytes),blob=w.hb_blob_create(p,bytes.length,0,0,0),f=w.hb_face_create(blob,0);w.hb_blob_destroy(blob);w.free(p);return f}
function pdfLoad(){if(PDF_PACK)return PDF_PACK;
 PDF_PACK=Promise.all([pdfAsset('fonts.json'),pdfAsset('harfbuzz.wasm'),pdfAsset('harfbuzz-subset.wasm'),pdfBidi()]).then(function(r){
  var man=JSON.parse(new TextDecoder().decode(r[0]));return pdfHb(r[1],r[2]).then(function(hb){return {man:man,hb:hb,bidi:r[3],fonts:{}}})});
 PDF_PACK.catch(function(){PDF_PACK=null});return PDF_PACK}
/* the fonts a text needs, by the ranges each covers; the order of the list is the fallback order */
function pdfCovers(f,cp){var r=f.ranges,lo=0,hi=r.length-1;while(lo<=hi){var m=(lo+hi)>>1;if(cp<r[m][0])hi=m-1;else if(cp>r[m][1])lo=m+1;else return true}return false}
function pdfFontFor(pk,cp,prev){if(prev&&pdfCovers(prev,cp))return prev;for(var i=0;i<pk.man.fonts.length;i++)if(pdfCovers(pk.man.fonts[i],cp))return pk.man.fonts[i];return null}
function pdfNeed(pk,list){var want={};list.forEach(function(k){want[k]=1});return Promise.all(Object.keys(want).filter(function(k){return !pk.fonts[k]}).map(function(k){var p=k.split('|'),e=pk.man.fonts.find(function(f){return f.id===p[0]}),
 file=e.files[p[1]]||e.files['400'];return pdfAsset(file).then(function(buf){var x=pk.hb.x,bytes=new Uint8Array(buf),face=pdfFace(x,bytes),font=x.hb_font_create(face),upem=x.hb_face_get_upem(face);x.hb_font_set_scale(font,upem,upem);
  pk.fonts[k]={key:k,id:p[0],name:e.name||'',w:+p[1],synth:p[1]==='700'&&!e.files['700'],bytes:bytes,face:face,font:font,upem:upem,uni:{},used:{},adv:{}}})}))}
/* shapes one run: glyph ids, advances and offsets in font units, and the cluster each came from */
function pdfShape(pk,F,text,rtl){var x=pk.hb.x,buf=x.hb_buffer_create(),u=new Uint16Array(text.length);for(var i=0;i<text.length;i++)u[i]=text.charCodeAt(i);
 var p=x.malloc(u.length*2||2);new Uint16Array(x.memory.buffer,p,u.length).set(u);x.hb_buffer_add_utf16(buf,p,u.length,0,u.length);x.free(p);
 x.hb_buffer_set_direction(buf,rtl?5:4);x.hb_buffer_guess_segment_properties(buf);x.hb_shape(F.font,buf,0,0);
 var n=x.hb_buffer_get_length(buf),inf=new Uint32Array(x.memory.buffer,x.hb_buffer_get_glyph_infos(buf,0),n*5).slice(),pos=new Int32Array(x.memory.buffer,x.hb_buffer_get_glyph_positions(buf,0),n*5).slice(),out=[];
 for(var j=0;j<n;j++)out.push({g:inf[j*5],cl:inf[j*5+2],ax:pos[j*5],xo:pos[j*5+2],yo:pos[j*5+3]});x.hb_buffer_destroy(buf);return out}
function pdfAdv(pk,F,g){if(F.adv[g]==null)F.adv[g]=pk.hb.x.hb_font_get_glyph_h_advance(F.font,g);return F.adv[g]}
/* ---------- text layout: fonts per character, bidi levels, line breaks, runs in visual order. */
/* spaces, marks, joiners, digits and punctuation stay in the font of the text around them */
var PDF_KEEP=/[\s\d\p{M}\p{P}\u200c\u200d\ufe00-\ufe0f]/u;
function pdfChars(pk,segs){var text='',props=[],prev=null,missing=0;segs.forEach(function(sg){var t=String(sg.t==null?'':sg.t).replace(/[\t\n\r]+/g,' '),link=sg.u?{url:sg.u}:null;
 Array.from(t).forEach(function(ch){var cp=ch.codePointAt(0),f=pdfFontFor(pk,cp,PDF_KEEP.test(ch)?prev:null),miss=!f;
  if(miss){missing++;f=pk.man.fonts[0]}prev=f;for(var k=0;k<ch.length;k++)props.push({f:f.id,b:!!sg.b,miss:miss,ch:ch,u:link});text+=ch})});return {text:text,props:props,missing:missing}}
function pdfKey(pk,id,b){return id+'|'+(b?'700':'400')}
/* splits [a, b) of a paragraph into runs of one font, weight, bidi level and link */
function pdfRuns(pk,P,a,b){var out=[],cur=null;for(var i=a;i<b;i++){var pr=P.props[i],lv=P.levels[i],key=pdfKey(pk,pr.f,pr.b);
 if(cur&&cur.key===key&&cur.lv===lv&&cur.miss===pr.miss&&cur.u===pr.u){cur.b=i+1;continue}cur={key:key,lv:lv,miss:pr.miss,u:pr.u,a:i,b:i+1};out.push(cur)}return out}
function pdfRunGlyphs(pk,P,r){var F=pk.fonts[r.key],t=P.text.slice(r.a,r.b);
 if(r.miss){var q=pdfShape(pk,F,'?',false)[0];return Array.from(t).map(function(){return {g:q.g,cl:0,ax:q.ax,xo:0,yo:0}})}return pdfShape(pk,F,t,r.lv%2===1)}
function pdfWidth(pk,P,a,b,size){var w=0;pdfRuns(pk,P,a,b).forEach(function(r){var F=pk.fonts[r.key];pdfRunGlyphs(pk,P,r).forEach(function(g){w+=g.ax*size/F.upem})});return w}
/* a paragraph laid out into lines that fit `width`; each line is a list of shaped runs in visual order */
function pdfPara(pk,segs,size,width){var P=pdfChars(pk,segs);if(!P.text)return {lines:[],missing:0,rtl:false};
 var lv=pk.bidi.getEmbeddingLevels(P.text);P.levels=lv.levels;var base=(lv.paragraphs[0]||{level:0}).level;
 var seg=typeof Intl!=='undefined'&&Intl.Segmenter?new Intl.Segmenter(undefined,{granularity:'word'}):null,atoms=[];
 if(seg)for(var it of seg.segment(P.text))atoms.push({a:it.index,b:it.index+it.segment.length,sp:/^\s+$/.test(it.segment)});
 else P.text.split(/(\s+)/).reduce(function(at,s){if(s)atoms.push({a:at,b:at+s.length,sp:/^\s+$/.test(s)});return at+s.length},0);
 var graph=typeof Intl!=='undefined'&&Intl.Segmenter?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null,lines=[],la=null,lw=0,lb=0;
 var flush=function(){if(la!=null)lines.push({a:la,b:lb});la=null;lw=0};
 atoms.forEach(function(at){var w=pdfWidth(pk,P,at.a,at.b,size);if(at.sp){if(la!=null){lw+=w;}return}
  if(la!=null&&lw+w>width)flush();
  if(w>width){var parts=[];if(graph)for(var g of graph.segment(P.text.slice(at.a,at.b)))parts.push([at.a+g.index,at.a+g.index+g.segment.length]);else for(var k=at.a;k<at.b;k++)parts.push([k,k+1]);
   parts.forEach(function(pp){var pw=pdfWidth(pk,P,pp[0],pp[1],size);if(la!=null&&lw+pw>width)flush();if(la==null){la=pp[0];lw=0}lw+=pw;lb=pp[1]});return}
  if(la==null){la=at.a;lw=0}lw+=w;lb=at.b});flush();
 return {rtl:base%2===1,missing:P.missing,lines:lines.map(function(l){var runs=pdfRuns(pk,P,l.a,l.b);
  /* UAX #9 rule L2: from the highest level down to the lowest odd one, reverse each stretch at that level or higher */
  var hi=0,lo=99;runs.forEach(function(r){hi=Math.max(hi,r.lv);if(r.lv%2)lo=Math.min(lo,r.lv)});
  for(var k=hi;k>=lo&&k>0;k--){var i=0;while(i<runs.length){if(runs[i].lv>=k){var j=i;while(j<runs.length&&runs[j].lv>=k)j++;var rev=runs.slice(i,j).reverse();runs.splice.apply(runs,[i,j-i].concat(rev));i=j}else i++}}
  var w=0;runs.forEach(function(r){var F=pk.fonts[r.key];r.text=P.text.slice(r.a,r.b);r.gl=pdfRunGlyphs(pk,P,r);r.rtl=r.lv%2===1;r.w=r.gl.reduce(function(s,g){return s+g.ax*size/F.upem},0);w+=r.w});
  return {runs:runs,w:w}})}}
/* ---------- PDF objects and bytes. */
function pdfHex16(s){var o='<FEFF';for(var i=0;i<s.length;i++)o+=('000'+s.charCodeAt(i).toString(16)).slice(-4).toUpperCase();return o+'>'}
function pdfAscii(s){var b=new Uint8Array(s.length);for(var i=0;i<s.length;i++)b[i]=s.charCodeAt(i)&255;return b}
function pdfDeflate(bytes){if(typeof CompressionStream==='undefined')return Promise.resolve(null);
 var cs=new CompressionStream('deflate'),w=cs.writable.getWriter();w.write(bytes);w.close();return new Response(cs.readable).arrayBuffer().then(function(b){return new Uint8Array(b)})}
/* the subset of one font: only the glyphs used, keeping their ids, without layout tables */
function pdfSubset(pk,F){var y=pk.hb.y,face=pdfFace(y,F.bytes),input=y.hb_subset_input_create_or_fail(),gs=y.hb_subset_input_glyph_set(input);
 Object.keys(F.used).forEach(function(g){y.hb_set_add(gs,+g)});y.hb_subset_input_set_flags(input,y.hb_subset_input_get_flags(input)|0x1|0x2);
 var drop=y.hb_subset_input_set(input,3);['GSUB','GPOS','GDEF','BASE','JSTF','MATH','COLR','CPAL','kern','DSIG','STAT','meta'].forEach(function(t){y.hb_set_add(drop,(t.charCodeAt(0)<<24|t.charCodeAt(1)<<16|t.charCodeAt(2)<<8|t.charCodeAt(3))>>>0)});
 var out=y.hb_subset_or_fail(face,input);if(!out)throw new Error('The font '+F.id+' could not be subset.');
 var blob=y.hb_face_reference_blob(out),lp=y.malloc(4),d=y.hb_blob_get_data(blob,lp),n=new Uint32Array(y.memory.buffer,lp,1)[0],bytes=new Uint8Array(y.memory.buffer,d,n).slice();
 y.free(lp);y.hb_blob_destroy(blob);y.hb_face_destroy(out);y.hb_subset_input_destroy(input);y.hb_face_destroy(face);return bytes}
/* metrics for the font descriptor, read from the head, hhea and OS/2 tables */
function pdfMetrics(bytes,upem){var dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),n=dv.getUint16(4),t={};
 for(var i=0;i<n;i++){var o=12+i*16;t[String.fromCharCode(bytes[o],bytes[o+1],bytes[o+2],bytes[o+3])]=dv.getUint32(o+8)}
 var s=function(v){return Math.round(v*1000/upem)},m={bbox:[0,-250,1000,1000],asc:800,desc:-200,cap:700};
 if(t.head!=null)m.bbox=[s(dv.getInt16(t.head+36)),s(dv.getInt16(t.head+38)),s(dv.getInt16(t.head+40)),s(dv.getInt16(t.head+42))];
 if(t.hhea!=null){m.asc=s(dv.getInt16(t.hhea+4));m.desc=s(dv.getInt16(t.hhea+6))}
 if(t['OS/2']!=null&&dv.getUint16(t['OS/2'])>=2)m.cap=s(dv.getInt16(t['OS/2']+88));return m}
function pdfToUnicode(F){var ids=Object.keys(F.uni).map(Number).sort(function(a,b){return a-b}),out=['/CIDInit /ProcSet findresource begin','12 dict begin','begincmap','/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def','/CMapName /Adobe-Identity-UCS def','/CMapType 2 def','1 begincodespacerange','<0000> <FFFF>','endcodespacerange'];
 for(var i=0;i<ids.length;i+=100){var part=ids.slice(i,i+100);out.push(part.length+' beginbfchar');part.forEach(function(g){var s=F.uni[g],hx='';for(var k=0;k<s.length;k++)hx+=('000'+s.charCodeAt(k).toString(16)).slice(-4);out.push('<'+('000'+g.toString(16)).slice(-4)+'> <'+hx+'>')});out.push('endbfchar')}
 out.push('endcmap','CMapName currentdict /CMap defineresource pop','end','end');return out.join('\n')}
/* ---------- the tagged document. */
function toPdfTagged(pk,B,title){B=ocPrep(B,false);var PW=595.28,PH=841.89,M=56,TW=PW-2*M,pages=[],pg=null,y=0,missing=0,fontRes={},nRes=0,els=[],anyRtl=false;
 var lang=String((document.documentElement&&document.documentElement.lang)||navigator.language||'en');
 var el=function(type,parent,attrs){var e={type:type,parent:parent,kids:[],attrs:attrs||''};els.push(e);if(parent)parent.kids.push(e);return e};
 var doc=el('Document',null);
 var newPage=function(){pg={ops:[],mcid:[],links:[],pics:[]};pages.push(pg);y=PH-M};newPage();
 var res=function(k){if(!fontRes[k])fontRes[k]='F'+(++nRes);return fontRes[k]};
 var openMc=function(e){var id=pg.mcid.length;pg.mcid.push(e);e.kids.push({pg:pages.length-1,mcid:id});pg.ops.push('/'+e.type+' <</MCID '+id+'>> BDC')};
 var art=function(ops){pg.ops.push('/Artifact BMC');pg.ops.push.apply(pg.ops,ops);pg.ops.push('EMC')};
 /* one shaped line at (x, y), inside the marked content of `e`. A link leaves that content for a Link element of its
  own, which also holds the place to press, and comes back after it. */
 var drawLine=function(line,x,size,e){line.runs.forEach(function(r){if(!r.u||!e){drawRun(r,x,size);x+=r.w;return}
  pg.ops.push('EMC');var link=r.u.el||(r.u.el=el('Link',e)),at={url:r.u.url,x0:x,x1:x+r.w,y:y,size:size,el:link,say:r.text};openMc(link);pg.ops.push(PDF_LINK[0]);drawRun(r,x,size);pg.ops.push(PDF_LINK[1],'EMC');
  art([pdfUnder(at)]);pg.links.push(at);link.kids.push({pg:pages.length-1,link:at});openMc(e);x+=r.w})};
 /* one run: glyph positions from HarfBuzz, ActualText where needed */
 var drawRun=function(r,x,size){var F=pk.fonts[r.key],sc=size/F.upem,arr=[],ops=[];
  var cls={};r.gl.forEach(function(g){(cls[g.cl]=cls[g.cl]||[]).push(g)});var starts=Object.keys(cls).map(Number).sort(function(a,b){return a-b}),actual=r.rtl||r.miss;
  starts.forEach(function(c,i){var t=r.text.slice(c,i+1<starts.length?starts[i+1]:r.text.length),gs=cls[c];if(gs.length!==1)actual=true;
   gs.forEach(function(g,k){if(g.g===0)actual=true;var u=k===0&&!r.miss?t:'';if(F.uni[g.g]==null){if(u)F.uni[g.g]=u}else if(F.uni[g.g]!==u&&u)actual=true;F.used[g.g]=1})});
  if(actual)ops.push('/Span <</ActualText '+pdfHex16(r.text)+'>> BDC');
  ops.push('BT /'+res(r.key)+' '+size+' Tf '+(F.synth?'2 Tr '+(size*0.03).toFixed(3)+' w ':'')+x.toFixed(2)+' '+y.toFixed(2)+' Td');
  /* pos is where the text cursor is, pen where HarfBuzz puts the next glyph, both in thousandths of the font size */
  var flushArr=function(){if(arr.length)ops.push('['+arr.join(' ')+'] TJ');arr=[]},pos=0,pen=0,k1=1000/F.upem;
  r.gl.forEach(function(g){var W=pdfAdv(pk,F,g.g)*k1,d=pen+g.xo*k1,shift=d-pos,hex='<'+('000'+g.g.toString(16)).slice(-4)+'>';
   if(g.yo){flushArr();ops.push((g.yo*sc).toFixed(2)+' Ts')}
   if(Math.abs(shift)>0.01)arr.push((-shift).toFixed(1));arr.push(hex);pos=d+W;pen+=g.ax*k1;
   if(g.yo){flushArr();ops.push('0 Ts')}});
  flushArr();ops.push((F.synth?'0 Tr ':'')+'ET');if(actual)ops.push('EMC');pg.ops.push.apply(pg.ops,ops)};
 var keys=function(L){L.lines.forEach(function(l){l.runs.forEach(function(r){res(r.key)})})};
 /* a block of lines tagged as `e`; a page break closes its marked content and opens it again on the next page */
 var flow=function(e,L,size,indent,lead,bullet){var lh=size*1.4,open=false;keys(L);missing+=L.missing;if(L.rtl)anyRtl=true;y-=lead;
  L.lines.forEach(function(l,i){if(y-lh<M+24){if(open)pg.ops.push('EMC');open=false;newPage()}y-=lh;
   if(i===0&&bullet){var lb=el('Lbl',e.parent);e.parent.kids.splice(e.parent.kids.indexOf(lb),1);e.parent.kids.splice(e.parent.kids.indexOf(e),0,lb);openMc(lb);drawLine(bullet.lines[0],L.rtl?M+TW-indent+5:M+indent-11,size);pg.ops.push('EMC')}
   if(!open){openMc(e);open=true}var x=L.rtl?M+TW-indent-l.w:M+indent;drawLine(l,x,size,e)});if(open)pg.ops.push('EMC')};
 var lay=function(segs,size,width){return pdfPara(pk,segs,size,width)};
 var bulletL=lay([{t:'\u2022'}],10.5,50);
 var heads=null;
 /* a table with a header row; borders and fills are artifacts, and the header repeats as one after a page break */
 var table=function(b){var t=el('Table',doc),n=b.table.head.length,ws=b.table.head.map(function(_,i){return n<2?TW:i===0?TW*0.4:TW*0.6/(n-1)}),size=9.5,lh=size*1.4,pad=4;
  var layRow=function(cells,bold,lead){return cells.map(function(c,i){return lay(bold?[{t:c,b:bold}]:ocSegs(c,i?null:lead),size,ws[i]-2*pad)})};
  var drawRow=function(cells,lays,tr,kind,asArtifact){var hgt=Math.max.apply(null,lays.map(function(L){return L.lines.length}))*lh+2*pad,x=M,top=y;
   art([kind==='TH'?'0.94 g '+M.toFixed(2)+' '+(top-hgt).toFixed(2)+' '+TW.toFixed(2)+' '+hgt.toFixed(2)+' re f 0 g':'','0.75 G 0.5 w'].concat(ws.map(function(w,i){var cx=M+ws.slice(0,i).reduce(function(s,v){return s+v},0);return cx.toFixed(2)+' '+(top-hgt).toFixed(2)+' '+w.toFixed(2)+' '+hgt.toFixed(2)+' re S'})).concat(['0 G']).filter(Boolean));
   lays.forEach(function(L,i){var cell=asArtifact?null:el(kind,tr,kind==='TH'?'/A << /O /Table /Scope /Column >>':'');keys(L);missing+=asArtifact?0:L.missing;var yy=top-pad;
    if(cell&&L.lines.length)openMc(cell);if(asArtifact)pg.ops.push('/Artifact <</Type /Pagination>> BDC');
    L.lines.forEach(function(l){yy-=lh;var keep=y;y=yy+size*0.3;drawLine(l,x+pad+(L.rtl?ws[i]-2*pad-l.w:0),size,cell);y=keep});
    if((cell&&L.lines.length)||asArtifact)pg.ops.push('EMC');x+=ws[i]});y=top-hgt};
  heads=layRow(b.table.head,true);var hh=Math.max.apply(null,heads.map(function(L){return L.lines.length}))*lh+2*pad;
  if(y-hh-30<M+24)newPage();y-=6;var thr=el('TR',t);drawRow(b.table.head,heads,thr,'TH',false);
  b.table.rows.forEach(function(r,i){var L=layRow(r,false,(b.links||[])[i]),rh=Math.max.apply(null,L.map(function(x){return x.lines.length}))*lh+2*pad;
   if(y-rh<M+24){newPage();drawRow(b.table.head,heads,null,'TH',true)}drawRow(r,L,el('TR',t),'TD',false)});y-=4};
 var figure=function(p){var z=ocPicSize(p.file,TW);if(y-z.h-8<M+24)newPage();y-=z.h+8;pg.pics.push(p.pdf);
  var f=el('Figure',doc,'/Alt '+pdfHex16(ocPicSay(p))+' /A << /O /Layout /Placement /Block /BBox ['+[M,y,M+z.w,y+z.h].map(function(v){return v.toFixed(2)}).join(' ')+'] >>');
  openMc(f);pg.ops.push('q '+z.w.toFixed(2)+' 0 0 '+z.h.toFixed(2)+' '+M+' '+y.toFixed(2)+' cm /Im'+pg.pics.length+' Do Q','EMC')};
 B.forEach(function(b){if(b.h){var lv=Math.min(b.h,3),L=lay([{t:b.text,b:true}],b.h===1?20:b.h===2?15:12.5,TW);if(y<M+120&&b.h>1)newPage();flow(el('H'+lv,doc),L,b.h===1?20:b.h===2?15:12.5,0,b.h===1?0:12)}
  else if(b.p!=null)flow(el('P',doc),lay(ocSegs(b.p),10.5,TW),10.5,0,4);
  else if(b.pic)figure(b.pic);
  else if(b.ul){var l=el('L',doc);b.ul.forEach(function(x){var li=el('LI',l),body=el('LBody',li);flow(body,lay(ocSegs(x),10.5,TW-14),10.5,14,3,bulletL)})}
  else if(b.table)table(b)});
 /* footers are artifacts: the title and "Page n of N" */
 var N=pages.length,tl=lay([{t:String(title).slice(0,90)}],8,TW*0.7);keys(tl);pages.forEach(function(p,i){pg=p;var keep=y;y=30;pg.ops.push('/Artifact <</Type /Pagination /Subtype /Footer>> BDC');
  if(tl.lines[0])drawLine(tl.lines[0],M,8);var f=lay([{t:'Page '+(i+1)+' of '+N}],8,TW);keys(f);drawLine(f.lines[0],PW-M-f.lines[0].w,8);pg.ops.push('EMC');y=keep});
 return pdfWrite(pk,{pages:pages,els:els,doc:doc,fontRes:fontRes,title:title,lang:lang,PW:PW,PH:PH}).then(function(bytes){bytes.missing=missing;bytes.tagged=true;return bytes})}
/* writes the objects; streams are compressed with Flate where the browser can */
function pdfWrite(pk,D){var objs=[],add=function(v){objs.push(v);return objs.length},ref=function(n){return n+' 0 R'};
 var cat=add(null),pagesN=add(null),root=add(null),ptree=add(null),meta=add(null),info=add(null);
 var fontN={},fonts=Object.keys(D.fontRes);
 var streams=[],stream=function(dict,bytes,raw){var n=add(null);streams.push({n:n,dict:dict,bytes:bytes,raw:raw});return n};
 fonts.forEach(function(k,ix){var F=pk.fonts[k],sub=pdfSubset(pk,F),m=pdfMetrics(sub,F.upem),tagp=String.fromCharCode(65+ix%26,65+(ix*7)%26,65+(ix*3+5)%26,65+(ix*11+2)%26,65+(ix*5+9)%26,65+(ix*13+4)%26),
  name=tagp+'+'+(F.name?F.name.replace(/[^A-Za-z0-9]/g,''):'NotoSans'+F.id.charAt(0).toUpperCase()+F.id.slice(1))+(F.w===700?'-Bold':'-Regular');
  var ff=stream('/Length1 '+sub.length,sub),fd=add('<< /Type /FontDescriptor /FontName /'+name+' /Flags 4 /FontBBox ['+m.bbox.join(' ')+'] /ItalicAngle 0 /Ascent '+m.asc+' /Descent '+m.desc+' /CapHeight '+m.cap+' /StemV '+(F.w===700?120:80)+' /FontFile2 '+ref(ff)+' >>');
  var W=Object.keys(F.used).map(Number).sort(function(a,b){return a-b}).map(function(g){return g+' ['+Math.round(pdfAdv(pk,F,g)*1000/F.upem)+']'}).join(' ');
  var cid=add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /'+name+' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor '+ref(fd)+' /DW 1000 /W ['+W+'] /CIDToGIDMap /Identity >>');
  var tu=stream('',pdfAscii(pdfToUnicode(F)));fontN[k]=add('<< /Type /Font /Subtype /Type0 /BaseFont /'+name+' /Encoding /Identity-H /DescendantFonts ['+ref(cid)+'] /ToUnicode '+ref(tu)+' >>')});
 var fontDict='<< '+fonts.map(function(k){return '/'+D.fontRes[k]+' '+ref(fontN[k])}).join(' ')+' >>';
 var pageN=D.pages.map(function(){return add(null)});
 D.pages.forEach(function(p,i){var c=stream('',pdfAscii(p.ops.join('\n')));objs[pageN[i]-1]='<< /Type /Page /Parent '+ref(pagesN)+' /MediaBox [0 0 '+D.PW+' '+D.PH+'] /Resources << /Font '+fontDict+pdfPicNames(p.pics.map(function(q){return stream(q.dict,q.bytes,true)}))+' >>'+pdfAnnots(p.links.map(function(l){l.n=add(null);return l.n}))+' /Contents '+ref(c)+' /StructParents '+i+' /Tabs /S >>'});
 var elN=D.els.map(function(){return add(null)}),idx=function(e){return elN[D.els.indexOf(e)]};
 /* each link's place on the page points back to its Link element, after the numbers the pages use */
 var ties=[];D.pages.forEach(function(p){p.links.forEach(function(l){var at=D.pages.length+ties.length;ties.push(at+' '+ref(idx(l.el)));objs[l.n-1]=pdfLinkObj(l,' /StructParent '+at+' /Contents '+pdfHex16(l.say))})});
 D.els.forEach(function(e,i){var k=e.kids.map(function(x){return x.type?ref(idx(x)):x.link?'<< /Type /OBJR /Pg '+ref(pageN[x.pg])+' /Obj '+ref(x.link.n)+' >>':'<< /Type /MCR /Pg '+ref(pageN[x.pg])+' /MCID '+x.mcid+' >>'});
  objs[elN[i]-1]='<< /Type /StructElem /S /'+e.type+' /P '+ref(e.parent?idx(e.parent):root)+(e.attrs?' '+e.attrs:'')+' /K ['+k.join(' ')+'] >>'});
 objs[ptree-1]='<< /Nums ['+D.pages.map(function(p,i){return i+' ['+p.mcid.map(function(e){return ref(idx(e))}).join(' ')+']'}).concat(ties).join(' ')+'] >>';
 objs[root-1]='<< /Type /StructTreeRoot /K '+ref(idx(D.doc))+' /ParentTree '+ref(ptree)+' /ParentTreeNextKey '+(D.pages.length+ties.length)+' >>';
 objs[pagesN-1]='<< /Type /Pages /Kids ['+pageN.map(ref).join(' ')+'] /Count '+pageN.length+' >>';
 var esc=function(s){return String(s).replace(/[&<>]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;'}[c]})};
 var xmp='<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/">'+
  '<dc:title><rdf:Alt><rdf:li xml:lang="x-default">'+esc(D.title)+'</rdf:li></rdf:Alt></dc:title><dc:format>application/pdf</dc:format><pdf:Producer>ThoughtKnot</pdf:Producer><pdfuaid:part>1</pdfuaid:part></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
 objs[meta-1]={dict:'/Type /Metadata /Subtype /XML',bytes:new TextEncoder().encode(xmp)};
 objs[info-1]='<< /Title '+pdfHex16(D.title)+' /Producer (ThoughtKnot) >>';
 objs[cat-1]='<< /Type /Catalog /Pages '+ref(pagesN)+' /StructTreeRoot '+ref(root)+' /MarkInfo << /Marked true >> /Lang '+pdfHex16(D.lang)+' /ViewerPreferences << /DisplayDocTitle true >> /Metadata '+ref(meta)+' >>';
 return Promise.all(streams.map(function(s){return (s.raw?Promise.resolve(null):pdfDeflate(s.bytes)).then(function(z){objs[s.n-1]={dict:(s.dict?s.dict+' ':'')+(z?'/Filter /FlateDecode':''),bytes:z||s.bytes}})})).then(function(){
  return pdfBytes('1.7',objs,'/Root '+ref(cat)+' /Info '+ref(info))})}
/* ---------- the export: the tagged PDF when the files beside the page load, the basic one if not. */
function pdfFontsFor(pk,B){var keys={};var walk=function(t,b){var P=pdfChars(pk,[{t:t,b:b}]);P.props.forEach(function(p){keys[pdfKey(pk,p.f,p.b)]=1})};
 keys[pdfKey(pk,pk.man.fonts[0].id,false)]=1;keys[pdfKey(pk,pk.man.fonts[0].id,true)]=1;
 B.forEach(function(b){if(b.h)walk(b.text,true);if(b.p!=null)walk(b.p);if(b.ul)b.ul.forEach(function(x){walk(x)});if(b.table){b.table.head.forEach(function(x){walk(x,true)});b.table.rows.forEach(function(r){r.forEach(function(x){walk(x)})})}});return Object.keys(keys)}
var pdfFileW=officeOf;
officeOf=function(B,name,fmt){if(fmt!=='pdf')return pdfFileW.apply(this,arguments);var self=this,args=arguments;
 return pdfLoad().then(function(pk){var B2=ocPrep(B,false);return pdfNeed(pk,pdfFontsFor(pk,B2)).then(function(){return toPdfTagged(pk,B,name)})}).then(function(data){var m=data.missing;
  return {name:name+'.pdf',data:data,missing:m,tagged:true,note:m?m+' character'+(m===1?'':'s')+' no font here covers (such as emoji) show as "?"; screen readers still read them.':''}},
  function(){var f=pdfFileW.apply(self,args);f.note='The fonts for the accessible PDF did not load, so this is the basic PDF.'+(f.note?' '+f.note:'');return f})};
