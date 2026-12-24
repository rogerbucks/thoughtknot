/* ---------- what a picture holds (spec/22) ----------
   Mood, layout, content and palette. Analyse picture (in an image's Focus, or its context menu) asks Claude to look at the picture and
   counts its colours here, from the pixels. Each finding is saved as a property of the image, marked
   not checked, with where it came from; only the person's Confirm makes one official. */
var IA={keys:['sentiment','layout','relations','text','objects','data','palette'],
 names:{sentiment:'Likely sentiment',layout:'Where things sit',relations:'How they sit relative to each other',text:'Words in the picture',objects:'Things shown',data:'Information and data',palette:'Colour palette'},
 moods:['positive','negative','neutral','mixed'],sure:['low','medium','high'],max:30,len:200,textLen:4000,px:96};
/* a short fingerprint of the picture as shown (source and crop), so a finding can say the picture changed since */
function iaPrint(m){var t=String(m.svg||m.asset||m.url||'')+'|'+JSON.stringify(m.crop||null)+'|'+String(m.nw||'')+'x'+String(m.nh||''),h1=2166136261;for(var i=0;i<t.length;i++){h1^=t.charCodeAt(i);h1=Math.imul(h1,16777619)}return (h1>>>0).toString(36)}
function iaInfo(m,k){return ((m&&m.propInfo)||{})[k]||null}
function iaHas(m){return IA.keys.some(function(k){return m&&m.props&&m.props[k]!=null})}
function iaStale(m){return IA.keys.some(function(k){var i=iaInfo(m,k);return i&&i.pic&&i.pic!==iaPrint(m)})}
/* the picture as shown (cropped), drawn on a canvas: for Claude (PNG) and for counting colours */
function iaCanvas(m,maxSide){var host=imgBlocked(m);if(host)return Promise.reject(new Error('Load the picture from '+host+' first.'));var src=imgSrc(m);if(!src)return Promise.reject(new Error('This image has no picture to read.'));
 return new Promise(function(ok,no){var im=new Image(),t=setTimeout(function(){no(new Error('The picture did not load.'))},10000);
  im.onload=function(){clearTimeout(t);var n={w:im.naturalWidth||+m.nw||400,h:im.naturalHeight||+m.nh||300},c=imgCrop(m),sx=c.x*n.w,sy=c.y*n.h,sw=Math.max(1,c.w*n.w),sh=Math.max(1,c.h*n.h),k=Math.min(1,maxSide/Math.max(sw,sh)),cv=document.createElement('canvas');
   cv.width=Math.max(1,Math.round(sw*k));cv.height=Math.max(1,Math.round(sh*k));var g=cv.getContext('2d');if(!g){no(new Error('This browser cannot read pictures.'));return}
   g.fillStyle='#ffffff';g.fillRect(0,0,cv.width,cv.height);g.drawImage(im,sx,sy,sw,sh,0,0,cv.width,cv.height);ok(cv)};
  im.onerror=function(){clearTimeout(t);no(new Error('The picture did not load.'))};im.src=src})}
function iaReadable(cv){try{cv.getContext('2d').getImageData(0,0,1,1);return true}catch(e){return false}}
/* palette: colours counted from the pixels, near ones merged, up to six, each with its share */
function iaPalette(cv){var w=cv.width,hh=cv.height,d=cv.getContext('2d').getImageData(0,0,w,hh).data,b={},n=0;
 for(var i=0;i<d.length;i+=4){if(d[i+3]<128)continue;var k=(d[i]>>4)+','+(d[i+1]>>4)+','+(d[i+2]>>4),x=b[k]||(b[k]={r:0,g:0,b:0,n:0});x.r+=d[i];x.g+=d[i+1];x.b+=d[i+2];x.n++;n++}
 var cs=Object.keys(b).map(function(k){var x=b[k];return {r:x.r/x.n,g:x.g/x.n,b:x.b/x.n,n:x.n}}).sort(function(a,c){return c.n-a.n}),out=[];
 cs.forEach(function(c){var near=out.find(function(o){return Math.hypot(o.r-c.r,o.g-c.g,o.b-c.b)<48});if(near){var t=near.n+c.n;near.r=(near.r*near.n+c.r*c.n)/t;near.g=(near.g*near.n+c.g*c.n)/t;near.b=(near.b*near.n+c.b*c.n)/t;near.n=t}else out.push(c)});
 var hex=function(v){return ('0'+Math.round(v).toString(16)).slice(-2)};
 return out.sort(function(a,c){return c.n-a.n}).slice(0,6).filter(function(c){return n&&c.n/n>=0.01}).map(function(c){return '#'+hex(c.r)+hex(c.g)+hex(c.b)+' '+Math.round(100*c.n/n)+'%'})}
