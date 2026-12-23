/* ---------- views ---------- */
function sec(title){var k=[].slice.call(arguments,1);return h('section',{class:'card'},title?h('h2',{text:title}):null,k)}
function noTopic(){return sec('No workspace yet',h('p',{class:'mute',text:'Start a workspace first. Every view works inside one workspace.'}),h('button',{class:'btn primary',type:'button',onclick:newTopic,text:'Start a workspace'}))}
/* a table wider than its place becomes a box that scrolls by itself (.wide), so its header stays in sight (97e) */
/* a box that scrolls takes the keyboard's focus while it holds more than fits (WCAG 2.1.1) */
var scrollWatch=window.ResizeObserver?new ResizeObserver(function(es){es.forEach(function(e){var b=e.target;if(!b.isConnected){scrollWatch.unobserve(b);return}
 if(b.classList.contains('scroll'))b.classList.toggle('wide',b.scrollWidth>b.clientWidth+1);
 if(b.scrollWidth>b.clientWidth+1||((b.classList.contains('fulllist')||b.classList.contains('tview'))&&b.scrollHeight>b.clientHeight+1)){b.tabIndex=0;b.setAttribute('role','group');b.setAttribute('aria-label',b._name)}else ['tabindex','role','aria-label'].forEach(function(a){b.removeAttribute(a)})})}):null;
function scrolls(b,name){b._name=name;if(scrollWatch)scrollWatch.observe(b);return b}
function tbl(heads,rows){return scrolls(h('div',{class:'scroll'},h('table',null,h('thead',null,h('tr',null,heads.map(function(x){return h('th',{text:x})}))),h('tbody',null,rows))),'Table: '+heads.filter(Boolean).join(', '))}
function td(){var k=[].slice.call(arguments);return h('td',null,k)}
function btn(label,fn,cls){return h('button',{class:'btn small '+(cls||''),type:'button',onclick:fn,text:label})}

var VIEWS={};
