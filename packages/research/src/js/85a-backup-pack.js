/* ---------- snapshots packed small (spec/18) ----------.
   A snapshot shares the person's store with their data, so it is stored compressed.
   The records go in as gzip, in base64 parts of up to BK.part characters.
   A browser without CompressionStream stores plain record lists as before.
   Reading takes either form, so older snapshots still restore. */
function bkB64(bytes){var s='',i;for(i=0;i<bytes.length;i+=32768)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+32768));return btoa(s)}
function bkBytes(b64){var s=atob(b64),u=new Uint8Array(s.length),i;for(i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u}
function bkPipe(bytes,stream){return new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer().then(function(a){return new Uint8Array(a)})}
function bkPlainParts(recs){var parts=[],cur=[],size=0;
 recs.forEach(function(r){var n=JSON.stringify(r).length;if(size+n>BK.part&&cur.length){parts.push(cur);cur=[];size=0}cur.push(r);size+=n});
 if(cur.length)parts.push(cur);return {parts:parts,z:'',bytes:size}}
function bkPack(recs){
 if(typeof CompressionStream!=='function')return Promise.resolve(bkPlainParts(recs));
 return bkPipe(new TextEncoder().encode(JSON.stringify(recs)),new CompressionStream('gzip')).then(function(gz){
  var t=bkB64(gz),parts=[];for(var i=0;i<t.length;i+=BK.part)parts.push(t.slice(i,i+BK.part));
  return {parts:parts.length?parts:[''],z:'gzip',bytes:t.length}})}
/* parts in order; each is either a plain record list or a slice of the gzip text */
function bkUnpack(docs){
 docs=docs.slice().sort(function(a,b){return (a.n||0)-(b.n||0)});
 if(!docs.some(function(d){return d.z}))return Promise.resolve([].concat.apply([],docs.map(function(d){return d.recs||[]})));
 if(typeof DecompressionStream!=='function')return Promise.reject(IntegrityError('This browser cannot open a packed snapshot. Try another browser.'));
 return bkPipe(bkBytes(docs.map(function(d){return d.b64||''}).join('')),new DecompressionStream('gzip')).then(function(u){return JSON.parse(new TextDecoder().decode(u))})}