var IA_PRE='Look at this picture from a research canvas and describe what it holds. Reply with one JSON object only, with these keys: "sentiment": {"label": one of positive, negative, neutral, mixed, "tone": one or two words, "confidence": low, medium or high, "why": one sentence}; "elements": up to 12 main parts, each {"name": short, "where": its place in plain words such as "top left" or "centre", "box": [left, top, width, height] in per cent of the picture}; "relations": up to 12 short sentences on where parts sit relative to each other; "text": every word written in the picture, exactly as written, or ""; "objects": things shown, short names; "data": facts, numbers, chart or table values the picture states, each with its label. Only what the picture shows: do not guess, add, judge people or name real people from their faces. [img-analyse]';
/* only what was asked for, as plain short strings and numbers within range */
function iaParse(t){var m=/\{[\s\S]*\}/.exec(String(t||'')),o;if(!m)return null;try{o=JSON.parse(m[0])}catch(e){return null}if(!o||typeof o!=='object'||Array.isArray(o))return null;
 var str=function(v,n){return typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,n||IA.len):''},list=function(v){return Array.isArray(v)?v.map(function(x){return str(x)}).filter(Boolean).slice(0,IA.max):[]},num=function(v){v=+v;return isFinite(v)?Math.max(0,Math.min(100,Math.round(v*10)/10)):null};
 var out={},s=o.sentiment;
 if(s&&typeof s==='object'&&IA.moods.indexOf(str(s.label).toLowerCase())>=0){var tone=str(s.tone,40),sure=IA.sure.indexOf(str(s.confidence).toLowerCase())>=0?str(s.confidence).toLowerCase():'low';
  out.sentiment={v:str(s.label).toLowerCase()+(tone?' ('+tone+')':''),sure:sure,why:str(s.why,300)}}
 if(Array.isArray(o.elements)){var els=o.elements.filter(function(e){return e&&typeof e==='object'&&str(e.name)}).slice(0,12).map(function(e){var b=Array.isArray(e.box)&&e.box.length===4?e.box.map(num):null;if(b&&b.some(function(x){return x==null}))b=null;if(b){b[2]=Math.min(b[2],100-b[0]);b[3]=Math.min(b[3],100-b[1])}return {name:str(e.name,80),where:str(e.where,80),box:b}});
  if(els.length)out.layout={v:els.map(function(e){return e.name+(e.where?': '+e.where:'')}),boxes:els.map(function(e){return e.box?{name:e.name,b:e.box}:null}).filter(Boolean)}}
 ['relations','objects','data'].forEach(function(k){var l=list(o[k]);if(l.length)out[k]={v:l}});
 var tx=str(o.text,IA.textLen);if(tx)out.text={v:tx};
 return out}
