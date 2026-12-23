/* .Plan: the work queue. Each row can be attached to a place (see 45-plan-anchors). Filters: where, place, status, owner, priority. */
function planFilt(){var f=S.planF;if(!f){try{f=JSON.parse(localStorage.getItem('rb.planf')||'null')}catch(e){f=null}}S.planF=f||{};return S.planF}
function setPlanF(o){var f=Object.assign({},planFilt(),o);Object.keys(f).forEach(function(k){if(f[k]===''||f[k]==null)delete f[k]});S.planF=f;try{var keep=Object.assign({},f);delete keep.place;localStorage.setItem('rb.planf',JSON.stringify(keep))}catch(e){}render()}
function planMatches(r,f){
 if(f.place&&!covers(r.at,f.place))return false;
 if(f.where){var k=(r.at&&r.at.k)||'';if(f.where==='none'?k:k!==f.where)return false}
 if(f.status){var st=r.status||'Open',done=!planOpen(r);if(f.status==='Done'?!done:(done||st!==f.status))return false}
 else if(!planOpen(r))return false;
 if(f.owner&&(f.owner==='none'?r.owner:r.owner!==f.owner))return false;
 if(f.pri&&r.pri!==f.pri)return false;
 if(f.q&&!navMatch(f.q.toLowerCase(),[r.action,r.why,whereText(r),r.owner,r.note].join(' ')))return false;
 return true}
regView('plan',{label:'.Plan',rank:65});
VIEWS.plan=function(){
 if(!T)return noTopic();
 var cs=checks(),pass=cs.filter(function(c){return c.ok}).length,root=h('div',{class:'stack'}),f=planFilt(),wait=gateWait();
 var all=P.slice().sort(function(a,b){return (PRI[a.pri]-PRI[b.pri])||((a.createdAt||0)-(b.createdAt||0))});
 var rows=all.filter(function(r){return planMatches(r,f)});
 var cnt={High:0,Medium:0,Low:0};all.filter(planOpen).forEach(function(r){cnt[r.pri]=(cnt[r.pri]||0)+1});
 root.append(sec('.Plan',h('div',{class:'row'},['High','Medium','Low'].map(function(k){return h('span',{class:'pill '+priCls(k),text:k+' '+(cnt[k]||0)})}),h('span',{class:'sp'}),h('button',{class:'btn primary',type:'button',onclick:function(){planForm(null,f.place?anchorFor(f.place):null)},text:'Add action'})),
  h('p',{class:'sowhat',text:wait?wait.text:'Conformance: '+pass+' of '+cs.length+' observable checks pass. Rules 9 and 13 have no observable test, so they are guidance.'})));
 /* filters */
 var owners={};all.forEach(function(r){if(r.owner)owners[r.owner]=1});
 var sel=function(id,label,opts,val,key){var e=h('select',{id:id,'aria-label':label},opts.map(function(o){return h('option',{value:o[0],text:o[1]})}));e.value=val||'';e.addEventListener('change',function(){var o={};o[key]=e.value;setPlanF(o)});return h('label',{class:'small'},label+' ',e)};
 var whereO=[['','Anywhere']].concat(AK.slice(1).map(function(k){return [k[0],k[1]]})).concat([['none','Not attached']]);
 var q=h('input',{id:'planq',type:'search',placeholder:'Words in the action, why, place or owner','aria-label':'Search actions',value:f.q||''});q.addEventListener('change',function(){setPlanF({q:q.value.trim()})});
 var counts={};AK.forEach(function(k){counts[k[0]]=0});all.filter(planOpen).forEach(function(r){var k=(r.at&&r.at.k)||'';counts[k]=(counts[k]||0)+1});
 root.append(sec('Filters',h('div',{class:'row planf'},
   sel('planWhere','Where',whereO,f.where,'where'),
   sel('planStatus','Status',[['','Open and proposed'],['Open','Open'],['Proposed','Proposed'],['Done','Done (Kanban)']],f.status,'status'),
   sel('planOwner','Owner',[['','Anyone'],['none','No owner']].concat(Object.keys(owners).sort().map(function(o){return [o,o]})),f.owner,'owner'),
   sel('planPri','Priority',[['','Any'],['High','High'],['Medium','Medium'],['Low','Low']],f.pri,'pri'),q,
   Object.keys(f).length?btn('Clear filters',function(){S.planF={};setPlanF({})}):null),
  f.place?h('p',{class:'row small'},'Showing actions that cover: ',h('b',{text:placeTitle(f.place)}),' ',btn('Show all places',function(){setPlanF({place:null})})):null,
  h('p',{class:'small mute',text:'Open actions by place: '+AK.map(function(k){return k[1]+' '+(counts[k[0]]||0)}).join(' \u00b7 ')})));
 root.append(sec('Work queue ('+rows.length+(rows.length!==all.length?' of '+all.length:'')+')',rows.length?tbl(['Priority','Action','Why it matters','Where','Owner','When','Status',''],rows.map(function(r){return h('tr',null,td(h('span',{class:'pill '+priCls(r.pri),text:r.pri})),td(r.action,r.note?h('div',{class:'small mute',text:'Automation: '+r.note}):null),td(r.why||''),td(whereCell(r)),td(r.owner||''),td(planWhen(r)),td((r.status||'Open')+(r.stage&&r.stage!=='Backlog'?' \u00b7 '+r.stage:'')),td(h('div',{class:'acts'},btn('Edit',function(){planForm(r)}),btn('Done',guard(function(){return del('plans',r.id)}))))) })):h('p',{class:'empty',text:all.length?'No actions match these filters.':'Nothing queued. Add the first action: confirm scope and sources.'}),
  h('p',{class:'small mute',text:'High means it affects accuracy or legal use. Done rows are removed, not kept. Attach an action to a page, note, row, range of pages or saved filter and that place shows a badge with its open actions.'})));
 return root;
};
/* the When cell: the words, then the dates, and Overdue or Due soon in words, never colour alone */
function planWhen(r){var row=todoRow(r),st=dueState(row),d=[isoOk(row.start)?dayLabel(row.start):'',isoOk(row.end)?dayLabel(row.end):''];
 return h('div',null,r.when?h('div',{text:r.when}):null,d[0]||d[1]?h('div',{class:'small'+(r.when?' mute':''),text:d[0]&&d[1]?d[0]+' to '+d[1]:d[0]?'From '+d[0]:'Due '+d[1]}):null,st?h('span',{class:'pill '+(st==='overdue'?'bad':'todo'),text:dueWord(row)}):null)}
