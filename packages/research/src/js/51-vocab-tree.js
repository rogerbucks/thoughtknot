/* ---------- tree views from the graph (spec/17, step 4) ----------
 Items and links stay a graph. A tree is only a way to show it.
 Two hierarchies: kinds ("is a kind of", "has kind") and parts
 ("is part of", "contains"). Something with two parents shows under
 both, marked "also under". A loop is cut where it would repeat.
 The tree shows as a view of any container page, in the Library for
 a vocabulary, and to Claude through get_tree. */
var TREE_MODES={kind:{label:'Kinds',up:'is a kind of',down:'has kind'},part:{label:'Parts',up:'is part of',down:'contains'}};
// parents[id] = [parent ids] for one hierarchy, among the given items.
function treeParents(items,mode){var m=TREE_MODES[mode],ids={},par={};items.forEach(function(i){ids[i.id]=1});
 (S.rels||[]).forEach(function(r){var l=String(r.label||'').toLowerCase(),c,p;if(l===m.up){c=r.from;p=r.to}else if(l===m.down){c=r.to;p=r.from}else return;
  if(!ids[c]||!ids[p]||c===p)return;par[c]=par[c]||[];if(par[c].indexOf(p)<0)par[c].push(p)});return par}
// {roots:[node], loose:[item], mode}; node = {item, also:[parent names], kids:[node], cut}
function treeOf(items,mode,rootId){var par=treeParents(items,mode),kids={},byId={};items.forEach(function(i){byId[i.id]=i});
 Object.keys(par).forEach(function(c){par[c].forEach(function(p){(kids[p]=kids[p]||[]).push(c)})});
 var name=function(id){return byId[id]?vLabel(byId[id]):''},sortIds=function(a){return a.slice().sort(function(x,y){return name(x).localeCompare(name(y))})};
 var build=function(id,from,path){var also=(par[id]||[]).filter(function(p){return p!==from}).map(name);
  if(path.indexOf(id)>=0)return {item:byId[id],also:also,kids:[],cut:true};
  return {item:byId[id],also:also,kids:sortIds(kids[id]||[]).map(function(k){return build(k,id,path.concat([id]))}),cut:false}};
 var inTree=function(id){return !!(par[id]||kids[id])};
 var roots=rootId?[rootId]:sortIds(items.filter(function(i){return !par[i.id]&&kids[i.id]}).map(function(i){return i.id}));
 var nodes=roots.filter(function(id){return byId[id]}).map(function(id){return build(id,'',[])});
 // a loop with no root above it: start from its first member, so nothing is hidden
 if(!rootId){var seen={},walk=function(n){seen[n.item.id]=1;n.kids.forEach(walk)};nodes.forEach(walk);
  items.forEach(function(i){if(inTree(i.id)&&!seen[i.id]){var n=build(i.id,'',[]);walk(n);nodes.push(n)}})}
 return {mode:mode,roots:nodes,loose:items.filter(function(i){return !inTree(i.id)})}}
// The tree of a vocabulary (or any workspace), for other modules: vocabTree(vocabId, rootConceptId, mode)
function vocabTree(vid,rootId,mode){return treeOf((S.items||[]).filter(function(i){return i.topic===vid}),mode||'kind',rootId)}
function treeNodeEl(n){var li=h('li',{role:'treeitem','aria-expanded':n.kids.length?'true':null},
  h('span',{class:'tname',text:vLabel(n.item)}),' ',pill(n.item.status),
  n.also.length?h('span',{class:'small mute',text:' also under '+n.also.join(', ')}):null,n.cut?h('span',{class:'pill warn',text:'loop'}):null);
 if(n.kids.length){var ul=h('ul',{role:'group'},n.kids.map(treeNodeEl));li.append(ul);
  li.firstChild.onclick=function(){var open=li.getAttribute('aria-expanded')==='true';li.setAttribute('aria-expanded',open?'false':'true');ul.hidden=open}}
 return li}
function treeEl(items){var out=Object.keys(TREE_MODES).map(function(m){return treeOf(items,m)}).filter(function(t){return t.roots.length});
 if(!out.length)return h('p',{class:'empty',text:'No "is a kind of" or "is part of" links here, so there is no tree to show.'});
 var inAny={};out.forEach(function(t){var walk=function(n){inAny[n.item.id]=1;n.kids.forEach(walk)};t.roots.forEach(walk)});
 var loose=items.filter(function(i){return !inAny[i.id]});
 return h('div',{class:'vtree'},out.map(function(t){return h('div',null,h('h4',{text:TREE_MODES[t.mode].label}),h('ul',{role:'tree','aria-label':TREE_MODES[t.mode].label},t.roots.map(treeNodeEl)))}),
  loose.length?h('p',{class:'small mute',text:'Not in a tree: '+loose.map(vLabel).join(', ')}):null)}
/* a Tree view on container pages */
VIEWKINDS.tree='Tree';
(function(){var vf=viewsFor;viewsFor=function(c){var v=vf.apply(this,arguments);return c&&c.kind!=='kanban'&&v.indexOf('tree')<0?v.concat(['tree']):v}})();
(function(){var rv=renderView;renderView=function(c,view){if(view!=='tree'||c.kind==='kanban')return rv.apply(this,arguments);return treeEl(elemsOf(c).items)}})();
/* the Library opens a vocabulary's tree */
function treePanel(vid){var vs=vocabList();vid=vid||(T&&isVocab(T)?T.id:(vocabsOf(T).home||(vs[0]&&vs[0].id)));if(!vid){modal('Tree',h('p',{class:'empty',text:'No vocabularies yet.'}));return}
 var sel=h('select',{id:'vt_v','aria-label':'Vocabulary'},vs.map(function(t){var o=h('option',{value:t.id,text:t.name});if(t.id===vid)o.selected=true;return o}));sel.onchange=function(){treePanel(sel.value)};
 modal('Tree',h('div',{class:'stack'},h('p',{class:'small mute',text:'Concepts are stored as a graph. This shows them as a tree. Something with two parents shows under both.'}),sel,treeEl(conceptsOf(vid))))}
(function(){var lp=libraryPanel;libraryPanel=function(){lp.apply(this,arguments);var st=dlg.querySelector('.stack');if(st&&vocabList().length)st.insertBefore(btn('Tree',function(){treePanel()}),st.children[1]||null)}})();
/* Claude reads a tree as nested names */
function treeTool(){return {name:'get_tree',description:'Read a hierarchy as a tree: mode kind ("is a kind of") or part ("is part of"). Give vocabulary (a name) for one of this workspace\'s vocabularies; leave it out for this workspace. Each node lists its children and any other parents.',
 inputSchema:{type:'object',properties:{vocabulary:{type:'string'},mode:{type:'string'}}},execute:function(a){a=a||{};var mode=TREE_MODES[a.mode]?a.mode:'kind',tid=T.id;
  if(a.vocabulary){var vt=vocabList().filter(function(t){return String(t.name).toLowerCase()===String(a.vocabulary).toLowerCase()})[0];if(!vt)return 'No vocabulary called '+a.vocabulary+'.';tid=vt.id}
  var plain=function(n){var o={name:vLabel(n.item)};if(n.also.length)o.alsoUnder=n.also;if(n.cut)o.loop=true;if(n.kids.length)o.children=n.kids.map(plain);return o};
  var t=treeOf((S.items||[]).filter(function(i){return i.topic===tid}),mode);return JSON.stringify({mode:mode,tree:t.roots.map(plain),notInTree:t.loose.length})}}}
(function(){var cT=chatTools;chatTools=function(){return cT().concat([treeTool()])}})();
