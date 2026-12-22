/* ---------- document reader, part 1: reading files (spec/34). ---------- */
/* Turns a file's bytes into pages of text: PDF, Word (.docx), text, Markdown and web pages.
 Everything runs in the page. Nothing here touches the store, the screen or any outside service. */
var RD_PAGES=2000,RD_PART=4000;
function rdErr(m){var e=new Error(m);e.reader=true;return e}

/* ---------- bytes and streams. ---------- */
/* A binary string keeps one character per byte, so PDF offsets stay byte offsets. */
function rdBin(u8){var out=[],i,n=0x8000;for(i=0;i<u8.length;i+=n)out.push(String.fromCharCode.apply(null,u8.subarray(i,i+n)));return out.join('')}
function rdBytes(s){var u=new Uint8Array(s.length);for(var i=0;i<s.length;i++)u[i]=s.charCodeAt(i)&255;return u}
/* Inflate with the browser's own decoder. A damaged stream keeps whatever came out before the damage. */
function rdInflate(u8,raw){
 if(typeof DecompressionStream!=='function')return Promise.reject(rdErr('This browser cannot unpack compressed files.'));
 var ds=new DecompressionStream(raw?'deflate-raw':'deflate'),w=ds.writable.getWriter(),r=ds.readable.getReader(),parts=[],len=0;
 w.write(u8).catch(function(){});w.close().catch(function(){});
 function pump(){return r.read().then(function(x){if(x.done)return;parts.push(x.value);len+=x.value.length;return pump()})}
 return pump().catch(function(){}).then(function(){var o=new Uint8Array(len),p=0;parts.forEach(function(c){o.set(c,p);p+=c.length});return o})}
function rdHex(s){s=s.replace(/[^0-9a-fA-F]/g,'');if(s.length%2)s+='0';var o=new Uint8Array(s.length/2);for(var i=0;i<o.length;i++)o[i]=parseInt(s.substr(i*2,2),16);return o}
function rdA85(s){s=s.replace(/\s+/g,'').replace(/^<~/,'').replace(/~>.*$/,'');var o=[],g=[],i,j;
 for(i=0;i<s.length;i++){var c=s.charAt(i);if(c==='z'&&!g.length){o.push(0,0,0,0);continue}g.push(c.charCodeAt(0)-33);
  if(g.length===5){var v=0;for(j=0;j<5;j++)v=v*85+g[j];o.push(v>>>24&255,v>>>16&255,v>>>8&255,v&255);g=[]}}
 if(g.length){var k=g.length;while(g.length<5)g.push(84);var w=0;for(j=0;j<5;j++)w=w*85+g[j];[w>>>24&255,w>>>16&255,w>>>8&255,w&255].slice(0,k-1).forEach(function(b){o.push(b)})}
 return new Uint8Array(o)}

/* ---------- PDF objects. ---------- */
/* Names are {n}, strings {s} (one character per byte), references {r}; dictionaries are plain objects. */
var RD_WS=/[\0\t\n\f\r ]/,RD_DELIM=/[\0\t\n\f\r ()<>\[\]{}\/%]/;
function rdSkip(s,p){for(;;){while(p<s.length&&RD_WS.test(s.charAt(p)))p++;if(s.charAt(p)==='%'){while(p<s.length&&s.charAt(p)!=='\n'&&s.charAt(p)!=='\r')p++;continue}return p}}
function rdLit(s,p){var o='',d=1;p++;
 while(p<s.length){var c=s.charAt(p++);
  if(c==='\\'){var e=s.charAt(p++);var m={n:'\n',r:'\r',t:'\t',b:'\b',f:'\f'}[e];
   if(m)o+=m;else if(e==='\r'){if(s.charAt(p)==='\n')p++}else if(e==='\n'){}else if(/[0-7]/.test(e)){var q=e;while(q.length<3&&/[0-7]/.test(s.charAt(p)))q+=s.charAt(p++);o+=String.fromCharCode(parseInt(q,8)&255)}else o+=e;continue}
  if(c==='(')d++;else if(c===')'){d--;if(!d)break}
  o+=c}
 return {v:{s:o},p:p}}