/* the Where cell links to the place */
function whereCell(r){var a=r.at;if(!a||!a.k)return r.where||'';
 var go2=function(){if(a.k==='ws')go('overview');else if(a.k==='page'){openPage(a.id)}else if(a.k==='range'){openPage(a.from)}else if(a.k==='filter'){S.navq=a.q;go('nav')}else if(a.k==='row'){var ps=pagesShowing(a.c);if(ps.length)openPage(ps[0].id);else go('containers')}else planGoEl(a.id)};
 return h('div',null,h('a',{href:'#',onclick:function(e){e.preventDefault();go2()},text:atLabel(a)}),r.where?h('div',{class:'small mute',text:r.where}):null)}
function planForm(r,at){
 var ownerList=h('datalist',{id:'planOwners'},Object.keys(S.names).map(function(i){return S.names[i]}).concat(P.map(function(x){return x.owner})).filter(function(x,i,a){return x&&a.indexOf(x)===i}).map(function(n){return h('option',{value:n})}));
 var pick=anchorPicker(r?r.at:at);
 var form=formEl([{id:'pri',label:'Priority',type:'select',options:['High','Medium','Low'],value:r?r.pri:'Medium'},{id:'action',label:'Action',value:r?r.action:''},{id:'why',label:'Why it matters',value:r?r.why:''},{id:'where',label:'Where (note)',value:r?r.where:'',hint:'Optional words about where. Use "Attached to" to link the action to a place.'},{id:'owner',label:'Owner',value:r?r.owner:''},{id:'when',label:'When',value:r?r.when:'',hint:'Words such as "before the review". Use Start and Due for dates the plan views can draw.'},{id:'start',label:'Start',type:'date',value:r&&isoOk(r.start)?r.start:''},{id:'due',label:'Due',type:'date',value:r&&isoOk(r.due)?r.due:''},
  {id:'status',label:'Status',type:'select',options:['Open','Proposed'],value:r?r.status:'Open',hint:'Proposed means it needs a decision.'},
  {id:'note',label:'Automation note',value:r?r.note:'',hint:'If a scheduled task may stop at approval prompts, say so and name the change that would stop it.'}],'Save',function(v){
  if(!v.action)throw new Error('Describe the action.');if(v.start&&v.due&&v.start>v.due)throw new Error('Start is after the due date.');var a=pick.read();
  var o={topic:T.id,pri:v.pri,action:v.action,why:v.why,where:v.where,owner:v.owner,when:v.when,start:v.start,due:v.due,status:v.status,note:v.note,createdAt:r?r.createdAt:now()};if(r&&r.after)o.after=r.after;if(r&&r.capture)o.capture=r.capture;
  if(r&&r.stage)o.stage=r.stage;if(a)o.at=a;dsKeep(r,o);
  return put('plans',r?r.id:uid(),o).then(function(){if(!r)toast('Added to .Plan'+(a?': '+atLabel(a):'')+'.')})});
 form.prepend(pick);var ow=form.querySelector('#f_owner');if(ow)ow.setAttribute('list','planOwners');form.append(ownerList);
 modal(r?'Edit action':'Add action',form);var i=dlg.querySelector('#f_action');if(i)i.focus();
}