function iaAnalyse(m){
 if(!m)return Promise.resolve();var id=m.id,pic=iaPrint(m),at=now();
 return iaCanvas(m,1024).then(function(cv){
  var readable=iaReadable(cv),found={};
  if(readable)found.palette={v:iaPalette(cv),by:'page',how:'Counted from the picture\'s pixels in this page'};
  var ask=!S.sample?Promise.resolve({why:'Claude is not available in this view, so only the palette was read.'}):!(S.limits&&S.limits.images)?Promise.resolve({why:'Claude cannot look at pictures in this view, so only the palette was read.'}):!readable?Promise.resolve({why:'This picture is linked from another site, so this page cannot pass it to Claude or count its colours. Upload it to analyse it.'}):
   new Promise(function(ok){cv.toBlob(function(b){ok(b)},'image/png')}).then(function(blob){if(!blob)return {why:'The picture could not be prepared for Claude.'};
    return S.sample(IA_PRE,{images:[blob],about:[id],modelTier:'default',cache:false}).then(function(r){var p=iaParse(r&&r.text);if(!p)return {why:'Claude\'s answer could not be read, so only the palette was saved.'};return {p:p}})}).catch(function(e){return {why:'Claude could not look at the picture: '+((e&&e.message)||'no answer')+'.'}});
  return ask.then(function(r){if(r.p)Object.keys(r.p).forEach(function(k){found[k]=Object.assign({by:'claude',how:'Claude looked at the picture'},r.p[k])});return iaSave(id,found,pic,at,r.why)});
 },function(e){throw new Error((e&&e.message)||'The picture could not be read.')});
}
/* one patch of the image: new findings replace only findings still not checked; confirmed and edited ones stay */
function iaSave(id,found,pic,at,why){var m=imgById(id);if(!m)throw new Error('The image was deleted.');
 var props=Object.assign({},m.props||{}),info=Object.assign({},m.propInfo||{}),boxes=m.layoutBoxes||null,kept=[],n=0,old={props:m.props||null,propInfo:m.propInfo||null,layoutBoxes:m.layoutBoxes||null};
 Object.keys(found).forEach(function(k){var f=found[k],was=info[k];if(was&&was.status&&was.status!=='not checked'){kept.push(IA.names[k]);return}
  props[k]=f.v;var i={status:'not checked',by:f.by,how:f.how,at:at,pic:pic};if(f.sure)i.sure=f.sure;if(f.why)i.why=f.why;info[k]=i;if(k==='layout')boxes=f.boxes&&f.boxes.length?f.boxes:null;n++});
 if(!n){if(why)toast(why);else if(kept.length)toast('Nothing new: every finding is already confirmed or edited.');return Promise.resolve()}
 var write=function(){return patch('boardels',id,{props:props,propInfo:info,layoutBoxes:boxes})};
 return (typeof asSrc==='function'?asSrc('ai',write):write()).then(function(){
  bev('Claude read the picture "'+imgLabel(m)+'": '+IA.keys.filter(function(k){return found[k]}).map(function(k){return IA.names[k].toLowerCase()}).join(', ')+' (image '+id+', not checked)');
  iaUndoable(id,n+' finding'+(n===1?'':'s')+' saved as not checked.'+(kept.length?' Kept as you set: '+kept.join(', ')+'.':'')+(why?' '+why:''),function(){return patch('boardels',id,old)})})}
/* the person's own actions: Confirm makes a finding official; an edit makes it theirs (my link); Remove takes it off */
function iaSet(m,k,f,msg){var props=Object.assign({},m.props||{}),info=Object.assign({},m.propInfo||{}),old={props:m.props||null,propInfo:m.propInfo||null,layoutBoxes:m.layoutBoxes||null},extra={};
 if(f.remove){delete props[k];delete info[k];if(k==='layout')extra.layoutBoxes=null}else{if('v' in f)props[k]=f.v;info[k]=Object.assign({},info[k]||{},f.info)}
 return patch('boardels',m.id,Object.assign({props:props,propInfo:info},extra)).then(function(){iaUndoable(m.id,msg,function(){return patch('boardels',m.id,old)})})}
