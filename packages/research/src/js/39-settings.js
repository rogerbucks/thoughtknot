/* ---------- settings: user, workspace and app ----------
 User settings follow the person: a private document, data/users/<id>/settings, readable by nobody else.
   Until the store answers, the last copy on this device (localStorage rb.user) is used.
 Workspace settings live on the topic record (topic.settings), so they move with it when it is shared or split.
 App settings are one shared document, app/settings. Everyone reads it; only the app owner can change it here.
 Precedence where two levels set the same thing: workspace, then user, then app, then the built-in default. */
var USER_DEF={pinNav:true,watch:true,openView:'last',exportFmt:'md',textSize:'device',motion:'device',contrast:'device',theme:'device',spacing:'normal',links:'plain',focus:'normal',targets:'normal',minimap:true,topTabs:false,boardBar:'open',boardView:{},pageView:{}};
/* presets are named by need, never by diagnosis; each choice still saves on its own (lesson from the earlier ThoughtKnot) */
var PRESETS=[['Standard',{textSize:'device',motion:'device',contrast:'device',theme:'device',spacing:'normal',links:'plain',focus:'normal',targets:'normal',minimap:true}],['Easier to read',{textSize:'large',contrast:'more',motion:'device',spacing:'wide',links:'underline',focus:'strong',minimap:true}],['Fewer distractions',{motion:'less',minimap:false,textSize:'device',contrast:'device'}]];
var APP_DEF={newUserPinNav:true,newUserView:'home'};
var WS_DEF={cap:12,freshDays:30,watch:'',cmDisplay:'icon'};
var SET={user:null,app:null,started:false};
var DISP_LABEL={textSize:'Text size',motion:'Motion',contrast:'Contrast',theme:'Light or dark',spacing:'Text spacing',links:'Links',focus:'Keyboard focus',targets:'Click and tap targets'};
function userSet(k){var u=SET.user||{};if(u[k]!=null)return u[k];if(k==='pinNav')return appSet('newUserPinNav');return USER_DEF[k]}
function appSet(k){var a=SET.app||{};return a[k]!=null?a[k]:APP_DEF[k]}
function wsSet(k){var s=(T&&T.settings)||{};return s[k]!=null&&s[k]!==''?s[k]:WS_DEF[k]}
function setPath(){return 'data/users/'+S.me+'/settings'}
function loadLocalSettings(){try{var v=JSON.parse(localStorage.getItem('rb.user')||'null');if(v&&typeof v==='object')SET.user=v}catch(e){}}
function startSettings(){
 if(SET.started||!S.me||typeof SH==='undefined'||!SH.raw)return;SET.started=true;
 try{
 watch(SH.raw.doc(setPath()),'your settings',function(sn){if(sn&&sn.exists){SET.user=Object.assign({},sn.data()||{});try{localStorage.setItem('rb.user',JSON.stringify(SET.user))}catch(e){}settingsApplied();render()}},function(){});
 watch(SH.raw.doc('app/settings'),'app settings',function(sn){SET.app=sn&&sn.exists?Object.assign({},sn.data()||{}):{};settingsApplied();render()},function(){});
 }catch(e){}
}
function saveUser(f){var u=Object.assign({pinNav:userSet('pinNav')},SET.user||USER_DEF,f,{updatedAt:now()});SET.user=u;try{localStorage.setItem('rb.user',JSON.stringify(u))}catch(e){}settingsApplied();
 return S.me&&SH&&SH.raw?saveUserDoc(u,f):Promise.resolve()}
/* Only the settings changed here go on top of the stored ones, so a change made on another device stays. */
function saveUserDoc(u,f){var ref=SH.raw.doc(setPath()),go=function(){return ref.get().then(function(sn){return sn&&sn.exists?Object.assign({},sn.data()||{},f,{updatedAt:u.updatedAt}):u},function(){return u}).then(function(d){return ref.set(d)})};
 var before=SET.turn?Promise.race([SET.turn.catch(function(){}),turnLimit()]):Promise.resolve();return SET.turn=before.then(go)}
function saveApp(f){if(!SH||!SH.owner)return Promise.reject(new Error('Only the app owner can change app settings.'));var a=Object.assign({},SET.app||{},f,{updatedAt:now()});SET.app=a;return SH.raw.doc('app/settings').set(a)}
function saveWs(f){if(!T)return Promise.resolve();return patch('topics',T.id,{settings:Object.assign({},T.settings||{},f)})}
/* apply what the settings change: navigator pin, question cap, freshness, Claude follows the board */
function settingsApplied(){
 if(typeof sideApply==='function')sideApply();
 if(typeof oneNav==='function')oneNav();
 var b=document.body;if(!b)return;
 displayApplied(b);
}
/* ---------- display and accessibility choices ----------
 Each choice can follow the device or browser: text size, motion, contrast, light or dark, touch targets.
 It can also be set on or off for this app. So a device-wide setting need not apply here all the time.
 Pause sets every choice back to the device, on this device only, and keeps them.
 Alt+Shift+A, the header's Display button or the Settings switch pauses. It lives in localStorage rb.dispPause.
 Only the device's own media queries are read: nothing guesses a condition from how a person uses the app. */
