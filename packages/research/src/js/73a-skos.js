/* ---------- SKOS export (spec/17, step 5) ----------
 A vocabulary saves as W3C SKOS in Turtle. Kinds and parts map to the
 ISO 25964 generic and partitive links, plus plain skos:broader. Crosswalk
 links map to the SKOS match properties. A false friend has no SKOS term,
 so it uses this app's own property. Private Obsidian concepts are held
 back, and the file says how many. */
var SKOS_BASE='urn:thoughtknot:vocab:';
var SKOS_MATCH={exact:'skos:exactMatch',close:'skos:closeMatch',broader:'skos:broadMatch',narrower:'skos:narrowMatch',related:'skos:relatedMatch'};
function ttlStr(v){return '"'+String(v).replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\r/g,'\\r').replace(/\n/g,'\\n').replace(/\t/g,'\\t')+'"'}
function ttlId(s){return String(s).replace(/[^A-Za-z0-9_-]/g,'_')}
function skosIri(it){return '<'+SKOS_BASE+ttlId(it.topic)+'#'+ttlId(it.id)+'>'}
function skosOf(vid){var vt=vocabById(vid);if(!vt)throw new Error('No such vocabulary.');
 var all=conceptsOf(vid),held=all.filter(function(c){return shareBlocked(c)}),cs=all.filter(function(c){return !shareBlocked(c)}),ok={};cs.forEach(function(c){ok[c.id]=1});
 var scheme='<'+SKOS_BASE+ttlId(vid)+'>',L=[];
 L.push('@prefix skos: <http://www.w3.org/2004/02/skos/core#> .','@prefix dct: <http://purl.org/dc/terms/> .','@prefix owl: <http://www.w3.org/2002/07/owl#> .',
  '@prefix isothes: <http://purl.org/iso25964/skos-thes#> .','@prefix tk: <urn:thoughtknot:terms#> .','');
 if(held.length)L.push('# Held back '+held.length+' private concept'+(held.length===1?'':'s')+' from Obsidian.','');
 L.push(scheme+' a skos:ConceptScheme ;','  dct:title '+ttlStr(vt.name)+' ;'+(vt.vocab.owner?'\n  dct:creator '+ttlStr(vt.vocab.owner)+' ;':'')+(vt.vocab.version?'\n  owl:versionInfo '+ttlStr(vt.vocab.version)+' ;':'')+(/^https:\/\//.test(vt.vocab.source||'')?'\n  dct:source <'+encodeURI(vt.vocab.source)+'> ;':''),
  '  skos:hasTopConcept '+(cs.filter(function(c){return !(S.rels||[]).some(function(r){var l=String(r.label).toLowerCase();return (r.from===c.id&&(l==='is a kind of'||l==='is part of')&&ok[r.to])||(r.to===c.id&&(l==='has kind'||l==='contains')&&ok[r.from])})}).map(skosIri).join(', ')||scheme)+' .','');
 cs.forEach(function(c){var p=[skosIri(c)+' a skos:Concept','  skos:inScheme '+scheme,'  skos:prefLabel '+ttlStr(c.name)+'@en'];
  akaList(c.aka).forEach(function(a){p.push('  skos:altLabel '+ttlStr(a)+'@en')});
  if(c.definition)p.push('  skos:definition '+ttlStr(c.definition)+'@en');
  if(c.code)p.push('  skos:notation '+ttlStr(c.code));
  if(c.qual)p.push('  tk:qualifier '+ttlStr(c.qual));
  if(c.clause)p.push('  tk:clause '+ttlStr(c.clause));
  if(/^https:\/\//.test(c.url||''))p.push('  dct:source <'+encodeURI(c.url)+'>');
  p.push('  tk:status '+ttlStr(c.status||'not checked'));
  (S.rels||[]).forEach(function(r){var l=String(r.label||'').toLowerCase(),me=r.from===c.id,other=itemAny(me?r.to:r.from);if(!other||(r.from!==c.id&&r.to!==c.id))return;
   if(shareBlocked(other))return;var o=skosIri(other),same=other.topic===vid;
   if(same&&(l==='is a kind of'||l==='has kind')){var up=(l==='is a kind of')===me;p.push('  skos:'+(up?'broader ':'narrower ')+o,'  isothes:'+(up?'broaderGeneric ':'narrowerGeneric ')+o)}
   else if(same&&(l==='is part of'||l==='contains')){var up2=(l==='is part of')===me;p.push('  skos:'+(up2?'broader ':'narrower ')+o,'  isothes:'+(up2?'broaderPartitive ':'narrowerPartitive ')+o)}
   else if(l==='maps to'&&me)p.push('  '+(SKOS_MATCH[r.strength]||'skos:closeMatch')+' '+o);
   else if(l==='differs from')p.push('  tk:falseFriendOf '+o);
   else if(same&&me&&l)p.push('  skos:related '+o)});
  L.push(p.join(' ;\n')+' .','')});
 return {text:L.join('\n'),count:cs.length,held:held.length,name:String(vt.name).replace(/[^\w .-]+/g,' ').trim().slice(0,80)||'vocabulary'}}
function skosSave(vid){var x=skosOf(vid),C=window.claude;return (C&&C.use?C.use('downloads'):Promise.resolve(null)).then(function(D){
 if(!D||!D.save){xCopyBox(x.text,'Saving files is not available here. Copy this instead.');return}
 /* the platform saves no .ttl file, so it goes in a zip, as the reference files do */
 return D.save({filename:x.name+' SKOS.zip',data:vtZip([{path:x.name+'.ttl',text:x.text}])}).then(function(){toast('Saved '+x.name+' SKOS.zip: '+x.count+' concept'+(x.count===1?'':'s')+(x.held?', '+x.held+' private held back':'')+'.')},function(e){if(e&&e.code==='declined')return;xCopyBox(x.text,'Saving did not work. Copy this instead.')})})}
/* the Library offers SKOS for each vocabulary through its own picker */
function skosPanel(){var vs=vocabList();if(!vs.length){modal('SKOS export',h('p',{class:'empty',text:'No vocabularies yet.'}));return}
 var sel=h('select',{id:'sk_v','aria-label':'Vocabulary'},vs.map(function(t){var o=h('option',{value:t.id,text:t.name});if(T&&t.id===T.id)o.selected=true;return o}));
 modal('SKOS export',h('div',{class:'stack'},h('p',{class:'small mute',text:'Saves the vocabulary as W3C SKOS (Turtle), for other tools to read. Private concepts from Obsidian are left out until released.'}),sel,
  btn('Save as SKOS',guard(function(){return skosSave(sel.value)}),'primary')))}
(function(){var lp=libraryPanel;libraryPanel=function(){lp.apply(this,arguments);var st=dlg.querySelector('.stack');if(st&&vocabList().length)st.insertBefore(btn('SKOS export',skosPanel),st.children[1]||null)}})();
