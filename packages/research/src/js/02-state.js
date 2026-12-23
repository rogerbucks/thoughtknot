/* ---------- state ---------- */
var S={db:null,sample:null,limits:null,topics:[],items:[],rels:[],qs:[],plans:[],srcs:[],revs:[],els:[],lay:[],pgs:[],cns:[],cms:[],page:'',me:'',names:{},pres:[],navq:'',bev:[],feed:[],wseen:0,watch:(function(){try{return localStorage.getItem('rb.watch')!=='0'}catch(e){return true}})(),tmpPos:{},resv:{},multi:[],undo:null,fit:(window.innerWidth<700),sel:'',from:'',connect:false,topicId:null,view:'overview',running:{},loaded:{},hsig:'',raf:0,focus:'',dbNull:false,slow:false};
var T,I,R,Q,P,SR,RV,EL,LY,PG,CN,CM;
var COLL={topics:'topics',items:'items',rels:'relations',qs:'questions',plans:'plans',srcs:'sources',revs:'reviews',els:'boardels',lay:'layout',pgs:'pages',cns:'containers',cms:'comments',outs:'outputs',decs:'decisions',fbs:'feedback',feeds:'feeds',prov:'provenance'};
var toastT;
function toast(m){var t=$('#toast');t.textContent=m;clearTimeout(toastT);toastT=setTimeout(function(){t.textContent=''},5000)}
function now(){return Date.now()}
/* every save is checked and versioned first (48-integrity) */
function put(c,id,o){o.updatedAt=now();var cx=typeof provCtx==='function'?provCtx():null;return saveTurn(c,id,function(){return guardWrite(c,id,Object.assign({},o),false)},function(d){provHook(c,id,d,false,cx);return S.db.doc(c+'/'+id).set(d).then(function(r){return provDone(c,id,r)})})}
function patch(c,id,f){f.updatedAt=now();var cx=typeof provCtx==='function'?provCtx():null;return saveTurn(c,id,function(){return guardWrite(c,id,Object.assign({},f),true)},function(d){provHook(c,id,d,true,cx);return S.db.doc(c+'/'+id).update(d).then(function(r){return provDone(c,id,r)})})}
function del(c,id){var ex=typeof recNow==='function'?recNow(c,id):null;return saveTurn(c,id,function(){return Promise.resolve(TURN.on.after)},function(){raceDrop(c,id);return S.db.doc(c+'/'+id).delete().then(function(r){if(typeof provDel==='function')provDel(c,id,ex);return r})})}
/* provenance hooks (72-provenance): note the change before the write, record it once the write succeeded */
function provHook(c,id,d,partial,cx){if(typeof provNote==='function')provNote(c,id,typeof recNow==='function'?recNow(c,id):null,d,partial,cx)}
function provDone(c,id,r){if(typeof provCommit==='function')provCommit(c,id);return r}
function guard(fn){return function(){var a=arguments;return Promise.resolve().then(function(){return fn.apply(null,a)}).catch(function(e){toast((e&&e.message)||'That did not save.')})}}
