/* ---------- Obsidian sync core (spec/19) ----------
 Host-free: no page, no store, no other module. The app loads it inside its closure. The Obsidian plugin can load the
 same file on its own, and test/app.test.js runs it in Node. It turns a record into a Markdown note and back, merges
 three copies field by field, and packs notes into a zip. Every value read from a note is data, never markup. */
var VT_FIELDS=['name','kind','code','owner','version','definition','aka','url','note','props','tags'];
var VT_KEYS={name:'name',kind:'kind',code:'code',owner:'owner',version:'version',aka:'aliases',url:'source'};
var VT_OWN=['tk-id','tk-workspace','tk-sync','tk-status','name','kind','code','owner','version','aliases','source','tags'];
/* tags as Obsidian writes them: a list or a text of words, with or without #; stored lower case, / nests */
function vtTags(v){var a=Array.isArray(v)?v:vtStr(v).split(/[\s,]+/),seen={},out=[];
 a.forEach(function(t){t=vtStr(t).trim().replace(/^#+/,'').toLowerCase();if(t&&!seen[t]){seen[t]=1;out.push(t)}});return out}
function vtStr(v){return v==null?'':String(v)}
/* the synced fields of a record, in one shape on both sides */
function vtFields(r){r=r||{};var p={},o;Object.keys(r.props||{}).sort().forEach(function(k){if(r.props[k]!==''&&r.props[k]!=null)p[k]=r.props[k]});
 o={name:vtStr(r.name).trim(),kind:vtStr(r.kind).trim(),code:vtStr(r.code).trim(),owner:vtStr(r.owner).trim(),version:vtStr(r.version).trim(),
  definition:vtStr(r.definition).trim(),aka:(Array.isArray(r.aka)?r.aka:[]).map(function(x){return vtStr(x).trim()}).filter(Boolean),
  url:/^https:\/\//.test(vtStr(r.url).trim())?vtStr(r.url).trim():'',note:vtStr(r.note).trim(),props:p};
 /* tags only when there are some, so a note written before tags were synced keeps its fingerprint */
 var tg=vtTags(r.tags);if(tg.length)o.tags=tg;return o}
/* stable text of a value: object keys sorted, so two equal values always give the same text */
function vtJson(v){if(Array.isArray(v))return '['+v.map(vtJson).join(',')+']';
 if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(function(k){return JSON.stringify(k)+':'+vtJson(v[k])}).join(',')+'}';
 return JSON.stringify(v===undefined?null:v)}
/* two FNV-1a passes give a 64-bit fingerprint; it finds edits, it is not a secret */
function vtHash(v){var s=vtJson(v),a=0x811c9dc5,b=0x01000193;
 for(var i=0;i<s.length;i++){var c=s.charCodeAt(i);a=Math.imul(a^c,0x01000193)>>>0;b=Math.imul(b^c,0x811c9dc5)>>>0}
 return ('0000000'+a.toString(16)).slice(-8)+('0000000'+b.toString(16)).slice(-8)}
/* one property line; JSON text is valid YAML, so Obsidian reads every value */
function vtYaml(k,v){return k+': '+(typeof v==='string'?JSON.stringify(v):vtJson(v))}
/* the note for a record. ctx: {id, ws, status, links:[{label, name}]} */
function vtNote(r,ctx){var f=vtFields(r),fm=['---'];
 fm.push(vtYaml('tk-id',ctx.id),vtYaml('tk-workspace',ctx.ws),vtYaml('tk-sync',vtHash(f)),vtYaml('tk-status',vtStr(ctx.status)||'not checked'));
 Object.keys(VT_KEYS).forEach(function(k){fm.push(vtYaml(VT_KEYS[k],f[k]))});
 if(f.tags)fm.push(vtYaml('tags',f.tags));
 Object.keys(f.props).forEach(function(k){if(VT_OWN.indexOf(k.toLowerCase())<0)fm.push(vtYaml(k,f.props[k]))});
 fm.push('---','');var out=fm.join('\n')+(f.definition?f.definition+'\n':'');
 if(f.note)out+='\n## Note\n\n'+f.note+'\n';
 var L=(ctx.links||[]).filter(function(l){return l&&l.name});
 if(L.length)out+='\n## Links\n\n'+L.map(function(l){return '- '+vtStr(l.label||'references')+' [['+vtStr(l.name).replace(/[\[\]|#]/g,' ')+']]'}).join('\n')+'\n';
 return out}
/* one property value as Obsidian may have rewritten it: JSON, a quoted or bare scalar, or a list */
function vtVal(s){s=s.trim();if(s==='')return '';
 if(/^["\[{]/.test(s)){try{return JSON.parse(s)}catch(e){}}
 if(/^'.*'$/.test(s))return s.slice(1,-1).replace(/''/g,"'");
 if(/^\[.*\]$/.test(s))return s.slice(1,-1).split(',').map(function(x){return vtVal(x)}).filter(function(x){return x!==''});
 if(/^-?\d+(\.\d+)?$/.test(s))return Number(s);if(s==='true'||s==='false')return s==='true';return s}
function vtFront(text){var m=/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text);if(!m)return null;var fm={},order=[],key='';
 m[1].split(/\r?\n/).forEach(function(l){var kv=/^([^\s:#][^:]*):(.*)$/.exec(l);
  if(kv){key=kv[1].trim();fm[key]=vtVal(kv[2]);order.push(key);return}
  var li=/^\s+-\s*(.*)$/.exec(l);if(li&&key){if(!Array.isArray(fm[key]))fm[key]=fm[key]===''?[]:[fm[key]];fm[key].push(vtVal(li[1]))}});
 return {fm:fm,order:order,body:text.slice(m[0].length)}}
/* the body's parts: text before "## Note" or "## Links", then each of those; other headings are text */
function vtBody(body){var parts={'':[]},cur='';String(body||'').replace(/\r\n/g,'\n').split('\n').forEach(function(l){var hd=/^##\s+(note|links)\s*$/i.exec(l);
 if(hd){cur=hd[1].toLowerCase();parts[cur]=parts[cur]||[];return}parts[cur].push(l)});
 var o={};Object.keys(parts).forEach(function(k){o[k]=parts[k].join('\n').trim()});return o}
/* a note back into fields; null when it carries no ThoughtKnot id */
function vtRead(text){var F=vtFront(String(text||''));if(!F||!F.fm['tk-id'])return null;var fm=F.fm,b=vtBody(F.body),r={props:{}};
 Object.keys(VT_KEYS).forEach(function(k){var v=fm[VT_KEYS[k]];r[k]=k==='aka'?(Array.isArray(v)?v:vtStr(v).split(',')).map(vtStr):vtStr(v)});
 F.order.forEach(function(k){if(VT_OWN.indexOf(k.toLowerCase())<0)r.props[k]=fm[k]});
 r.tags=fm.tags;r.definition=b[''];r.note=b.note||'';
 var links=[];(b.links||'').split('\n').forEach(function(l){var m=/^\s*[-*]\s*(.*?)\s*\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/.exec(l);if(m)links.push({label:m[1]||'references',name:m[2].trim()})});
 return {id:vtStr(fm['tk-id']),ws:vtStr(fm['tk-workspace']),sync:vtStr(fm['tk-sync']),status:vtStr(fm['tk-status']),fields:vtFields(r),links:links}}
/* fields with each property as its own field, so two edits to different properties never clash */
function vtFlat(f){var o={};VT_FIELDS.forEach(function(k){if(k!=='props')o[k]=f[k]});Object.keys(f.props||{}).forEach(function(k){o['props.'+k]=f.props[k]});return o}
/* three-way merge. base: the fields as last written to the vault (null when unknown), app and vault: now.
 take: fields where only the vault changed; clash: fields where both changed, differently. The app's value stays on a
 clash, so nothing is overwritten without a person choosing. */
function vtMerge(base,app,vault){var B=base?vtFlat(base):null,A=vtFlat(app),V=vtFlat(vault),take={},clash={},keys={};
 [A,V,B||{}].forEach(function(o){Object.keys(o).forEach(function(k){keys[k]=1})});
 Object.keys(keys).forEach(function(k){var a=vtJson(A[k]),v=vtJson(V[k]);if(a===v)return;
  if(B&&vtJson(B[k])===v)return;if(B&&vtJson(B[k])===a){take[k]=V[k];return}clash[k]=V[k]});
 return {take:take,clash:clash}}
/* fields after taking a set of flat changes; a property set to nothing is removed */
function vtApply(f,flat){var o=vtFields(f);o.props=Object.assign({},o.props);Object.keys(flat).forEach(function(k){var v=flat[k];
 if(k.indexOf('props.')===0){var p=k.slice(6);if(v===undefined||v===null||v==='')delete o.props[p];else o.props[p]=v}else o[k]=v===undefined?(k==='aka'?[]:''):v});return vtFields(o)}
/* a file name Obsidian, macOS and Windows all accept */
function vtFile(name){var s=vtStr(name).replace(/[\u0000-\u001f\u007f\/\\:*?"<>|#^\[\]]/g,' ').replace(/\s+/g,' ').trim().replace(/^\.+/,'').slice(0,120).trim();return s||'Untitled'}
/* ---------- zip (stored, no compression; APPNOTE 6.3.10), names in UTF-8 ---------- */
var VT_CRC=(function(){var t=[];for(var n=0;n<256;n++){var c=n;for(var k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t.push(c>>>0)}return t})();
function vtCrc(b){var c=0xffffffff;for(var i=0;i<b.length;i++)c=VT_CRC[(c^b[i])&255]^(c>>>8);return (c^0xffffffff)>>>0}
function vtUtf8(s){return new TextEncoder().encode(s)}
function vtZip(files){var parts=[],dir=[],off=0;
 var le=function(n,w){var a=[];for(var i=0;i<w;i++)a.push((n>>>(8*i))&255);return a};
 files.forEach(function(f){var nm=vtUtf8(f.path),dt=f.bytes||vtUtf8(f.text),crc=vtCrc(dt);
  var head=[].concat(le(0x04034b50,4),le(20,2),le(0x0800,2),le(0,2),le(0,2),le(0x21,2),le(crc,4),le(dt.length,4),le(dt.length,4),le(nm.length,2),le(0,2));
  parts.push(new Uint8Array(head),nm,dt);
  dir.push(new Uint8Array([].concat(le(0x02014b50,4),le(20,2),le(20,2),le(0x0800,2),le(0,2),le(0,2),le(0x21,2),le(crc,4),le(dt.length,4),le(dt.length,4),le(nm.length,2),le(0,2),le(0,2),le(0,2),le(0,2),le(0,4),le(off,4))),nm);
  off+=head.length+nm.length+dt.length});
 var size=dir.reduce(function(s,p){return s+p.length},0);
 parts=parts.concat(dir,[new Uint8Array([].concat(le(0x06054b50,4),le(0,2),le(0,2),le(files.length,2),le(files.length,2),le(size,4),le(off,4),le(0,2)))]);
 var out=new Uint8Array(parts.reduce(function(s,p){return s+p.length},0)),at=0;parts.forEach(function(p){out.set(p,at);at+=p.length});return out}
/* the files of a zip this app wrote: stored, not compressed. Anything else is refused, never guessed at. */
function vtUnzip(bytes){var b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),at=0,out=[],dec=new TextDecoder('utf-8',{fatal:true});
 var u16=function(i){return b[i]|(b[i+1]<<8)},u32=function(i){return (b[i]|(b[i+1]<<8)|(b[i+2]<<16)|(b[i+3]<<24))>>>0};
 while(at+30<=b.length&&u32(at)===0x04034b50){var flags=u16(at+6),method=u16(at+8),crc=u32(at+14),size=u32(at+18),nl=u16(at+26),xl=u16(at+28);
  if(method!==0||(flags&8))throw new Error('This zip was not written by ThoughtKnot: its files are compressed.');
  var s=at+30+nl+xl;if(s+size>b.length)throw new Error('This zip is cut short.');
  var data=b.subarray(s,s+size);if(vtCrc(data)!==crc)throw new Error('This zip is damaged: a file does not match its check.');
  try{out.push({path:dec.decode(b.subarray(at+30,at+30+nl)),text:dec.decode(data)})}catch(e){throw new Error('This zip is damaged: a name or a note is not readable text.')}
  at=s+size}
 if(!out.length)throw new Error('This zip holds no files.');return out}
/* a path inside the ThoughtKnot folder that names a Markdown note, or null */
function vtSafePath(p){p=vtStr(p).replace(/\\/g,'/');var parts=p.split('/');
 if(parts[0]!=='ThoughtKnot'||!/\.md$/i.test(p)||parts.some(function(x){return !x||x==='.'||x==='..'}))return null;return p}
/* what to do with a note from the app, given the vault's note at that path (null when there is none).
 new: write it. same: nothing to do. replace: the vault's note was not edited since the app wrote it, so take the app's.
 keep: the vault's note has edits the app has not read yet, so it stays, and the app reads it first. */
function vtPlan(have,incoming){if(have==null)return 'new';if(have===incoming)return 'same';var h=vtRead(have),n=vtRead(incoming);
 if(!n){var F=vtFront(have);return F&&F.fm['tk-workspace']&&!F.fm['tk-id']?'replace':'keep'}
 if(!h||h.id!==n.id)return 'keep';if(vtJson(h.fields)===vtJson(n.fields))return 'same';
 return vtHash(h.fields)===h.sync?'replace':'keep'}
