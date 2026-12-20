/* ---------- images and SVG pictures on boards (stream K) ----------
   An image is a board element (boardels type 'image'). Uploads go to the
   runtime's asset store; small SVG files are kept as text in the record so
   their text and colours can be edited. The board code in 20 and 37 only
   knows notes, items and groups, so this module wraps its entry points. */
var IMG={maxW:360,svgMax:100000,maxFiles:10,colours:24,texts:60};
MINW.image=40;MINH.image=30;
function isImg(e){return !!e&&e.type==='image'}
function imgById(id){return EL.find(function(e){return e.id===id&&isImg(e)})}
function imgsIn(c){c=c||MAIN;return EL.filter(function(e){return isImg(e)&&inC(e,c)})}
function imgSafeUrl(u){u=String(u||'');return /^https:\/\//.test(u)||/^\/_blob\//.test(u)||/^blob:/.test(u)?u:''}
/* stored SVG text may come from another person's copy: it is cleaned again before it is shown */
var SVG_CLEAN={};function imgSvgClean(t){if(SVG_CLEAN[t]!=null)return SVG_CLEAN[t];var out='';try{out=new XMLSerializer().serializeToString(imgSvgParse(t))}catch(e){out='<svg xmlns="http://www.w3.org/2000/svg"/>'}if(Object.keys(SVG_CLEAN).length>200)SVG_CLEAN={};SVG_CLEAN[t]=out;return out}
function imgSrc(m){if(m.svg)return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(imgSvgClean(String(m.svg)));if(m.asset)return imgSafeUrl(m.src)||'/_blob/'+encodeURIComponent(m.asset);return imgBlocked(m)?'':imgSafeUrl(m.url)}
/* a picture linked from another website loads only after the person allows that site (spec/12, 83-services).
   Uploads and SVG text are part of the app, so they need no question. Allow once lasts until the page reloads. */
IMG.once={};
function imgHost(m){if(!m||m.svg||m.asset||!m.url)return '';try{return new URL(m.url).hostname}catch(e){return ''}}
function imgSiteOk(host){if(!host||typeof svcOk!=='function'||IMG.once[host]||svcOk('site:'+host))return true;svcStart();return false}
function imgBlocked(m){var host=imgHost(m);return host&&!imgSiteOk(host)?host:''}
function imgLoadSite(host,why){return svcAllow('site:'+host,why||'To show pictures linked from this website,').then(function(){IMG.once[host]=1})}
function imgCrop(m){var c=m.crop||{};return {x:+c.x||0,y:+c.y||0,w:+c.w||1,h:+c.h||1}}
function imgNat(m){return {w:+m.nw||400,h:+m.nh||300}}
function imgAspect(m,cr){var n=imgNat(m),c=cr||imgCrop(m);return (n.w*c.w)/(n.h*c.h)||1}
function imgLabel(m){return m.name||m.alt||(m.svg?'SVG picture':'Image')}
function imgW(m){return Math.max(MINW.image,Math.round(m.w||Math.min(IMG.maxW,imgNat(m).w)))}
function imgH(m){return Math.max(MINH.image,Math.round(m.h||imgW(m)/imgAspect(m)))}
/* the picture, cropped, fitted inside w x hh (a nested svg clips to its viewBox) */
function imgPic(m,w,hh,full){var n=imgNat(m),c=full?{x:0,y:0,w:1,h:1}:imgCrop(m);
 var host=imgBlocked(m);if(host)return s('svg',{class:'imgpic imgask',x:0,y:0,width:w,height:hh},s('rect',{x:0,y:0,width:w,height:hh}),
  s('text',{x:8,y:18,'font-size':11},'Linked from '+host),s('text',{x:8,y:34,'font-size':11},'Not loaded until you allow it.'));
 var im=s('image',{href:imgSrc(m),x:0,y:0,width:n.w,height:n.h,preserveAspectRatio:'none'});
 im.addEventListener('error',function(){var g=im.closest('.imgbox');if(g)g.classList.add('broken')});
 return s('svg',{class:'imgpic',x:0,y:0,width:w,height:hh,viewBox:(c.x*n.w)+' '+(c.y*n.h)+' '+(c.w*n.w)+' '+(c.h*n.h),preserveAspectRatio:'xMidYMid meet'},im)}
function imgG(b,cls){var m=b.o;
 return s('g',{class:'imgbox drag'+cls,'data-id':m.id,transform:'translate('+b.x+' '+b.y+')',role:'img','aria-label':imgLabel(m)+(m.alt?': '+m.alt:'')},
  s('rect',{x:0,y:0,width:b.w,height:b.h,rx:4}),imgPic(m,b.w,b.h),
  s('text',{class:'imgerr',x:8,y:18,'font-size':11},'Image could not load'),
  s('title',null,imgLabel(m)+(m.alt?': '+m.alt:'')+'. Double-click or press Enter to focus.'),cmBadge(m.id,b.w),edgeHandles(b.w,b.h,'image'))}

/* ---------- several records in one change (spec/12) ----------
   Through runOps, each op with its undo. A failure takes back everything written, so the board
   never keeps half a change, and one Undo takes back the whole change. */
function elPath(id,o){return storePath('boardels',homeOf('boardels',id,o))+'/'+id}
function elData(id,o,isNew){var d=bare(o);delete d.id;delete d._home;d.updatedAt=now();if(isNew)d.rev=1;if(typeof validateRec==='function')validateRec('boardels',Object.assign({id:id},d),false);return d}
function elAdd(id,o){var p=elPath(id,o);return {set:p,data:elData(id,o,true),undo:{del:p}}}
function elDel(r){var p=elPath(r.id,r),d=bare(r);delete d.id;delete d._home;return {del:p,undo:{set:p,data:d}}}
function elRun(build,label,msg){var ops;try{ops=build()}catch(e){return Promise.reject(e)}if(!ops.length)return Promise.resolve([]);
 return runOps(ops,label).then(function(log){if(msg)toastUndo(msg,function(){return undoOps(log)});return log},
  function(e){return undoOps(e.log||[]).catch(function(){}).then(function(){throw new Error('Nothing was changed: '+((e&&e.message)||'a save failed')+'.')})})}
/* the integrity checks (48) cap plain text fields at 20,000 characters; an SVG may be up to 100 KB */
function imgAllowSvg(){if(typeof LONG_FIELDS==='object'&&LONG_FIELDS)LONG_FIELDS.svg=1}

/* ---------- hooks into the board ---------- */
var _imgBoxOf=boxOf;boxOf=function(id,c){var m=imgById(id);if(m)return {x:m.x||0,y:m.y||0,w:imgW(m),h:imgH(m),kind:'image',o:m};return _imgBoxOf(id,c)};
var _imgAllBoxes=allBoxes;allBoxes=function(except,c){var out=_imgAllBoxes(except,c);imgsIn(c).forEach(function(m){if(m.id!==except)out.push(boxOf(m.id,c))});return out};
var _imgBoardSvg=boardSvg;boardSvg=function(c){c=c||MAIN;var st=_imgBoardSvg(c),svg=st.querySelector('svg.board');if(svg){imgDraw(svg,c);imgDropOn(svg,c)}return st};
var _imgClickBox=clickBox;clickBox=function(id,c){if(!S.connect&&imgById(id)){S.sel=id;render();if(!S.imgTip){S.imgTip=1;toast('Double-click the image, or press Enter, to focus it: crop, resize, describe or edit an SVG.')}return}return _imgClickBox(id,c)};
var _imgInline=inlineEdit;inlineEdit=function(svg,id,c){var m=imgById(id);if(m)return imgFocus(m);return _imgInline(svg,id,c)};
var _imgFit=fitBox;fitBox=function(id,c){var m=imgById(id);if(!m)return _imgFit(id,c);var old={w:m.w||null,h:m.h||null},w=imgW(m);
 return patch('boardels',id,{w:w,h:Math.round(w/imgAspect(m))}).then(function(){toastUndo('Image fitted to its picture.',function(){return patch('boardels',id,old)})}).catch(handleErr)};
var _imgResize=resizeTo;resizeTo=function(id,c,r,edge){var m=imgById(id);if(!m)return _imgResize(id,c,r,edge);
 return patch('boardels',id,{x:Math.max(0,Math.round(r.x)),y:Math.max(0,Math.round(r.y)),w:Math.round(r.w),h:Math.round(r.h)}).then(function(){bev('You resized an image "'+imgLabel(m)+'" (image '+id+')')})};
var _imgCopy=copyBox;copyBox=function(b,x,y,c){if(b.kind!=='image')return _imgCopy(b,x,y,c);var o=bare(b.o),id=uid();o.x=x;o.y=y;o.copyOf=b.o.id;o.by='you';o.uid=S.me||'';o.createdAt=now();delete o._home;
 return put('boardels',id,o).then(function(){bev('You copied an image "'+imgLabel(o)+'" (image '+id+')');toastUndo('Copied the image.',function(){return del('boardels',id)})})};
var _imgState=boardState;boardState=function(){var st=_imgState();st.images=EL.filter(isImg).map(function(m){return {id:m.id,board:cName(m.container||'main'),name:m.name||'',alt:m.alt||'',kind:m.svg?'svg':'image',source:m.url||'',cropped:!!m.crop}});return st};
var _imgMap=VIEWS.map;VIEWS.map=function(){var root=_imgMap();var b=[].slice.call(root.querySelectorAll('button')).find(function(x){return x.textContent==='Add note'});if(b)b.after(imgAddBtn(MAIN,'btn'));return root};

function imgDraw(svg,c){
 var ims=imgsIn(c),here={};itemsIn(c).forEach(function(i){here[i.id]=1});EL.forEach(function(e){if((e.type==='note'||isImg(e))&&inC(e,c))here[e.id]=1});
 var first=svg.querySelector(':scope>.drag'),eg=svg.querySelectorAll(':scope>g')[1];
 ims.forEach(function(m){var b=boxOf(m.id,c),cls=(S.sel===m.id||S.from===m.id?' sel':'')+(S.multi.indexOf(m.id)>=0?' msel':'')+(focusDim(m)?' dim':'');svg.insertBefore(imgG(b,cls),first)});
 if(eg)EL.forEach(function(e){if(e.type!=='link'||!inC(e,c)||!(imgById(e.from)||imgById(e.to))||!here[e.from]||!here[e.to])return;var a=boxOf(e.from,c),b=boxOf(e.to,c);if(!a||!b)return;
  var g=edgeEl(a,b,e.label,'dot'+(S.sel==='l:'+e.id?' sel':''),'l:'+e.id);g.addEventListener('click',function(ev){ev.stopPropagation();S.sel='l:'+e.id;render()});eg.append(g)});
 if(!ims.length)return;
 var vb=(svg.getAttribute('viewBox')||'0 0 900 520').split(' ').map(Number);
 if(S.fit){var x0=vb[0],y0=vb[1],x1=vb[0]+vb[2],y1=vb[1]+vb[3]-124;ims.forEach(function(m){var b=boxOf(m.id,c);x0=Math.min(x0,b.x-16);y0=Math.min(y0,b.y-16);x1=Math.max(x1,b.x+b.w+16);y1=Math.max(y1,b.y+b.h+16)});x0=Math.max(0,x0);y0=Math.max(0,y0);svg.setAttribute('viewBox',x0+' '+y0+' '+Math.max(380,x1-x0)+' '+(y1-y0+140));return}
 var W=+svg.getAttribute('width')||vb[2],H=+svg.getAttribute('height')||vb[3];ims.forEach(function(m){var b=boxOf(m.id,c);W=Math.max(W,b.x+b.w+320);H=Math.max(H,b.y+b.h+220)});
 svg.setAttribute('width',W);svg.setAttribute('height',H);svg.setAttribute('viewBox','0 0 '+W+' '+H);
}
function imgDropOn(svg,c){
 svg.addEventListener('pointerdown',function(){S.imgCtx=c},true);
 svg.addEventListener('dragover',function(e){if(e.dataTransfer&&[].slice.call(e.dataTransfer.types||[]).indexOf('Files')>=0){e.preventDefault();e.dataTransfer.dropEffect='copy'}});
 svg.addEventListener('drop',function(e){var fs=e.dataTransfer&&e.dataTransfer.files;if(!fs||!fs.length)return;e.preventDefault();var p=svgPt(svg,e);imgAddFiles([].slice.call(fs),c,{x:Math.round(p.x),y:Math.round(p.y)}).catch(handleErr)});
}
document.addEventListener('paste',function(e){
 if(dlg.open||!T||/^(INPUT|TEXTAREA|SELECT)$/.test((e.target&&e.target.tagName)||'')||(e.target&&e.target.isContentEditable))return;
 if(S.view!=='map'&&S.view!=='pages')return;
 var fs=[].slice.call((e.clipboardData&&e.clipboardData.files)||[]).filter(function(f){return /^image\//.test(f.type)});if(!fs.length)return;
 e.preventDefault();imgAddFiles(fs,S.view==='map'?MAIN:(S.imgCtx||MAIN),null).catch(handleErr);
});

/* ---------- adding ---------- */
function imgAddBtn(c,cls){return h('button',{class:cls||'btn small',type:'button',onclick:function(){imgAddForm(c)},title:'Upload or link an image or SVG. You can also drop files on the board or paste an image.',text:'Add image'})}
function imgAssets(){if(!S.imgAssets){var C=window.claude;S.imgAssets=(C&&C.use?Promise.race([C.use('assets'),new Promise(function(ok){setTimeout(function(){ok(null)},15000)})]):Promise.resolve(null)).catch(function(){return null})}return S.imgAssets}
function imgAddForm(c,replace){
 var file=h('input',{id:'f_imgfile',type:'file',accept:'image/*,.svg',multiple:!replace}),url=h('input',{id:'f_imgurl',type:'url',placeholder:'https://\u2026'}),
  nm=h('input',{id:'f_imgname',type:'text',value:replace?replace.name||'':''}),alt=h('input',{id:'f_imgalt',type:'text',value:replace?replace.alt||'':''}),msg=h('p',{class:'ferr',role:'alert'});
 var f=h('form',{class:'frm'},
  h('div',{class:'fld'},h('label',{for:'f_imgfile',text:'Upload a file'}),file,h('small',{text:'PNG, JPEG, GIF, WebP or SVG. SVG files up to 100 KB stay editable (text and colours). Uploaded files go to this app\'s file store, where the app\'s owner and editors can list them.'})),
  h('div',{class:'fld'},h('label',{for:'f_imgurl',text:'Or link to an image'}),url,h('small',{text:'The board shows the linked image without copying it. Some sites block this.'})),
  h('div',{class:'fld'},h('label',{for:'f_imgname',text:'Name'}),nm),
  h('div',{class:'fld'},h('label',{for:'f_imgalt',text:'Description (alt text)'}),alt,h('small',{text:'What the picture shows, for people who cannot see it and for Claude.'})),
  msg,h('div',{class:'frow'},h('button',{class:'btn',type:'button',onclick:function(){dlg.close()},text:'Cancel'}),h('button',{class:'btn primary',type:'submit',text:replace?'Replace':'Add'})));
 f.addEventListener('submit',function(e){e.preventDefault();msg.textContent='';var meta={name:nm.value.trim(),alt:alt.value.trim()},fs=[].slice.call(file.files||[]),u=url.value.trim();
  var job=fs.length?imgAddFiles(fs,c,null,meta,replace):u?imgAddLink(u,c,null,meta,replace):Promise.reject(new Error('Choose a file or paste a link.'));
  job.then(function(){dlg.close()}).catch(function(er){var t=(er&&er.message)||String(er);if(f.isConnected)msg.textContent=t;else toast(t)})});
 modal(replace?'Replace image':'Add an image',f);file.focus();
}
function imgReadSize(src){return new Promise(function(ok){var im=new Image(),t=setTimeout(function(){ok(null)},8000);im.onload=function(){clearTimeout(t);ok(im.naturalWidth?{w:im.naturalWidth,h:im.naturalHeight}:null)};im.onerror=function(){clearTimeout(t);ok(null)};im.src=src})}
function imgSvgSize(doc){var r=doc.documentElement,n=function(a){var v=parseFloat(r.getAttribute(a)||'');return /%/.test(r.getAttribute(a)||'')?0:v},w=n('width'),hh=n('height'),vb=(r.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number);
 if(!(w>0&&hh>0)&&vb.length===4&&vb[2]>0&&vb[3]>0){if(w>0)hh=w*vb[3]/vb[2];else if(hh>0)w=hh*vb[2]/vb[3];else{w=vb[2];hh=vb[3]}}return {w:w>0?w:300,h:hh>0?hh:150}}
/* SVG text is shown only through an <image>, where scripts never run; strip active parts anyway so a download or a copy is clean too */
var SVG_DROP=/^(script|foreignobject|iframe|object|embed|audio|video|canvas|handler|listener|set|animate|animatemotion|animatetransform|discard)$/;
function imgCssSafe(t){return String(t||'').replace(/@import[^;]*;?/gi,'').replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi,'none').replace(/expression\s*\(/gi,'(')}
function imgSvgParse(text){if(/<!ENTITY/i.test(text))throw new Error('That SVG file uses entities, which are not allowed.');
 var d=new DOMParser().parseFromString(text,'image/svg+xml'),r=d.documentElement;
 if(!r||r.localName!=='svg'||d.getElementsByTagName('parsererror').length)throw new Error('That SVG file could not be read.');
 [].slice.call(d.getElementsByTagName('*')).forEach(function(el){if(SVG_DROP.test(String(el.localName).toLowerCase())&&el.parentNode)el.parentNode.removeChild(el)});
 [].slice.call(d.getElementsByTagName('*')).forEach(function(el){
  [].slice.call(el.attributes).forEach(function(a){var n=a.name.toLowerCase(),v=a.value;
   if(/^on/.test(n))el.removeAttribute(a.name);
   else if(/(^|:)href$/.test(n)&&!/^\s*#/.test(v)&&!/^\s*data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+\/=\s]*$/i.test(v))el.removeAttribute(a.name);
   else if(n==='style')el.setAttribute('style',imgCssSafe(v));
   else if(/url\(/i.test(v)&&!/^\s*url\(\s*['"]?#[^)]*\)\s*$/i.test(v))el.removeAttribute(a.name)});
  if(el.localName==='style')el.textContent=imgCssSafe(el.textContent)});
 [].slice.call(d.childNodes).forEach(function(n){if(n.nodeType===7||n.nodeType===10)d.removeChild(n)});
 if(!r.getAttribute('xmlns'))r.setAttribute('xmlns','http://www.w3.org/2000/svg');return d}
function imgFromFile(f){
 var isSvg=/svg/.test(f.type)||/\.svg$/i.test(f.name||'');
 if(!isSvg&&!/^image\//.test(f.type))return Promise.reject(new Error('"'+(f.name||'That file')+'" is not an image.'));
 if(isSvg&&f.size<=IMG.svgMax)return f.text().then(function(t){var d=imgSvgParse(t),z=imgSvgSize(d);return {svg:new XMLSerializer().serializeToString(d),nw:Math.round(z.w),nh:Math.round(z.h)}});
 return imgAssets().then(function(A){if(!A)throw new Error('Uploading files needs editor access to this app. Link to the image instead, or use an SVG under 100 KB.');
  return A.upload(f).then(function(r){return imgReadSize(imgSafeUrl(r.url)||'/_blob/'+encodeURIComponent(r.id)).then(function(z){return {asset:r.id,src:imgSafeUrl(r.url),nw:z?z.w:400,nh:z?z.h:300,bytes:r.sizeBytes||f.size}})})});
}
function imgAddFiles(fs,c,p,meta,replace){meta=meta||{};if(fs.length>IMG.maxFiles)return Promise.reject(new Error('Add up to '+IMG.maxFiles+' images at a time.'));
 return fs.reduce(function(job,f,k){return job.then(function(){return imgFromFile(f).then(function(o){
  if(!meta.name&&!replace)o.name=String(f.name||'').replace(/\.[a-z0-9]+$/i,'');
  return replace?imgReplace(replace,o,meta):imgSave(o,c,p?{x:p.x+k*24,y:p.y+k*24}:null,meta)})})},Promise.resolve());
}
function imgAddLink(u,c,p,meta,replace){if(!/^https:\/\//.test(u))return Promise.reject(new Error('Use a link that starts with https://'));
 var host;try{host=new URL(u).hostname}catch(e){return Promise.reject(new Error('That link is not a web address.'))}
 return (imgSiteOk(host)?Promise.resolve():imgLoadSite(host,'To add this picture,')).then(function(){return imgReadSize(u)}).then(function(z){var o={url:u,nw:z?z.w:400,nh:z?z.h:300};if(!meta.name&&!replace)o.name=decodeURIComponent((u.split(/[?#]/)[0].split('/').pop()||'')).replace(/\.[a-z0-9]+$/i,'').slice(0,80);
  if(!z)toast('The image did not load here, so it may not show. It is saved as a link; you can replace it with an upload.');
  return replace?imgReplace(replace,o,meta):imgSave(o,c,p,meta)})}
function imgSave(o,c,p,meta){c=c||MAIN;imgAllowSvg();var id=uid(),w=Math.min(IMG.maxW,o.nw||IMG.maxW),hh=Math.round(w*(o.nh||300)/(o.nw||400));
 if(!p){p=freeSlot(allBoxes(null,c),null)}reserve(c,p,w,hh);
 var rec=Object.assign({topic:T.id,type:'image',container:c.cid,uid:S.me||'',name:meta.name||o.name||'',alt:meta.alt||'',x:Math.max(0,p.x),y:Math.max(0,p.y),w:w,h:hh,by:'you',createdAt:now()},o);delete rec.bytes;if(meta.name)rec.name=meta.name;
 return put('boardels',id,rec).then(function(){S.sel=id;bev('You added '+(rec.svg?'an SVG picture':'an image')+' "'+imgLabel(rec)+'"'+(rec.alt?' showing: '+trunc(rec.alt,140):'')+(c.cid!=='main'?' on board "'+cName(c.cid)+'"':'')+' (image '+id+')')})}
function imgReplace(m,o,meta){imgAllowSvg();var old=imgFields(m),w=imgW(m),f={svg:o.svg||null,asset:o.asset||null,src:o.src||null,url:o.url||null,nw:o.nw,nh:o.nh,crop:null,w:w,h:Math.round(w*o.nh/o.nw)};if(meta.name)f.name=meta.name;if(meta.alt)f.alt=meta.alt;
 return patch('boardels',m.id,f).then(function(){bev('You replaced the picture in "'+imgLabel(m)+'" (image '+m.id+')');toastUndo('Picture replaced.',function(){return patch('boardels',m.id,old)})})}
function imgFields(m){var o={};['name','alt','svg','asset','src','url','nw','nh','crop','w','h'].forEach(function(k){o[k]=m[k]==null?null:m[k]});return o}
function imgDelete(m){var ls=EL.filter(function(e){return e.type==='link'&&(e.from===m.id||e.to===m.id)});
 return elRun(function(){return ls.concat([m]).map(elDel)},'Delete image','Image deleted.').then(function(){S.sel='';bev('You deleted an image "'+imgLabel(m)+'"')})}

/* ---------- Focus: one image in the full view ---------- */
function imgFocus(m){
 if(!m)return;var id=m.id,body=h('div',{class:'imgfocus'}),nat=imgNat(m),cr=imgCrop(m);
 function done(job,msg,old){return job.then(function(){dlg.close();if(msg)toastUndo(msg,function(){return patch('boardels',id,old)})}).catch(handleErr)}
 /* preview: the whole picture with the crop frame; drag on it to draw a new crop */
 var PW=Math.min(640,Math.max(200,nat.w)),PH=Math.round(PW*nat.h/nat.w);if(PH>420){PH=420;PW=Math.round(PH*nat.w/nat.h)}
 var frame=s('rect',{class:'cropr'}),shade=s('path',{class:'cropsh','fill-rule':'evenodd'}),pv=s('svg',{class:'imgpv',width:PW,height:PH,viewBox:'0 0 '+PW+' '+PH,role:'img','aria-label':imgLabel(m)},imgPic(m,PW,PH,true),shade,frame);
 var pct=function(v){return Math.round(v*1000)/10},fx=h('input',{type:'number',min:0,max:100,step:0.1,'aria-label':'Crop left (%)'}),fy=h('input',{type:'number',min:0,max:100,step:0.1,'aria-label':'Crop top (%)'}),fw=h('input',{type:'number',min:1,max:100,step:0.1,'aria-label':'Crop width (%)'}),fh=h('input',{type:'number',min:1,max:100,step:0.1,'aria-label':'Crop height (%)'});
 function clampC(c){c.w=Math.max(0.01,Math.min(1,c.w));c.h=Math.max(0.01,Math.min(1,c.h));c.x=Math.max(0,Math.min(1-c.w,c.x));c.y=Math.max(0,Math.min(1-c.h,c.y));return c}
 function showCrop(){var x=cr.x*PW,y=cr.y*PH,w=cr.w*PW,hh=cr.h*PH;frame.setAttribute('x',x);frame.setAttribute('y',y);frame.setAttribute('width',w);frame.setAttribute('height',hh);
  shade.setAttribute('d','M0 0H'+PW+'V'+PH+'H0Z M'+x+' '+y+'H'+(x+w)+'V'+(y+hh)+'H'+x+'Z');fx.value=pct(cr.x);fy.value=pct(cr.y);fw.value=pct(cr.w);fh.value=pct(cr.h)}
 [fx,fy,fw,fh].forEach(function(i){i.addEventListener('change',function(){cr=clampC({x:(+fx.value||0)/100,y:(+fy.value||0)/100,w:(+fw.value||100)/100,h:(+fh.value||100)/100});showCrop()})});
 var dr=null;pv.addEventListener('pointerdown',function(e){var p=svgPt(pv,e);dr={x:p.x,y:p.y};pv.setPointerCapture(e.pointerId);e.preventDefault()});
 pv.addEventListener('pointermove',function(e){if(!dr)return;var p=svgPt(pv,e),x0=Math.min(dr.x,p.x),y0=Math.min(dr.y,p.y);cr=clampC({x:x0/PW,y:y0/PH,w:Math.abs(p.x-dr.x)/PW,h:Math.abs(p.y-dr.y)/PH});showCrop()});
 pv.addEventListener('pointerup',function(){dr=null});showCrop();
 var sizeW=h('input',{type:'number',min:MINW.image,value:imgW(m),'aria-label':'Width on the board'}),sizeH=h('input',{type:'number',min:MINH.image,value:imgH(m),'aria-label':'Height on the board'}),keep=h('input',{type:'checkbox',checked:true});
 sizeW.addEventListener('input',function(){if(keep.checked)sizeH.value=Math.round((+sizeW.value||0)/imgAspect(m))});sizeH.addEventListener('input',function(){if(keep.checked)sizeW.value=Math.round((+sizeH.value||0)*imgAspect(m))});
 var nm=h('input',{type:'text',value:m.name||'','aria-label':'Name'}),alt=h('textarea',{rows:2,'aria-label':'Description (alt text)'});alt.value=m.alt||'';
 var host=imgBlocked(m);
 if(host)body.append(h('div',{class:'banner imgload'},h('span',{text:'This picture is linked from '+host+'. It is not loaded until you allow that website. '}),
  btn('Load from '+host,function(){imgLoadSite(host).then(function(){render();imgFocus(imgById(id)||m)},function(e){toast(e.message);imgFocus(imgById(id)||m)})},'primary')));
 body.append(h('div',{class:'imgstage'},pv),
  h('p',{class:'small mute',text:'Drag on the picture to choose what to keep, or type the crop in per cent. Cropping hides the rest; the original stays saved, so Reset brings it back.'}),
  h('div',{class:'row'},h('label',null,'Left ',fx),h('label',null,'Top ',fy),h('label',null,'Width ',fw),h('label',null,'Height ',fh),
   btn('Apply crop',function(){var old=imgFields(m),w=imgW(m),c=clampC(cr),full=c.x<=0&&c.y<=0&&c.w>=1&&c.h>=1;done(patch('boardels',id,{crop:full?null:{x:c.x,y:c.y,w:c.w,h:c.h},h:Math.round(w/imgAspect(m,c))}).then(function(){bev('You cropped an image "'+imgLabel(m)+'" (image '+id+')')}),'Image cropped.',old)},'primary'),
   btn('Reset crop',function(){cr={x:0,y:0,w:1,h:1};showCrop()})),
  h('h3',{text:'Size on the board'}),
  h('div',{class:'row'},h('label',null,'Width ',sizeW),h('label',null,'Height ',sizeH),h('label',{class:'chk'},keep,'Keep proportions'),
   btn('Apply size',function(){var old=imgFields(m);done(patch('boardels',id,{w:Math.max(MINW.image,Math.round(+sizeW.value||0)),h:Math.max(MINH.image,Math.round(+sizeH.value||0))}).then(function(){bev('You resized an image "'+imgLabel(m)+'" (image '+id+')')}),'Image resized.',old)})),
  h('h3',{text:'Name and description'}),
  h('div',{class:'frm'},h('div',{class:'fld'},h('label',{text:'Name'}),nm),h('div',{class:'fld'},h('label',{text:'Description (alt text)'}),alt),
   h('div',{class:'row'},btn('Save name and description',function(){var old=imgFields(m);done(patch('boardels',id,{name:nm.value.trim(),alt:alt.value.trim()}).then(function(){bev('You described an image "'+(nm.value.trim()||imgLabel(m))+'": '+trunc(alt.value.trim(),140)+' (image '+id+')')}),'Saved.',old)}))));
 if(m.svg)body.append(imgSvgEditor(m,done));
 else body.append(h('p',{class:'small mute',text:m.asset?'This picture is an upload. Only SVG files up to 100 KB can have their text and colours edited here.':'This picture is a link. Only uploaded SVG files up to 100 KB can have their text and colours edited here.'}));
 var orig=m.url?ext(m.url,'Open the original'):(m.asset&&imgSafeUrl(imgSrc(m))?h('a',{href:imgSrc(m),target:'_blank',rel:'noopener noreferrer',text:'Open the original'}):null);
 body.append(h('div',{class:'frow',style:'margin-top:12px'},orig,h('span',{class:'sp'}),btn('Comments ('+cmFor(id).length+')',function(){modal(imgLabel(m),commentsUI(id,'image'))}),btn('Replace picture\u2026',function(){imgAddForm({cid:m.container||'main',filter:{}},m)}),
  btn('Delete',function(){dlg.close();imgDelete(m).catch(handleErr)},'danger'),h('button',{class:'btn primary',type:'button',onclick:function(){dlg.close()},text:'Back'})));
 S.sel=id;modal(imgLabel(m),body);dlg.classList.add('wide');
}
/* SVG text and colours: every text run and every distinct colour, each with its own field */
function imgSvgColour(v){v=String(v||'').trim();if(!v||/^(none|transparent|inherit|currentcolor)$/i.test(v)||/^url\(/i.test(v))return '';
 var cx=imgSvgColour.cx||(imgSvgColour.cx=document.createElement('canvas').getContext('2d'));cx.fillStyle='#000001';cx.fillStyle=v;var o=cx.fillStyle;return /^#[0-9a-f]{6}$/i.test(o)&&!(o==='#000001'&&!/^#000001$/i.test(v))?o.toLowerCase():''}
function imgSvgParts(d){var texts=[],cols={},CP=['fill','stroke','stop-color','color','flood-color'];
 [].slice.call(d.getElementsByTagName('*')).forEach(function(el){
  if(/^(text|tspan|textPath)$/.test(el.localName)){[].slice.call(el.childNodes).forEach(function(n){if(n.nodeType===3&&n.nodeValue.trim()&&texts.length<IMG.texts)texts.push(n)})}
  CP.forEach(function(p){var v=imgSvgColour(el.getAttribute(p));if(v)cols[v]=1});
  var st=el.getAttribute('style');if(st)st.split(';').forEach(function(kv){var i=kv.indexOf(':');if(i<0)return;var k=kv.slice(0,i).trim().toLowerCase();if(CP.indexOf(k)>=0){var v=imgSvgColour(kv.slice(i+1));if(v)cols[v]=1}});
 });
 [].slice.call(d.getElementsByTagName('style')).forEach(function(stl){(stl.textContent.match(/#[0-9a-f]{3,6}\b/gi)||[]).forEach(function(x){var v=imgSvgColour(x);if(v)cols[v]=1})});
 return {texts:texts,colours:Object.keys(cols).slice(0,IMG.colours)}}
function imgSvgRecolour(d,map){var CP=['fill','stroke','stop-color','color','flood-color'],sw=function(v){var k=imgSvgColour(v);return k&&map[k]&&map[k]!==k?map[k]:null};
 [].slice.call(d.getElementsByTagName('*')).forEach(function(el){
  CP.forEach(function(p){var n=sw(el.getAttribute(p));if(n)el.setAttribute(p,n)});
  var st=el.getAttribute('style');if(st)el.setAttribute('style',st.split(';').map(function(kv){var i=kv.indexOf(':');if(i<0)return kv;var k=kv.slice(0,i).trim().toLowerCase();if(CP.indexOf(k)<0)return kv;var n=sw(kv.slice(i+1));return n?kv.slice(0,i)+':'+n:kv}).join(';'));
 });
 [].slice.call(d.getElementsByTagName('style')).forEach(function(stl){stl.textContent=stl.textContent.replace(/#[0-9a-f]{3,6}\b/gi,function(x){return sw(x)||x})})}
function imgSvgEditor(m,done){
 var d;try{d=imgSvgParse(m.svg)}catch(e){return h('p',{class:'banner',text:'This SVG could not be read for editing.'})}
 var P=imgSvgParts(d),tIn=P.texts.map(function(n,k){var i=h('input',{type:'text','aria-label':'Text '+(k+1)});i.value=n.nodeValue;return i}),cIn=P.colours.map(function(c,k){return h('input',{type:'color',value:c,'aria-label':'Colour '+(k+1)+' (now '+c+')'})});
 return h('div',{class:'svged'},h('h3',{text:'SVG text and colours'}),
  P.texts.length?h('div',{class:'frm'},tIn.map(function(i,k){return h('div',{class:'fld'},h('label',{text:'Text '+(k+1)}),i)})):h('p',{class:'small mute',text:'This SVG has no text to edit.'}),
  P.colours.length?h('div',{class:'row swatches'},cIn.map(function(i,k){return h('label',{class:'sw'},i,h('span',{class:'small mute',text:P.colours[k]}))})):h('p',{class:'small mute',text:'This SVG has no plain colours to edit.'}),
  h('div',{class:'row'},btn('Save SVG changes',function(){
   P.texts.forEach(function(n,k){n.nodeValue=tIn[k].value});var map={};P.colours.forEach(function(c,k){map[c]=String(cIn[k].value).toLowerCase()});imgSvgRecolour(d,map);
   imgAllowSvg();var out=new XMLSerializer().serializeToString(d),old=imgFields(m);if(out===m.svg){dlg.close();return}
   if(out.length>IMG.svgMax){toast('The edited SVG is over 100 KB, so it was not saved.');return}
   done(patch('boardels',m.id,{svg:out}).then(function(){bev('You edited the text or colours of SVG picture "'+imgLabel(m)+'" (image '+m.id+')')}),'SVG saved.',old)},'primary'),
   h('span',{class:'small mute',text:'Changes keep the drawing as it is: only the words and colours you change are replaced.'})));
}
/* images shown under a board container's other views (table, list, outline, graph) */
function imgStrip(ims){return h('div',{class:'imgstrip'},h('h3',{class:'small',text:'Images ('+ims.length+')'}),h('div',{class:'row'},ims.map(function(m){
 var w=120,hh=Math.max(30,Math.min(120,Math.round(w/imgAspect(m))));
 return h('button',{class:'imgthumb',type:'button',title:imgLabel(m)+(m.alt?': '+m.alt:'')+'. Open in Focus.',onclick:function(){imgFocus(imgById(m.id)||m)}},s('svg',{width:w,height:hh,viewBox:'0 0 '+w+' '+hh,'aria-hidden':'true'},imgPic(m,w,hh)),h('span',{class:'small',text:trunc(imgLabel(m),24)}))})))}