var DISP_KEYS=['textSize','motion','contrast','theme','spacing','links','focus','targets'];
function dispPaused(){try{return localStorage.getItem('rb.dispPause')==='1'}catch(e){return false}}
function dispSet(k){return dispPaused()?USER_DEF[k]:userSet(k)}
function dispCustom(){return DISP_KEYS.some(function(k){return userSet(k)!==USER_DEF[k]})||userSet('minimap')===false}
function devMq(q){try{return !!(window.matchMedia&&window.matchMedia(q).matches)}catch(e){return false}}
/* the browser's default text size, as a scale of 16px. The styles are in pixels, so they do not follow it by themselves. */
function devTextScale(){var f=16;try{f=parseFloat(getComputedStyle(document.documentElement).fontSize)||16}catch(e){}var z=Math.round(f/16*100)/100;return z>1.02?Math.min(z,2):1}
function displayApplied(b){
 b=b||document.body;if(!b)return;
 var ts=dispSet('textSize'),z=ts==='device'?devTextScale():1;
 b.classList.toggle('ts-large',ts==='large');b.classList.toggle('ts-larger',ts==='larger');
 b.classList.toggle('ts-zoom',z!==1);if(z!==1)b.style.setProperty('--tz',String(z));else b.style.removeProperty('--tz');
 var mo=dispSet('motion'),co=dispSet('contrast'),th=dispSet('theme'),tg=dispSet('targets');
 b.classList.toggle('less-motion',mo==='less');b.classList.toggle('full-motion',mo==='full');
 b.classList.toggle('more-contrast',co==='more');b.classList.toggle('std-contrast',co==='normal');
 if(th==='light'||th==='dark')document.documentElement.setAttribute('data-theme',th);else document.documentElement.removeAttribute('data-theme');
 b.classList.toggle('wide-spacing',dispSet('spacing')==='wide');b.classList.toggle('link-lines',dispSet('links')==='underline');
 b.classList.toggle('strong-focus',dispSet('focus')==='strong');
 b.classList.toggle('big-targets',tg==='large'||(tg==='device'&&devMq('(pointer:coarse)')));
 b.classList.toggle('no-minimap',!dispPaused()&&userSet('minimap')===false);
 b.classList.toggle('disp-paused',dispPaused());
 dispButton();
}
/* the header's Display button: shown only once the person has made a choice of their own, so there is something to pause */
function dispButton(){
 var hd=document.querySelector('header.top');if(!hd)return;var bt=document.getElementById('dispToggle');
 if(!dispCustom()){if(bt)bt.remove();return}
 if(!bt){bt=h('button',{class:'btn small',id:'dispToggle',type:'button',onclick:function(){dispPause(!dispPaused())}});var at=document.getElementById('hereNow');hd.insertBefore(bt,at||null)}
 var on=!dispPaused();bt.textContent=on?'Aa My display':'Aa Device display';bt.setAttribute('aria-pressed',on?'true':'false');
 bt.title=on?'Your display choices are on. Click, or press Alt+Shift+A, to use this device\'s settings only.':'Paused on this device. Click, or press Alt+Shift+A, to turn your display choices back on.';
}
function dispPause(v){try{if(v)localStorage.setItem('rb.dispPause','1');else localStorage.removeItem('rb.dispPause')}catch(e){}displayApplied();toast(v?'Display choices paused on this device.':'Display choices back on.');if(S.view==='settings')render()}
document.addEventListener('keydown',function(e){if(e.altKey&&e.shiftKey&&!e.ctrlKey&&!e.metaKey&&e.code==='KeyA'){e.preventDefault();dispPause(!dispPaused())}});
/* follow the device live: a change in its settings applies at once when a choice says Follow my device */
['(prefers-reduced-motion:reduce)','(prefers-contrast:more)','(prefers-color-scheme:dark)','(pointer:coarse)'].forEach(function(q){try{var m=window.matchMedia&&window.matchMedia(q);if(m&&m.addEventListener)m.addEventListener('change',function(){displayApplied();if(S.view==='settings')render()})}catch(e){}});
try{window.addEventListener('resize',function(){if(dispSet('textSize')==='device')displayApplied()})}catch(e){}
function applyWsSettings(){
 CAP=Math.max(1,Math.min(12,parseInt(wsSet('cap'),10)||12));
 FRESH_DAYS=Math.max(1,Math.min(365,parseInt(wsSet('freshDays'),10)||30));
 var lw=null;try{lw=localStorage.getItem('rb.watch')}catch(e){}if(lw!=null)return;
 var w=wsSet('watch');S.watch=w==='on'?true:w==='off'?false:!!userSet('watch');
}
/* the view to open on a fresh load with no address: a new person gets the app's choice, others their own */
function firstView(){var v=SET.user?userSet('openView'):appSet('newUserView');
 if(!uiNew())return ['last','board','home'].indexOf(v)>=0?'':(VIEWNAMES.indexOf(v)>=0?v:'');
 if(v==='board'){var b=uiSeenBoards(),t=Object.keys(b).sort(function(x,y){return b[y].at-b[x].at})[0];if(t){uiAim(t,b[t].p);return 'pages'}}
 return VIEWNAMES.indexOf(v)>=0?v:'home'}
