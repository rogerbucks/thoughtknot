/* ---------- stage motion (stream W, spec/20). ----------
 A thing that changes stage glides from where it was to where it goes, and a short note says the change.
 It wraps draw(): before drawing it notes where each element with a data-id sits; after, it glides changed ones home.
 View only: nothing here writes data. Reduced motion (device or Settings) shows the end at once. */
var MOTION={ms:420,most:40,noteMs:4000,prev:null,where:'',hand:{},notes:{},runs:[]};
/* each thing's stage fields as [field, value, words]; words say the new value */
function stageMap(){var m={};
 (P||[]).forEach(function(p){var st=p.stage||'Backlog';m[p.id]=[['stage',st,'Moved to '+st]]});
 (I||[]).forEach(function(i){var st=i.status||'not checked';m[i.id]=[['status',st,'Now '+st]]});
 (typeof capsHere==='function'?capsHere():[]).forEach(function(c){var st=c.state||'new';m[c.id]=[['state',st,'Now '+((typeof CAP_STATE!=='undefined'&&CAP_STATE[st])||st)]]});
 return m}
function stageChanged(was,now){if(!was||!now)return '';for(var k=0;k<now.length;k++){var w=was.find(function(x){return x[0]===now[k][0]});if(w&&w[1]!==now[k][1])return now[k][2]}return ''}
function motionStill(){var b=document.body;if(b&&b.classList.contains('less-motion'))return true;if(b&&b.classList.contains('full-motion'))return false;try{return !!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)}catch(e){return false}}
function motionWhere(){return [S.view,S.topicId||'',S.page||'',S.fc||''].join('|')}
/* where each element with a data-id is on screen; the same id twice (one item in two containers) keeps its order */
function motionSpots(){var out={},seen={};
 document.querySelectorAll('#view [data-id]').forEach(function(el){var id=el.getAttribute('data-id');if(!id)return;var n=seen[id]=(seen[id]||0)+1,r=el.getBoundingClientRect();out[id+'#'+n]={x:r.left,y:r.top,el:el}});
 return out}
/* end every running glide at its end */
function motionStop(){MOTION.runs.splice(0).forEach(function(f){f()})}
function glideHtml(el,dx,dy){if(!el.animate)return;var a=el.animate([{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'none'}],{duration:MOTION.ms,easing:'cubic-bezier(.2,.8,.2,1)'});
 var stop=function(){try{a.finish()}catch(e){}};MOTION.runs.push(stop);a.onfinish=function(){var k=MOTION.runs.indexOf(stop);if(k>=0)MOTION.runs.splice(k,1)}}
/* an SVG box: tween its translate() in the drawing's own units, then put back the exact attribute */
function glideSvg(el,dx,dy){var t=el.getAttribute('transform')||'',m=/translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\s*\)/.exec(t);if(!m)return;
 var x=+m[1],y=+m[2],ctm=el.ownerSVGElement&&el.ownerSVGElement.getScreenCTM(),sc=ctm&&ctm.a?ctm.a:1,ux=dx/sc,uy=dy/sc,t0=0,done=false;
 el.classList.add('gliding');
 var end=function(){if(done)return;done=true;el.setAttribute('transform',t);el.classList.remove('gliding');var k=MOTION.runs.indexOf(end);if(k>=0)MOTION.runs.splice(k,1)};
 MOTION.runs.push(end);
 var step=function(ts){if(done)return;if(!t0)t0=ts;var f=Math.min(1,(ts-t0)/MOTION.ms),e=1-Math.pow(1-f,3);
  el.setAttribute('transform',t.replace(m[0],'translate('+(x+ux*(1-e))+' '+(y+uy*(1-e))+')'));if(f<1)requestAnimationFrame(step);else end()};
 el.setAttribute('transform',t.replace(m[0],'translate('+(x+ux)+' '+(y+uy)+')'));requestAnimationFrame(step)}
/* the words: a note on the element, kept across redraws until it times out, and the live region */
function motionSay(text){var r=document.getElementById('motionSay');if(!r){r=h('div',{id:'motionSay',class:'sr-only','aria-live':'polite'});document.body.append(r)}r.textContent=text}
function motionNotes(){var t=Date.now();Object.keys(MOTION.notes).forEach(function(id){var n=MOTION.notes[id];if(n.until<t){delete MOTION.notes[id];return}
 document.querySelectorAll('#view [data-id="'+id+'"]').forEach(function(el){if(el.querySelector('.stagenote'))return;
  if(el instanceof SVGElement){var bb=el.getBBox?el.getBBox():{x:0,y:0};el.append(s('text',{class:'stagenote',x:bb.x,y:bb.y-4,'font-size':11.5},n.text))}
  else el.append(h('span',{class:'stagenote',text:n.text}))})})}
function motionAfter(spots){
 var now=stageMap(),was=MOTION.prev,where=motionWhere(),same=where===MOTION.where;MOTION.prev=now;MOTION.where=where;
 if(!was)return;
 var changed=Object.keys(now).map(function(id){return [id,stageChanged(was[id],now[id])]}).filter(function(x){return x[1]});
 if(changed.length){var t=Date.now()+MOTION.noteMs,names=[];
  changed.forEach(function(c){MOTION.notes[c[0]]={text:c[1],until:t};names.push(c[1])});
  motionSay(changed.length>MOTION.most?changed.length+' things changed stage.':names.join('. ')+'.');
  setTimeout(function(){if(Object.keys(MOTION.notes).length)render()},MOTION.noteMs+50)}
 motionNotes();
 if(!changed.length||!same||!spots||changed.length>MOTION.most||motionStill())return;
 var hand=MOTION.hand,t0=Date.now();MOTION.hand={};
 changed.forEach(function(c){var id=c[0];if(hand[id]&&t0-hand[id]<2000)return;var n=0;
  document.querySelectorAll('#view [data-id="'+id+'"]').forEach(function(el){n++;var o=spots[id+'#'+n];if(!o)return;var r=el.getBoundingClientRect(),dx=o.x-r.left,dy=o.y-r.top;
   if(Math.abs(dx)<2&&Math.abs(dy)<2)return;if(el instanceof SVGElement)glideSvg(el,dx,dy);else glideHtml(el,dx,dy)})})}
/* a press ends every glide; a drag marks what the person moved by hand, so it does not glide back */
(function(){var down=null;
 document.addEventListener('pointerdown',function(e){motionStop();var el=e.target&&e.target.closest&&e.target.closest('#view [data-id]');down=el?{id:el.getAttribute('data-id'),x:e.clientX,y:e.clientY}:null},true);
 document.addEventListener('pointerup',function(e){if(down&&Math.abs(e.clientX-down.x)+Math.abs(e.clientY-down.y)>4)MOTION.hand[down.id]=Date.now();down=null},true);
})();
var drawBeforeMotion=draw;
draw=function(){
 var spots=null;try{spots=motionWhere()===MOTION.where?motionSpots():null}catch(e){}
 var held=S.dragging;
 drawBeforeMotion.apply(this,arguments);
 if(!held)try{motionAfter(spots)}catch(e){}
};