/* the Focus dialog is modal, so its own Undo line stands in for the toast while it is open; the section is redrawn in place */
function iaUndoable(id,msg,fn){S.iaUndo={id:id,msg:msg,fn:fn};toastUndo(msg,function(){S.iaUndo=null;return fn()})}
function iaRefresh(id){setTimeout(function(){var x=imgById(id);if(!x)return;var old=dlg.open&&dlg.querySelector('.imgfocus .iasec');if(!old){imgFocus(x);return}old.replaceWith(iaSection(x));var bx=dlg.querySelector('.imgpv .iaboxes');if(bx)bx.remove();iaDrawBoxes(x)},400)}
function iaValText(v){return Array.isArray(v)?v.join('\n'):String(v==null?'':v)}
function iaSection(m){
 var sec0=h('div',{class:'iasec'},h('h3',{text:'What the picture holds'}));
 var run=h('button',{class:'btn small primary',type:'button',onclick:function(){run.disabled=true;run.textContent='Looking at the picture\u2026';iaAnalyse(imgById(m.id)||m).then(function(){iaRefresh(m.id)},function(e){run.disabled=false;run.textContent='Analyse picture';toast((e&&e.message)||'The picture could not be read.')})},text:iaHas(m)?'Analyse again':'Analyse picture'});
 /* append writes a missing part as the word null, so those are left out */
 sec0.append.apply(sec0,[h('p',{class:'small mute',text:'Claude looks at the picture for its likely sentiment, where things sit, its words, things and data; the palette is counted from the pixels here. Each finding is saved as not checked, with where it came from, until you confirm it.'}),
  S.iaUndo&&S.iaUndo.id===m.id?h('p',{class:'iaundo small',role:'status'},S.iaUndo.msg+' ',btn('Undo',function(){var u=S.iaUndo;S.iaUndo=null;u.fn().then(function(){toast('Undone.');iaRefresh(m.id)}).catch(handleErr)})):null,
  iaStale(m)?h('p',{class:'banner',text:'The picture changed since some findings were read. Analyse again to refresh the ones not yet confirmed.'}):null,h('div',{class:'row'},run,m.layoutBoxes&&m.layoutBoxes.length?btn(S.iaBoxes?'Hide layout boxes':'Show layout boxes',function(){S.iaBoxes=!S.iaBoxes;imgFocus(imgById(m.id)||m)}):null)].filter(Boolean));
 IA.keys.forEach(function(k){var v=(m.props||{})[k];if(v==null)return;var i=iaInfo(m,k)||{},st=i.status||'not checked';
  var val=k==='palette'?h('div',{class:'row iapal'},(Array.isArray(v)?v:[]).map(function(c){var hx=/^#[0-9a-f]{6}/i.exec(String(c));return h('span',{class:'iasw'},hx?h('i',{style:'background:'+hx[0]}):null,String(c))})):Array.isArray(v)?h('ul',{class:'small'},v.map(function(x){return h('li',{text:String(x)})})):h('p',{class:'small iatext',text:String(v)});
  var prov=(i.by==='claude'?'Claude':i.by==='page'?'This page':'You')+' \u00b7 '+(i.how||'')+(i.at?' \u00b7 '+new Date(i.at).toLocaleString([],{dateStyle:'medium',timeStyle:'short'}):'')+(i.sure?' \u00b7 '+i.sure+' confidence':'')+(i.pic&&i.pic!==iaPrint(m)?' \u00b7 picture changed since':'')+(st==='official'&&i.confirmedAt?' \u00b7 confirmed '+new Date(i.confirmedAt).toLocaleDateString():'');
  var acts=[
   st!=='official'?{label:'Confirm',cls:'primary',run:function(){iaSet(imgById(m.id)||m,k,{info:{status:'official',confirmedBy:S.me||'',confirmedAt:now()}},IA.names[k]+' confirmed.').then(function(){iaRefresh(m.id)}).catch(handleErr)}}:null,
   {label:'Edit',run:function(){var ta=h('textarea',{rows:k==='text'?5:Math.min(8,Math.max(2,iaValText(v).split('\n').length)),'aria-label':'Edit '+IA.names[k]});ta.value=iaValText(v);
    modal('Edit: '+IA.names[k],h('div',{class:'frm'},h('div',{class:'fld'},ta,h('small',{text:Array.isArray(v)?'One per line. Your words are saved as yours (my link), not official, until you confirm them.':'Your words are saved as yours (my link), not official, until you confirm them.'})),
     h('div',{class:'frow'},h('button',{class:'btn',type:'button',onclick:function(){imgFocus(imgById(m.id)||m)},text:'Back'}),h('button',{class:'btn primary',type:'button',onclick:function(){var t=ta.value.trim(),nv=Array.isArray(v)?t.split('\n').map(function(x){return x.trim().slice(0,IA.len)}).filter(Boolean).slice(0,IA.max):t.slice(0,k==='text'?IA.textLen:IA.len);
      iaSet(imgById(m.id)||m,k,{v:nv,info:{status:'my link',by:'you',how:'Written by you',at:now(),pic:iaPrint(m),sure:null,why:null}},IA.names[k]+' saved as yours.').then(function(){iaRefresh(m.id)}).catch(handleErr)},text:'Save'}))));ta.focus()}},
   {label:'Remove',cls:'danger',run:function(){iaSet(imgById(m.id)||m,k,{remove:true},IA.names[k]+' removed.').then(function(){iaRefresh(m.id)}).catch(handleErr)}}].filter(Boolean).concat(iaUses(m,k));
  var about=function(){return {key:'ia'+m.id+k,title:IA.names[k]+': is this right?',about:'Read from a picture. The picture itself is not sent',items:[itemById(m.itemId)].filter(Boolean),details:['Finding: '+iaValText(v),'Why: '+(i.why||'not given'),'Where it came from: '+prov,'Status: '+st]}};
  sec0.append(h('div',{class:'iaprop','data-k':k},h('div',{class:'row'},h('b',{text:IA.names[k]}),' ',pill(st),h('span',{class:'sp'}),h('div',{class:'acts'},st!=='official'?talkActs(acts,about):acts.map(function(a){return btn(a.label,a.run,a.cls)}))),val,i.why?h('p',{class:'small mute',text:'Why: '+i.why}):null,h('p',{class:'small mute iaprov',text:prov})));
 });
 return sec0}
/* layout boxes over the Focus preview, named, so the person can see what Claude meant */
function iaDrawBoxes(m){var pv=dlg.querySelector('.imgpv');if(!pv||!S.iaBoxes||!(m.layoutBoxes||[]).length)return;var vb=(pv.getAttribute('viewBox')||'').split(' ').map(Number),W=vb[2],H=vb[3],c=imgCrop(m),g=s('g',{class:'iaboxes'});
 m.layoutBoxes.forEach(function(x){var b=x.b||[];if(b.length!==4)return;var X=(c.x+c.w*b[0]/100)*W,Y=(c.y+c.h*b[1]/100)*H,w2=c.w*b[2]/100*W,h2=c.h*b[3]/100*H;g.append(s('rect',{x:X,y:Y,width:w2,height:h2}),s('text',{x:X+3,y:Y+12,'font-size':11},trunc(x.name,30)))});pv.append(g)}
var _iaFocus=imgFocus;imgFocus=function(m){if(m&&S.iaUndo&&S.iaUndo.id!==m.id)S.iaUndo=null;_iaFocus(m);if(!m||!dlg.open)return;var body=dlg.querySelector('.imgfocus');if(!body)return;var last=body.querySelector(':scope>.frow:last-child');var m2=imgById(m.id)||m;body.insertBefore(iaSection(m2),last||null);iaDrawBoxes(m2)};
var _iaState=boardState;boardState=function(){var st=_iaState();(st.images||[]).forEach(function(x){var m=imgById(x.id);if(!m||!iaHas(m))return;x.holds={};IA.keys.forEach(function(k){if(m.props[k]!=null)x.holds[k]={value:m.props[k],status:(iaInfo(m,k)||{}).status||'not checked'}})});return st};
if(typeof ctxAction==='function')ctxAction({id:'image.analyse',group:'a',label:'Analyse picture',when:function(t){return !!(t&&t.id&&imgById(t.id))},run:function(t){var m=imgById(t.id);if(m)iaAnalyse(m).catch(handleErr)}});