regView('settings',{label:'Settings',place:'app',rank:30});
VIEWS.settings=function(){
 var root=h('div',{class:'stack'});
 var rowN=0,row=function(label,ctrl,hint){var f=ctrl&&ctrl.matches&&ctrl.matches('input,select,textarea')?ctrl:ctrl&&ctrl.querySelector&&ctrl.querySelector('input,select,textarea');if(f&&!f.id)f.id='set-'+(++rowN);return h('div',{class:'setrow'},h('label',f?{class:'setlab',for:f.id}:{class:'setlab'},h('b',{text:label}),hint?h('span',{class:'small mute',text:hint}):null),ctrl)};
 var chk=function(val,fn){var c=h('input',{type:'checkbox'});c.checked=!!val;c.addEventListener('change',function(){Promise.resolve(fn(c.checked)).then(function(){toast('Saved.')}).catch(handleErr)});return c};
 var sel=function(val,opts,fn){var x=h('select',null,opts.map(function(o){return h('option',{value:o[0],text:o[1],selected:String(o[0])===String(val)})}));x.addEventListener('change',function(){Promise.resolve(fn(x.value)).then(function(){toast('Saved.')}).catch(handleErr)});return x};
 var num=function(val,min,max,fn){var x=h('input',{type:'number',min:min,max:max,value:val,style:'width:6em'});x.addEventListener('change',function(){var n=Math.max(min,Math.min(max,parseInt(x.value,10)||min));x.value=n;Promise.resolve(fn(n)).then(function(){toast('Saved.')}).catch(handleErr)});return x};
 var views=(uiNew()?[['last','Home'],['board','My last canvas']]:[['last','Where I left off']]).concat([['overview','Overview'],['nav','Navigator'],['map','Canvas'],['pages','Pages']]),first=uiNew()?[['home','Home']].concat(views.slice(2)):views.slice(1);
 root.append(sec('Your settings',h('p',{class:'sowhat',text:'These follow you to every device. Nobody else can see them.'}),
  row('Show the top tabs too',chk(userSet('topTabs'),function(v){return saveUser({topTabs:v})}),'Every view is in the navigator. Turn this on to keep the row of tabs above the page as well.'),
  row('Pin the navigator open',chk(userSet('pinNav'),function(v){return saveUser({pinNav:v})}),'Docked beside the page and stays open. You can still unpin it on any screen.'),
  row('Claude follows the canvas',chk(userSet('watch'),function(v){try{localStorage.removeItem('rb.watch')}catch(e){}return saveUser({watch:v}).then(function(){applyWsSettings()})}),'Default for workspaces that do not set their own.'),
  row('Open the app on',sel(userSet('openView'),views,function(v){return saveUser({openView:v})})),
  row('Export format',sel(userSet('exportFmt'),[['md','Markdown'],['html','Web page'],['csv','Table (CSV)']],function(v){return saveUser({exportFmt:v})}),'Highlighted first in the Export dialog.')));
 var cur=PRESETS.find(function(pr){return Object.keys(pr[1]).every(function(k){return userSet(k)===pr[1][k]})});
 var dv=function(q,yes,no){return devMq(q)?yes:no},paused=dispPaused();
 var follow=function(now){return 'Follow my device (now: '+now+')'};
 var dsel=function(k,opts,hint){var r=row(DISP_LABEL[k],sel(userSet(k),opts,function(v){var f={};f[k]=v;return saveUser(f).then(function(){if(dispCustom()&&!dispPaused())dispButton();render()})}),hint);return r};
 var tz=devTextScale();
 root.append(sec('Display and accessibility',h('p',{class:'sowhat',text:'Each choice can follow your device or browser, or be set on or off just for this app, so a device setting does not have to apply here all the time. Pick a preset, or set each choice on its own. Changing these never moves your place.'}),
  row('Use my display choices on this device',(function(){var c=h('input',{type:'checkbox'});c.checked=!paused;c.addEventListener('change',function(){dispPause(!c.checked)});return c})(),'Turn off to use this device\'s own settings for now. Your choices are kept. Shortcut: Alt+Shift+A.'),
  paused?h('p',{class:'small mute',text:'Paused on this device: the app follows the device\'s settings until you turn your choices back on.'}):null,
  row('Preset',h('div',{class:'row'},PRESETS.map(function(pr){return h('button',{class:'btn small'+(cur&&cur[0]===pr[0]?' primary':''),type:'button','aria-pressed':cur&&cur[0]===pr[0]?'true':'false',onclick:function(){saveUser(pr[1]).then(function(){toast(pr[0]+' applied.');render()}).catch(handleErr)},text:pr[0]})})),cur?'':'Custom: your own mix.'),
  dsel('textSize',[['device',follow(tz===1?'standard':Math.round(tz*100)+'%')],['normal','Standard'],['large','Large (112%)'],['larger','Larger (125%)']],'Follows your browser\'s default text size.'),
  dsel('motion',[['device',follow(dv('(prefers-reduced-motion:reduce)','less motion','full motion'))],['less','Less motion'],['full','Full motion']]),
  dsel('contrast',[['device',follow(dv('(prefers-contrast:more)','more contrast','standard'))],['more','More contrast'],['normal','Standard contrast']]),
  dsel('theme',[['device',follow(dv('(prefers-color-scheme:dark)','dark','light'))],['light','Light'],['dark','Dark']]),
  dsel('spacing',[['normal','Standard'],['wide','Wider (lines, letters and words)']],'More room between lines, letters and words.'),
  dsel('links',[['plain','Only where they stand out'],['underline','Always underline']]),
  dsel('focus',[['normal','Standard'],['strong','Thick and easy to spot']],'The outline that shows where the keyboard is.'),
  dsel('targets',[['normal','Standard'],['device',follow(dv('(pointer:coarse)','touch, bigger','mouse, standard'))],['large','Bigger (44 px)']],'Buttons and boxes you click or tap.'),
  row('Canvas minimap',chk(userSet('minimap'),function(v){return saveUser({minimap:v})}))));
 if(T)root.append(sec('Workspace settings: '+T.name,h('p',{class:'sowhat',text:'These belong to this workspace and travel with it when it is shared, split or merged.'}),
  row('Open questions at most',num(wsSet('cap'),1,12,function(n){return saveWs({cap:n})}),'The standard caps the queue at 12. You can set it lower, not higher.'),
  row('As-of date goes stale after (days)',num(wsSet('freshDays'),1,365,function(n){return saveWs({freshDays:n})}),'Used by "Ready to share?".'),
  row('Claude follows this canvas',sel(wsSet('watch'),[['','Use my setting'],['on','On'],['off','Off']],function(v){try{localStorage.removeItem('rb.watch')}catch(e){}return saveWs({watch:v})})),
  row('Show comments as',sel(wsSet('cmDisplay'),CMMODES,function(v){return saveWs({cmDisplay:v})}),'An icon, a title link or a card. A page or a single comment can choose its own.'),
  row('Name and scope',btn('Edit workspace',editTopic))));
 var own=!!(SH&&SH.owner),firstNew=appSet('newUserView');if(!uiNew()&&firstNew==='home')firstNew='overview';
 root.append(sec('App settings',h('p',{class:'sowhat',text:own?'For everyone who opens this copy of the app. Only you, the owner, can change them.':'Set by the app owner. Shown so you know what applies.'}),
  row('New people start with the navigator pinned',own?chk(appSet('newUserPinNav'),function(v){return saveApp({newUserPinNav:v})}):h('span',{text:appSet('newUserPinNav')?'Yes':'No'})),
  row('New people open the app on',own?sel(firstNew,first,function(v){return saveApp({newUserView:v})}):h('span',{text:(first.find(function(x){return x[0]===firstNew})||['',''])[1]})),
  h('p',{class:'small mute',text:'Some things are not settings, on purpose: nothing becomes official without your Confirm, Claude\'s additions always start as not checked, and private records never leave by export.'})));
 return root;
};
loadLocalSettings();
if(document.body)settingsApplied();else document.addEventListener('DOMContentLoaded',settingsApplied);
if(window.__calls&&window.__store)window.__set={saveUser:saveUser};
