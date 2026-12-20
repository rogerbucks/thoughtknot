/* ---------- desktop app: install button, app icon, global capture shortcut, menu bar item ---------- */
// The Claude desktop app can install this page as its own app. Outside it, only install exists.
// Inside it, a global shortcut opens the capture dialog from anywhere on the computer.
var DESK_KEY='Alt+Shift+N';
function deskIcon(){
 var c=document.createElement('canvas');c.width=c.height=256;var g=c.getContext&&c.getContext('2d');if(!g)return '';
 g.fillStyle='#1d3557';g.beginPath();g.arc(128,128,124,0,Math.PI*2);g.fill();
 g.strokeStyle='#f1faee';g.lineWidth=22;g.lineCap='round';
 g.beginPath();g.arc(98,128,52,0,Math.PI*2);g.stroke();
 g.beginPath();g.arc(158,128,52,0,Math.PI*2);g.stroke();
 try{return c.toDataURL('image/png')}catch(e){return ''}
}
function deskCapture(D){
 try{if(D.window&&D.window.show)D.window.show()}catch(e){}
 if(!dlg.open)captureDialog();
}
function deskButton(label,title,fn){
 var hb=document.querySelector('header.top');if(!hb)return null;
 var old=document.getElementById('deskBtn');if(old)old.remove();
 var b=h('button',{class:'btn small',type:'button',id:'deskBtn',title:title,text:label,onclick:fn});hb.append(b);return b;
}
function deskOutside(D){
 var I=D.install;if(!I||!I.state)return;
 Promise.resolve(I.state()).then(function(st){
  if(st==='available')deskButton('Install app','Install ThoughtKnot as a desktop app',function(){
   /* install.request asks the Claude app to install; it sends nothing over the network */
   Promise.resolve(I.request.call(I)).then(function(){deskOutside(D)},function(){toast('The app was not installed.')});
  });
  else if(st==='installed'&&I.open)deskButton('Open app','Open the ThoughtKnot desktop app',function(){I.open()});
 },function(){});
}
function deskInside(D){
 S.desktop={key:''};
 var icon=deskIcon();
 try{if(icon&&D.app&&D.app.dock&&D.app.dock.setIcon)D.app.dock.setIcon(icon)}catch(e){}
 if(D.globalShortcut&&D.globalShortcut.register){
  Promise.resolve(D.globalShortcut.register(DESK_KEY,function(){deskCapture(D)})).then(function(ok){
   if(ok!==false)S.desktop.key=DESK_KEY;
  },function(){S.desktop.key=''});
 }
 if(D.tray&&D.tray.set){
  try{Promise.resolve(D.tray.set({icon:icon,iconIsTemplate:false,toolTip:'Capture a thought or open the app',menu:[
   {label:'Capture a thought',click:function(){deskCapture(D)}},
   {label:'Open ThoughtKnot',click:function(){if(D.window&&D.window.show)D.window.show()}}
  ]})).catch(function(){})}catch(e){}
 }
}
(function(){
 setTimeout(function(){
  var C=window.claude;if(!C||!C.use)return;
  C.use('desktop').then(function(D){
   if(!D)return;
   if(D.globalShortcut||D.window||D.app)deskInside(D);else deskOutside(D);
  },function(){});
 },0);
})();
