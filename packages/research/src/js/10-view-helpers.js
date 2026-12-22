/* ---------- views ---------- */
function sec(title){var k=[].slice.call(arguments,1);return h('section',{class:'card'},title?h('h2',{text:title}):null,k)}
function noTopic(){return sec('No workspace yet',h('p',{class:'mute',text:'Start a workspace first. Every view works inside one workspace.'}),h('button',{class:'btn primary',type:'button',onclick:newTopic,text:'Start a workspace'}))}
/* a box that scrolls sideways takes the keyboard's focus while it is wider than its place (WCAG 2.1.1) */
var scrollWatch=window.ResizeObserver?new ResizeObserver(function(es){es.forEach(function(e){var b=e.target;if(!b.isConnected){scrollWatch.unobserve(b);return}
 if(b.scrollWidth>b.clientWidth+1){b.tabIndex=0;b.setAttribute('role','group');b.setAttribute('aria-label',b._name)}else ['tabindex','role','aria-label'].forEach(function(a){b.removeAttribute(a)})})}):null;
function scrolls(b,name){b._name=name;if(scrollWatch)scrollWatch.observe(b);return b}
function tbl(heads,rows){return scrolls(h('div',{class:'scroll'},h('table',null,h('thead',null,h('tr',null,heads.map(function(x){return h('th',{text:x})}))),h('tbody',null,rows))),'Table: '+heads.filter(Boolean).join(', '))}
function td(){var k=[].slice.call(arguments);return h('td',null,k)}
function btn(label,fn,cls){return h('button',{class:'btn small '+(cls||''),type:'button',onclick:fn,text:label})}

var VIEWS={};
/* Long tables show ROWCAP rows, then a button for the next ROWCAP, so a big workspace never draws thousands of rows.
   key names the table; how far a person has opened it is kept per workspace until the page reloads. */
var ROWCAP=200,ROWSOPEN={};
function capRows(key,list,fn,cols){var k=(T?T.id:'')+':'+key,n=ROWSOPEN[k]||ROWCAP,out=list.slice(0,n).map(fn),left=list.length-n;
 if(left>0)out.push(h('tr',{class:'morerow'},h('td',{colspan:cols},h('button',{type:'button',class:'btn small',text:'Show '+Math.min(ROWCAP,left)+' more ('+left+' not shown)',onclick:function(){ROWSOPEN[k]=n+ROWCAP;render()}}))));
 return out}