/* One token: a value, or a bare word such as an operator ({op}). */
function rdTok(s,p){p=rdSkip(s,p);if(p>=s.length)return null;var c=s.charAt(p);
 if(c==='(')return rdLit(s,p);
 if(c==='<'){if(s.charAt(p+1)==='<')return {v:{op:'<<'},p:p+2};var e=s.indexOf('>',p);if(e<0)e=s.length;return {v:{s:rdBin(rdHex(s.slice(p+1,e)))},p:e+1}}
 if(c==='>'&&s.charAt(p+1)==='>')return {v:{op:'>>'},p:p+2};
 if(c==='['||c===']'||c==='{'||c==='}')return {v:{op:c},p:p+1};
 if(c==='/'){var q=p+1;while(q<s.length&&!RD_DELIM.test(s.charAt(q)))q++;return {v:{n:s.slice(p+1,q).replace(/#([0-9a-fA-F]{2})/g,function(_,x){return String.fromCharCode(parseInt(x,16))})},p:q}}
 var r=p;while(r<s.length&&!RD_DELIM.test(s.charAt(r)))r++;if(r===p)r++;var w=s.slice(p,r);
 if(/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w))return {v:parseFloat(w),p:r};
 if(w==='true'||w==='false')return {v:w==='true',p:r};if(w==='null')return {v:null,p:r};
 return {v:{op:w},p:r}}
/* A whole object. Two integers followed by R make a reference. */
function rdObj(s,p,depth){var t=rdTok(s,p);if(!t)return null;var v=t.v;depth=depth||0;if(depth>60)throw rdErr('This file nests too deeply to read.');
 if(v&&v.op==='['){var a=[],q=t.p;for(;;){var u=rdTok(s,q);if(!u)break;if(u.v&&u.v.op===']'){q=u.p;break}var x=rdObj(s,q,depth+1);if(!x)break;a.push(x.v);q=x.p}
  for(var i=0;i+2<a.length;i++)if(typeof a[i]==='number'&&typeof a[i+1]==='number'&&a[i+2]&&a[i+2].op==='R')a.splice(i,3,{r:a[i],g:a[i+1]});return {v:a,p:q}}
 if(v&&v.op==='<<'){var d={},k=t.p;for(;;){var kt=rdTok(s,k);if(!kt)break;if(kt.v&&kt.v.op==='>>'){k=kt.p;break}if(!kt.v||kt.v.n==null){k=kt.p;continue}
   var val=rdObj(s,kt.p,depth+1);if(!val)break;k=val.p;var vv=val.v;
   if(typeof vv==='number'){var g=rdTok(s,k),rr=g&&rdTok(s,g.p);if(g&&typeof g.v==='number'&&rr&&rr.v&&rr.v.op==='R'){vv={r:vv,g:g.v};k=rr.p}}
   d[kt.v.n]=vv}
  return {v:d,p:k}}
 return t}
function rdName(v){return v&&v.n!=null?v.n:''}
/* Every "N G obj" in the file, the newest copy of each number winning, then the objects packed inside object streams. */
function rdScan(s){var O={},re=/(\d+)\s+(\d+)\s+obj\b/g,m,trailers=[];
 while((m=re.exec(s))){var start=m.index+m[0].length,o;try{o=rdObj(s,start)}catch(e){continue}if(!o)continue;
  var rec={v:o.v,pos:m.index},q=rdSkip(s,o.p);
  if(s.substr(q,6)==='stream'){q+=6;if(s.charAt(q)==='\r')q++;if(s.charAt(q)==='\n')q++;
   var L=o.v&&typeof o.v.Length==='number'?o.v.Length:-1,end=L>=0&&s.substr(q+L,40).indexOf('endstream')>=0?q+L:s.indexOf('endstream',q);if(end<0)end=s.length;
   var e2=end;if(L<0){if(s.charAt(e2-1)==='\n')e2--;if(s.charAt(e2-1)==='\r')e2--}rec.raw=[q,e2];re.lastIndex=end}
  O[m[1]]=rec}
 var tr=/trailer\s*<</g,t;while((t=tr.exec(s))){try{trailers.push(rdObj(s,t.index+7).v)}catch(e){}}
 return {O:O,trailers:trailers}}
function rdFilters(d){var f=d&&d.Filter;return (Array.isArray(f)?f:f?[f]:[]).map(rdName)}
function rdStream(P,rec){if(!rec||!rec.raw)return Promise.resolve('');if(rec.dec!=null)return Promise.resolve(rec.dec);
 var data=P.bytes.subarray(rec.raw[0],rec.raw[1]),fs=rdFilters(rec.v),i=0;
 function step(u){if(i>=fs.length)return Promise.resolve(u);var f=fs[i++];
  if(f==='FlateDecode'||f==='Fl')return rdInflate(u).then(step);
  if(f==='ASCIIHexDecode'||f==='AHx')return step(rdHex(rdBin(u)));
  if(f==='ASCII85Decode'||f==='A85')return step(rdA85(rdBin(u)));
  return Promise.resolve(null)}
 return step(data).then(function(u){rec.dec=u?rdBin(u):'';return rec.dec})}
function rdGet(P,v){var n=0;while(v&&v.r!=null&&n++<20){var rec=P.O[v.r];v=rec?rec.v:null}return v}
/* Object streams hold many small objects; each one counts as written where its stream was written. */
function rdUnpack(P){var jobs=Object.keys(P.O).filter(function(k){var v=P.O[k].v;return v&&rdName(v.Type)==='ObjStm'}).map(function(k){var rec=P.O[k];
  return rdStream(P,rec).then(function(s){var n=rec.v.N|0,first=rec.v.First|0,p=0,head=[];
   for(var i=0;i<n*2;i++){var t=rdTok(s,p);if(!t||typeof t.v!=='number')break;head.push(t.v);p=t.p}
   for(var j=0;j+1<head.length;j+=2){var num=head[j],ex=P.O[num];if(ex&&ex.pos>rec.pos)continue;try{var o=rdObj(s,first+head[j+1]);if(o)P.O[num]={v:o.v,pos:rec.pos}}catch(e){}}})});
 return Promise.all(jobs)}
function rdRoot(P){var ts=P.trailers.slice();Object.keys(P.O).forEach(function(k){var v=P.O[k].v;if(v&&rdName(v.Type)==='XRef')ts.push(v)});
 if(ts.some(function(t){return t&&t.Encrypt}))throw rdErr('This PDF is locked with a password or encryption, so its text cannot be read here.');
 for(var i=ts.length-1;i>=0;i--){var r=rdGet(P,ts[i]&&ts[i].Root);if(r&&r.Pages)return r}
 var k=Object.keys(P.O).find(function(x){var v=P.O[x].v;return v&&rdName(v.Type)==='Catalog'});return k?P.O[k].v:null}
/* Pages in reading order. Resources pass down from parent page nodes. */
function rdPages(P){var root=rdRoot(P),out=[],seen={};
 function walk(node,res,depth){node=rdGet(P,node);if(!node||depth>40||out.length>=RD_PAGES)return;var r=node.Resources?rdGet(P,node.Resources):res;
  if(Array.isArray(rdGet(P,node.Kids))){rdGet(P,node.Kids).forEach(function(k){if(k&&k.r!=null){if(seen[k.r])return;seen[k.r]=1}walk(k,r,depth+1)});return}
  out.push({node:node,res:r||{}})}
 if(root)walk(root.Pages,null,0);
 if(!out.length)Object.keys(P.O).sort(function(a,b){return P.O[a].pos-P.O[b].pos}).forEach(function(k){var v=P.O[k].v;if(v&&rdName(v.Type)==='Page'&&out.length<RD_PAGES)out.push({node:v,res:rdGet(P,v.Resources)||{}})});
 return out}

/* ---------- fonts: character codes to text and widths. ---------- */
var RD_WIN={128:8364,130:8218,131:402,132:8222,133:8230,134:8224,135:8225,136:710,137:8240,138:352,139:8249,140:338,142:381,145:8216,146:8217,147:8220,148:8221,149:8226,150:8211,151:8212,152:732,153:8482,154:353,155:8250,156:339,158:382,159:376};
var RD_GLYPH={space:' ',exclam:'!',quotedbl:'"',numbersign:'#',dollar:'$',percent:'%',ampersand:'&',quotesingle:"'",parenleft:'(',parenright:')',asterisk:'*',plus:'+',comma:',',hyphen:'-',period:'.',slash:'/',
 zero:'0',one:'1',two:'2',three:'3',four:'4',five:'5',six:'6',seven:'7',eight:'8',nine:'9',colon:':',semicolon:';',less:'<',equal:'=',greater:'>',question:'?',at:'@',bracketleft:'[',backslash:'\\',bracketright:']',
 underscore:'_',braceleft:'{',bar:'|',braceright:'}',asciitilde:'~',quoteleft:'\u2018',quoteright:'\u2019',quotedblleft:'\u201c',quotedblright:'\u201d',endash:'\u2013',emdash:'\u2014',bullet:'\u2022',ellipsis:'\u2026',
 fi:'fi',fl:'fl',ff:'ff',ffi:'ffi',ffl:'ffl',minus:'-',degree:'\u00b0',copyright:'\u00a9',registered:'\u00ae',trademark:'\u2122',section:'\u00a7',paragraph:'\u00b6',dagger:'\u2020',daggerdbl:'\u2021',nbspace:' '};
function rdGlyph(n){if(RD_GLYPH[n]!=null)return RD_GLYPH[n];if(/^[A-Za-z]$/.test(n))return n;var m=/^uni([0-9A-Fa-f]{4})/.exec(n)||/^u([0-9A-Fa-f]{4,6})$/.exec(n);return m?String.fromCodePoint(parseInt(m[1],16)):''}
function rdUtf16(b){var o='';for(var i=0;i+1<b.length;i+=2)o+=String.fromCharCode(b.charCodeAt(i)<<8|b.charCodeAt(i+1));return o}
/* A ToUnicode map: code ranges set how many bytes a code takes, then bfchar and bfrange give the text. */
function rdCMap(s){var map={},two=/begincodespacerange\s*<([0-9a-fA-F]{4,})>/.test(s),m,b;
 var bc=/beginbfchar([\s\S]*?)endbfchar/g;while((m=bc.exec(s))){var r=/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g;while((b=r.exec(m[1])))map[parseInt(b[1],16)]=rdUtf16(rdBin(rdHex(b[2])))}
 var br=/beginbfrange([\s\S]*?)endbfrange/g;while((m=br.exec(s))){var rr=/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g;
  while((b=rr.exec(m[1]))){var lo=parseInt(b[1],16),hi=Math.min(parseInt(b[2],16),lo+65535);
   if(b[3].charAt(0)==='['){var list=b[3].match(/<([0-9a-fA-F]*)>/g)||[];for(var j=0;j<list.length&&lo+j<=hi;j++)map[lo+j]=rdUtf16(rdBin(rdHex(list[j])))}
   else{var base=rdUtf16(rdBin(rdHex(b[3].slice(1,-1))));for(var c=lo;c<=hi;c++)map[c]=base.slice(0,-1)+String.fromCharCode(base.charCodeAt(base.length-1)+(c-lo))}}}
 return {map:map,bytes:two?2:1}}
function rdFont(P,ref){var key=ref&&ref.r!=null?'r'+ref.r:'';if(key&&P.fonts[key])return P.fonts[key];
 var f=rdGet(P,ref)||{},type0=rdName(f.Subtype)==='Type0',font={bytes:type0?2:1,map:null,enc:{},w:{},dw:type0?1000:500,known:false};
 var enc=rdGet(P,f.Encoding);
 if(enc&&!enc.n&&Array.isArray(rdGet(P,enc.Differences))){var code=0;rdGet(P,enc.Differences).forEach(function(x){if(typeof x==='number')code=x;else if(x&&x.n!=null){font.enc[code]=rdGlyph(x.n);code++}})}
 font.mac=[enc,enc&&enc.BaseEncoding].some(function(e){return rdName(e)==='MacRomanEncoding'});
 if(type0){var df=rdGet(P,(rdGet(P,f.DescendantFonts)||[])[0])||{},W=rdGet(P,df.W)||[];if(typeof df.DW==='number')font.dw=df.DW;
  for(var i=0;i<W.length;){var a=W[i],nx=rdGet(P,W[i+1]);if(Array.isArray(nx)){nx.forEach(function(v,j){font.w[a+j]=v});i+=2}else{for(var c=a;c<=nx&&c-a<65536;c++)font.w[c]=W[i+2];i+=3}}}
 else{var ws=rdGet(P,f.Widths),fc=f.FirstChar|0;if(Array.isArray(ws))ws.forEach(function(v,j){font.w[fc+j]=rdGet(P,v)})}
 var job=f.ToUnicode?rdStream(P,P.O[f.ToUnicode.r]).then(function(s){var cm=rdCMap(s);font.map=cm.map;font.known=true;if(!type0)font.bytes=1}):Promise.resolve();
 var out=job.then(function(){if(!type0)font.known=true;return font});if(key)P.fonts[key]=out;return out}
function rdChar(font,code){if(font.map&&font.map[code]!=null)return font.map[code];if(font.enc[code]!=null)return font.enc[code];if(font.bytes===2)return '';
 if(code<32)return '';if(font.mac&&code>127)return new TextDecoder('macintosh').decode(new Uint8Array([code]));return String.fromCharCode(RD_WIN[code]||code)}

/* ---------- page text. ---------- */
function rdMul(a,b){return [a[0]*b[0]+a[1]*b[2],a[0]*b[1]+a[1]*b[3],a[2]*b[0]+a[3]*b[2],a[2]*b[1]+a[3]*b[3],a[4]*b[0]+a[5]*b[2]+b[4],a[4]*b[1]+a[5]*b[3]+b[5]]}
/* Loads every font a content stream (and the forms it draws) uses, before the text is read. */
function rdFonts(P,res,depth,out){out=out||{};res=rdGet(P,res)||{};var F=rdGet(P,res.Font)||{},jobs=Object.keys(F).map(function(k){return rdFont(P,F[k]).then(function(f){out[k]=f})});
 var X=rdGet(P,res.XObject)||{};if(depth<4)Object.keys(X).forEach(function(k){var x=X[k],rec=x&&x.r!=null?P.O[x.r]:null;if(rec&&rec.v&&rdName(rec.v.Subtype)==='Form')jobs.push(rdStream(P,rec).then(function(){var sub={};return rdFonts(P,rec.v.Resources||res,depth+1,sub).then(function(){rec.fonts=sub})}))});
 return Promise.all(jobs).then(function(){return out})}
/* Runs the text operators and lays the words out as lines. A wide gap makes a space; a new line or big drop breaks the line. */
function rdRun(P,s,fonts,res,ctm,out,depth){
 var st={tm:[1,0,0,1,0,0],lm:[1,0,0,1,0,0],ctm:ctm,font:null,size:10,tc:0,tw:0,th:1,tl:0,rise:0},stack=[],ops=[],p=0,X=rdGet(P,(rdGet(P,res)||{}).XObject)||{};
 function move(tx,ty){st.lm=rdMul([1,0,0,1,tx,ty],st.lm);st.tm=st.lm.slice()}
 function show(str){var f=st.font;if(!f)return;var m=rdMul(st.tm,st.ctm),sz=Math.abs(st.size*Math.hypot(m[2],m[3]))||st.size,x=m[4],y=m[5];
  var txt='',i=0;while(i<str.length){var code=str.charCodeAt(i);if(f.bytes===2&&i+1<str.length){code=code<<8|str.charCodeAt(i+1);i+=2}else i++;
   var ch=rdChar(f,code),w=(f.w[code]!=null?f.w[code]:f.dw)/1000;txt+=ch;var adv=(w*st.size+st.tc+(code===32&&f.bytes===1?st.tw:0))*st.th;st.tm=rdMul([1,0,0,1,adv,0],st.tm)}
  var e=rdMul(st.tm,st.ctm);out.push({x:x,y:y,x2:e[4],sz:sz,t:txt})}
 for(;;){var t;try{t=rdTok(s,p)}catch(e){break}if(!t)break;p=t.p;var v=t.v;
  if(v&&v.op==='['||v&&v.op==='<<'){var o=rdObj(s,p-(v.op==='['?1:2));if(!o)break;ops.push(o.v);p=o.p;continue}
  if(!v||v.op==null||v.op===']'||v.op==='>>'){ops.push(v);continue}
  var op=v.op,a=ops;ops=[];
  switch(op){
   case 'BI':var e=s.slice(p).search(/\sEI[\s]/);p=e<0?s.length:p+e+4;break;
   case 'q':stack.push(st.ctm.slice());break;
   case 'Q':if(stack.length)st.ctm=stack.pop();break;
   case 'cm':if(a.length>=6)st.ctm=rdMul(a.slice(-6),st.ctm);break;
   case 'BT':st.tm=[1,0,0,1,0,0];st.lm=[1,0,0,1,0,0];break;
   case 'Tf':st.font=fonts[rdName(a[0])]||null;if(typeof a[1]==='number')st.size=a[1];break;
   case 'Tc':st.tc=+a[0]||0;break;case 'Tw':st.tw=+a[0]||0;break;case 'Tz':st.th=(+a[0]||100)/100;break;case 'TL':st.tl=+a[0]||0;break;case 'Ts':st.rise=+a[0]||0;break;
   case 'Td':move(+a[0]||0,+a[1]||0);break;
   case 'TD':st.tl=-(+a[1]||0);move(+a[0]||0,+a[1]||0);break;
   case 'Tm':if(a.length>=6){st.lm=a.slice(-6).map(Number);st.tm=st.lm.slice()}break;
   case 'T*':move(0,-st.tl);break;
   case 'Tj':if(a[0]&&a[0].s!=null)show(a[0].s);break;
   case "'":move(0,-st.tl);if(a[0]&&a[0].s!=null)show(a[0].s);break;
   case '"':st.tw=+a[0]||0;st.tc=+a[1]||0;move(0,-st.tl);if(a[2]&&a[2].s!=null)show(a[2].s);break;
   case 'TJ':(Array.isArray(a[0])?a[0]:[]).forEach(function(x){if(x&&x.s!=null)show(x.s);else if(typeof x==='number')st.tm=rdMul([1,0,0,1,-x/1000*st.size*st.th,0],st.tm)});break;
   case 'Do':var xo=X[rdName(a[0])],rec=xo&&xo.r!=null?P.O[xo.r]:null;
    if(rec&&rec.dec&&rec.fonts&&depth<4){var mt=Array.isArray(rec.v.Matrix)?rec.v.Matrix:[1,0,0,1,0,0];rdRun(P,rec.dec,rec.fonts,rec.v.Resources||res,rdMul(mt,st.ctm),out,depth+1)}break;
  }}
 return out}
/* Runs of text become lines, lines become paragraphs. A line ending in a hyphen joins the next word. */
function rdLines(runs){var lines=[],cur=null;
 runs.forEach(function(r){if(!r.t)return;
  if(cur&&Math.abs(r.y-cur.y)<=Math.max(cur.sz,r.sz)*0.45&&r.x>=cur.x2-cur.sz){var gap=r.x-cur.x2;if(gap>r.sz*0.15&&!/\s$/.test(cur.t)&&!/^\s/.test(r.t))cur.t+=' ';cur.t+=r.t;cur.x2=r.x2;return}
  cur={y:r.y,x:r.x,x2:r.x2,sz:r.sz,t:r.t};lines.push(cur)});
 var paras=[],buf='',prev=null;
 lines.forEach(function(l){var t=l.t.replace(/\s+/g,' ').trim();if(!t)return;
  var brk=!prev||Math.abs(prev.y-l.y)>Math.max(prev.sz,l.sz)*1.9||l.y>prev.y+prev.sz;
  if(brk){if(buf)paras.push(buf);buf=t}else buf=/[A-Za-z]-$/.test(buf)&&/^[a-z]/.test(t)?buf.slice(0,-1)+t:buf+' '+t;prev=l});
 if(buf)paras.push(buf);return paras}
/* The whole PDF: pages of paragraphs. Pages are read one after another to keep memory low. */
function rdPdf(u8){var s=rdBin(u8);if(s.slice(0,1024).indexOf('%PDF')<0)return Promise.reject(rdErr('That file is not a PDF.'));
 var sc=rdScan(s),P={bytes:u8,O:sc.O,trailers:sc.trailers,fonts:{}};
 return rdUnpack(P).then(function(){var pages=rdPages(P),out=[],i=0;if(!pages.length)throw rdErr('No pages were found in this PDF.');
  function next(){if(i>=pages.length)return out;var pg=pages[i++],c=rdGet(P,pg.node.Contents),list=Array.isArray(c)?c:c?[pg.node.Contents]:[];
   return Promise.all(list.map(function(x){return rdStream(P,x&&x.r!=null?P.O[x.r]:null)})).then(function(parts){
    return rdFonts(P,pg.res,0).then(function(fonts){var runs=[];try{rdRun(P,parts.join('\n'),fonts,pg.res,[1,0,0,1,0,0],runs,0)}catch(e){}out.push(rdLines(runs));return next()})})}
  return next()}).then(function(pages){return {unit:'page',pages:pages.map(function(ps){return ps.join('\n\n')})}})}

/* ---------- other formats. ---------- */
/* Long text without pages is cut into parts at paragraph ends, so a citation can still point somewhere. */
function rdParts(paras){var pages=[],buf=[],n=0;paras.forEach(function(p){p=String(p).replace(/[ \t]+/g,' ').trim();if(!p)return;if(n&&n+p.length>RD_PART){pages.push(buf.join('\n\n'));buf=[];n=0}buf.push(p);n+=p.length+2});if(buf.length)pages.push(buf.join('\n\n'));return pages.slice(0,RD_PAGES)}
function rdText(u8){var t=new TextDecoder('utf-8').decode(u8).replace(/\r\n?/g,'\n');return {unit:'part',pages:rdParts(t.split(/\n\s*\n/).map(function(p){return p.replace(/\n/g,' ')}))}}
var RD_BLOCK='p,li,h1,h2,h3,h4,h5,h6,pre,blockquote,dt,dd,figcaption,caption,tr';
/* Web pages are parsed as inert data: no script runs and nothing loads. */
function rdHtml(u8){var d=new DOMParser().parseFromString(new TextDecoder('utf-8').decode(u8),'text/html');d.querySelectorAll('script,style,noscript,template,iframe,object,svg').forEach(function(x){x.remove()});
 var bl=[].slice.call(d.querySelectorAll(RD_BLOCK)).filter(function(x){return !x.querySelector(RD_BLOCK)}).map(function(x){return x.textContent.replace(/\s+/g,' ').trim()});
 if(!bl.length)bl=(d.body?d.body.textContent:'').split(/\n\s*\n/);return {unit:'part',pages:rdParts(bl)}}
/* A Word file is a zip. Its central directory says where each part is; document.xml holds the text. */
function rdZip(u8,want){var dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength),e=-1;
 for(var i=u8.length-22;i>=Math.max(0,u8.length-66000);i--)if(dv.getUint32(i,true)===0x06054b50){e=i;break}
 if(e<0)return Promise.reject(rdErr('That Word file is damaged.'));
 var n=dv.getUint16(e+10,true),p=dv.getUint32(e+16,true),dec=new TextDecoder('utf-8');
 for(var k=0;k<n&&p+46<=u8.length;k++){if(dv.getUint32(p,true)!==0x02014b50)break;var meth=dv.getUint16(p+10,true),cs=dv.getUint32(p+20,true),nl=dv.getUint16(p+28,true),xl=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),lo=dv.getUint32(p+42,true);
  var name=dec.decode(u8.subarray(p+46,p+46+nl));p+=46+nl+xl+cl;if(name!==want)continue;
  var ds=lo+30+dv.getUint16(lo+26,true)+dv.getUint16(lo+28,true),data=u8.subarray(ds,ds+cs);
  if(meth===0)return Promise.resolve(data);if(meth===8)return rdInflate(data,true);return Promise.reject(rdErr('That Word file uses a packing this reader does not know.'))}
 return Promise.reject(rdErr('That file has no Word document inside.'))}
var RD_W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
function rdDocx(u8){return rdZip(u8,'word/document.xml').then(function(x){var d=new DOMParser().parseFromString(new TextDecoder('utf-8').decode(x),'application/xml');
 if(d.getElementsByTagName('parsererror').length)throw rdErr('That Word file is damaged.');
 var pages=[[]],broke=false,body=d.getElementsByTagNameNS(RD_W,'body')[0];
 function para(p){var t='';[].slice.call(p.getElementsByTagNameNS(RD_W,'*')).forEach(function(n){var l=n.localName;
   if(l==='t')t+=n.textContent;else if(l==='tab')t+='\t';else if(l==='br'&&n.getAttributeNS(RD_W,'type')==='page'||l==='lastRenderedPageBreak'){if(t.trim())pages[pages.length-1].push(t);t='';pages.push([]);broke=true}else if(l==='br')t+=' '});
  if(t.trim())pages[pages.length-1].push(t)}
 [].slice.call(body?body.children:[]).forEach(function(n){if(n.localName==='p')para(n);else if(n.localName==='tbl')[].slice.call(n.getElementsByTagNameNS(RD_W,'tr')).forEach(function(tr){
   var cells=[].slice.call(tr.getElementsByTagNameNS(RD_W,'tc')).map(function(tc){return [].slice.call(tc.getElementsByTagNameNS(RD_W,'t')).map(function(t){return t.textContent}).join('').trim()});pages[pages.length-1].push(cells.join(' | '))})});
 pages=pages.filter(function(p,i){return p.length||i<pages.length-1});
 return broke?{unit:'page',pages:pages.map(function(p){return p.map(function(x){return x.replace(/[ \t]+/g,' ').trim()}).filter(Boolean).join('\n\n')}).slice(0,RD_PAGES)}:{unit:'part',pages:rdParts(pages[0])}})}
function rdKind(name,type){var n=String(name||'').toLowerCase();
 if(/\.pdf$/.test(n)||type==='application/pdf')return 'pdf';if(/\.docx$/.test(n)||/wordprocessingml/.test(type||''))return 'docx';
 if(/\.html?$/.test(n)||type==='text/html')return 'html';if(/\.(txt|md|markdown)$/.test(n)||/^text\//.test(type||''))return 'text';return ''}
/* Reads a file's bytes into {unit, pages}. Every format runs here, in the page. */
function rdRead(u8,kind){var job=kind==='pdf'?rdPdf(u8):kind==='docx'?rdDocx(u8):kind==='html'?Promise.resolve(rdHtml(u8)):kind==='text'?Promise.resolve(rdText(u8)):Promise.reject(rdErr('This reader opens PDF, Word (.docx), text, Markdown and web page files.'));
 return job.then(function(d){d.pages=d.pages.map(function(p){return String(p||'')});d.empty=d.pages.filter(function(p){return !p.trim()}).length;return d})}
function rdSha(u8){return crypto&&crypto.subtle?crypto.subtle.digest('SHA-256',u8).then(function(b){return [].map.call(new Uint8Array(b),function(x){return ('0'+x.toString(16)).slice(-2)}).join('')}):Promise.resolve('')}

