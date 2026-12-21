/* ---------- the store budget (spec/18) ----------.
   Each person's store holds about 100 MB: their records, the change logs and the daily snapshots.
   Each collection has a size budget per record, checked on every save, so one runaway record cannot fill it.
   Backup and restore shows how full the store is, and the app warns once a day past 80 percent. */
var STORE={max:100*1024*1024,warn:0.8,budget:{layout:4000,presence:4000,relations:250000,plans:250000,comments:250000}};
Object.keys(STORE.budget).forEach(function(c){gw.schema(c,function(o){var n=0;try{n=JSON.stringify(o).length}catch(e){}
 if(n>STORE.budget[c])throw IntegrityError('That '+c+' record is too big to save ('+Math.round(n/1000)+' KB, the limit is '+Math.round(STORE.budget[c]/1000)+' KB).')})});
/* bytes in the person's own store, by kind; snapshots count from their index */
function storeUse(snaps){var u={records:0,logs:0,snaps:0};
 Object.keys(COLL).forEach(function(k){(SH.p[k]||[]).forEach(function(o){var n=0;try{n=JSON.stringify(o).length}catch(e){}if(k==='prov')u.logs+=n;else u.records+=n})});
 (snaps||[]).forEach(function(s){u.snaps+=s.bytes||(s.parts||0)*BK.part});
 u.total=u.records+u.logs+u.snaps;u.share=u.total/STORE.max;return u}
function mb(n){return (n/1048576).toFixed(n<10485760?1:0)+' MB'}
function storeLine(u){return 'Your store: '+mb(u.total)+' of '+mb(STORE.max)+' ('+Math.round(u.share*100)+'%). Records '+mb(u.records)+', change logs '+mb(u.logs)+', snapshots '+mb(u.snaps)+'.'}
/* the dialog gains the line, and the app warns once a day when the store is nearly full */
(function(){var d=backupDialog;backupDialog=function(){var r=d.apply(this,arguments),p=h('p',{class:'small',id:'storeUse',text:'Working out how full your store is\u2026'}),m=$('dialog[open] h3');if(m)m.before(p);
 bkIndex().then(function(s){p.textContent=storeLine(storeUse(s))});return r}})();
function storeWarn(){if(!SH.ready||!S.me)return;var k='rb.storeWarn',t=today();try{if(localStorage.getItem(k)===t)return}catch(e){}
 bkIndex().then(function(s){var u=storeUse(s);if(u.share<STORE.warn)return;try{localStorage.setItem(k,t)}catch(e){}
  toast(storeLine(u)+' Download a backup, then remove what you no longer need.')})}
(function wait(n){if(!SH.ready||!S.me){if(n<60)setTimeout(function(){wait(n+1)},2000);return}storeWarn()})(0);
if(window.__calls&&window.__store)window.__store_budget={use:storeUse,line:storeLine,warn:storeWarn,STORE:STORE};
