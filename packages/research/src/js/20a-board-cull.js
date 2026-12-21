/* ---------- large boards draw only what is in view ----------.
   A board with more than CULL.min boxes draws the boxes near the visible part, plus anything selected.
   Links draw when either end is drawn. Scrolling past the drawn band draws the board again for the new view.
   Smaller boards, and a board fitted to the screen, draw every box as before. */
var CULL={min:300,pad:800,view:{}};
function cullKey(c){return (c&&c.cid)||'main'}
/* the part of the board that was last in view, in board units; before any scroll, the top left of the board */
function cullView(c){var v=CULL.view[cullKey(c)],z=typeof bZoom==='function'?bZoom():1;
 return v||{x:0,y:0,w:(window.innerWidth||1280)/z,h:(window.innerHeight||900)/z}}
function cullBoxes(boxes,c){
 if(S.fit||boxes.length<=CULL.min)return {boxes:boxes,all:true};
 var v=cullView(c),P=CULL.pad,x0=v.x-P,y0=v.y-P,x1=v.x+v.w+P,y1=v.y+v.h+P,keep=[],i,b,id;
 for(i=0;i<boxes.length;i++){b=boxes[i];id=b.o.id;
  if((b.x+b.w>=x0&&b.x<=x1&&b.y+b.h>=y0&&b.y<=y1)||S.sel===id||S.from===id||S.multi.indexOf(id)>=0)keep.push(b)}
 return {boxes:keep,all:false,band:{x0:x0,y0:y0,x1:x1,y1:y1}}}
/* edges are drawn when one end is drawn, so a link that leaves the view still shows where it goes */
function cullEdge(shown,a,b){return shown.all||shown.ids[a]||shown.ids[b]}
function cullIds(shown){var ids={};shown.boxes.forEach(function(b){ids[b.o.id]=1});shown.ids=ids;return shown}
/* follow the scroll: remember the view, and draw again once it nears the edge of the drawn band */
function cullFollow(stage,svg,c,shown){
 var wrap=stage&&stage.querySelector&&stage.querySelector('.boardwrap');if(!wrap)return;
 var t=0;wrap.addEventListener('scroll',function(){if(t)return;t=requestAnimationFrame(function(){t=0;
  var k=svgScale(svg),vb=svg.viewBox.baseVal,v={x:vb.x+wrap.scrollLeft*k,y:vb.y+wrap.scrollTop*k,w:wrap.clientWidth*k,h:wrap.clientHeight*k};
  CULL.view[cullKey(c)]=v;
  if(shown.all||S.dragging)return;var B=shown.band,m=CULL.pad/2;
  if(v.x<B.x0+m&&B.x0>0||v.y<B.y0+m&&B.y0>0||v.x+v.w>B.x1-m||v.y+v.h>B.y1-m)render()})},{passive:true})}
