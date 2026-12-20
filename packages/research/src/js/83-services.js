/* ---------- outside services only with the person's OK (spec/12, security 10). ----------
 The app reaches a service outside itself only after the person allows it, for themselves.
 Services are web search through Claude, each connector, and each other site the app loads from.
 The list is private: data/users/<id>/services. Removing a service there stops it at once.
 One gate wraps every route out (aiSample, connCall), so a new feature cannot skip it. */
var SVC={allow:{},ready:null,asking:{}};
var SVC_INFO={web:{name:'Web search through Claude',sends:'Your question and the words Claude searches for. Claude reads the pages it finds.'}};
function svcPath(){return 'data/users/'+S.me+'/services'}
function svcInfo(id){
 if(SVC_INFO[id])return SVC_INFO[id];
 var m=/^(mcp|site):(.+)$/.exec(id)||[];
 if(m[1]==='mcp')return {name:'Your connector "'+m[2]+'"',sends:'What this action sends to that app, with your own sign-in.'};
 if(m[1]==='site')return {name:'The website '+m[2],sends:'Your address on the internet and the page you are on, as for any link that loads.'};
 return {name:id,sends:''};
}
function svcOk(id){return !!(SVC.allow[id]&&SVC.allow[id].at)}
function svcStart(){
 if(SVC.ready)return SVC.ready;
 if(!S.me||typeof SH==='undefined'||!SH.raw)return Promise.resolve();
 var path=svcPath(),take=function(sn){SVC.allow=(sn&&sn.exists&&(sn.data()||{}).allow)||{}};
 SVC.ready=SH.raw.doc(path).get().then(take,function(){});
 try{SH.raw.doc(path).onSnapshot(function(sn){take(sn);render()},function(){})}catch(e){}
 return SVC.ready;
}
function svcSave(allow){SVC.allow=allow;return SH.raw.doc(svcPath()).set({allow:allow,updatedAt:now()})}
function svcRemember(id){var a=Object.assign({},SVC.allow);a[id]={at:now(),name:svcInfo(id).name};return svcSave(a)}
function svcForget(id){var a=Object.assign({},SVC.allow);delete a[id];return svcSave(a)}
/* resolves once the person allows the service; rejects if they say no or close the question */
function svcAllow(id,why){
 return svcStart().then(function(){return svcOk(id)?null:svcAsk(id,why)});
}
function svcAsk(id,why){
 if(SVC.asking[id])return SVC.asking[id];
 var info=svcInfo(id);
 var p=new Promise(function(ok,no){
  var done=false,end=function(yes,keep){if(done)return;done=true;dlg.removeEventListener('close',onClose);if(dlg.open)dlg.close();
   if(!yes)return no(new Error(info.name+' was not allowed, so nothing was sent.'));
   (keep?svcRemember(id).catch(function(){}):Promise.resolve()).then(function(){ok()})};
  var onClose=function(){end(false)};
  var b=function(t,cls,fn){return h('button',{class:'btn'+(cls?' '+cls:''),type:'button',text:t,onclick:fn})};
  modal('Allow '+info.name+'?',h('div',{class:'svcask'},
   h('p',{text:(why?why+' ':'')+'This reaches '+info.name+', outside ThoughtKnot.'}),
   info.sends?h('p',{class:'small mute',text:'What goes there: '+info.sends}):null,
   h('p',{class:'small mute',text:'Only you can allow this, for yourself. You can remove it any time in Settings.'}),
   h('div',{class:'frow'},b("Don't allow",'',function(){end(false)}),b('Allow once','',function(){end(true,false)}),b('Always allow','primary',function(){end(true,true)}))));
  dlg.addEventListener('close',onClose);
 });
 SVC.asking[id]=p;
 var clear=function(){delete SVC.asking[id]};p.then(clear,clear);
 return p;
}
/* every Claude call that searches the web asks first */
var svcAiSample=aiSample;
aiSample=function(sm){
 var f=svcAiSample.apply(this,arguments);
 var g=function(msgs,o){var self=this,args=arguments;if(!(o&&o.webSearch))return f.apply(self,args);
  return svcAllow('web').then(function(){return f.apply(self,args)})};
 Object.keys(f).forEach(function(k){g[k]=f[k]});
 return g;
};
/* every connector call asks first, per connector */
var svcConnCall=connCall;
connCall=function(server){var self=this,args=arguments;
 if(!server)return svcConnCall.apply(self,args);
 return svcAllow('mcp:'+server).then(function(){return svcConnCall.apply(self,args)})};
/* Settings lists what the person allowed, with Remove */
var svcSettings=VIEWS.settings;
VIEWS.settings=function(){
 var root=svcSettings.apply(this,arguments);svcStart();
 var ids=Object.keys(SVC.allow).filter(svcOk).sort();
 root.append(sec('Outside services',h('p',{class:'sowhat',text:'ThoughtKnot reaches these only because you allowed them. Anything else asks you first.'}),
  ids.length?h('ul',{class:'svcl'},ids.map(function(id){return h('li',null,h('span',{text:svcInfo(id).name+' '}),
   h('button',{class:'btn ghost small',type:'button','aria-label':'Remove '+svcInfo(id).name,text:'Remove',onclick:function(){svcForget(id).then(function(){toast('Removed. It will ask you first next time.');render()}).catch(handleErr)}}))})):
   h('p',{class:'mute',text:'None yet.'})));
 return root;
};
/* test hook: only when the test runtime (tests/mock.js) is loaded */
if(window.__calls&&window.__store)window.__svc={sample:function(o){return S.sample('test',o)},conn:function(s){return connCall(s,'t',{})},ok:svcOk};
