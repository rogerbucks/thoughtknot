regView('data',{label:'Master data',rank:30});
VIEWS.data=function(){
 if(!T)return noTopic();
 var st=stats(),root=h('div',{class:'stack'});
 root.append(sec('Master data',statusBar(st),h('p',{class:'sowhat',text:countLine()+'. One fact lives here once. Other views point back to it.'}),
  h('div',{class:'row',style:'margin-top:10px'},KINDS.map(function(k){return h('button',{class:'btn',type:'button',onclick:function(){itemForm(k[0])},text:'Add '+k[1].split(' ')[0].toLowerCase().replace(/(ies|sses|s)$/,function(m){return m==='ies'?'y':m==='sses'?'ss':''})})}),h('span',{class:'sp'}),btn('Changes to sign off ('+provOpen().length+')',provList),btn('Vocabularies',libraryPanel),btn('Link rules'+(openIssues().length?' ('+openIssues().length+')':''),ontoPanel),btn('Data model',modelPanel),legend())));
 KINDS.forEach(function(k){
  var list=I.filter(function(i){return i.kind===k[0]}).sort(function(a,b){return String(a.ref).localeCompare(String(b.ref),undefined,{numeric:true})});
  root.append(sec(k[1]+' ('+list.length+')',list.length?tbl(['Ref','Name (code)','Owner','Version','As of','Impact','Status','Source',''],capRows('data:'+k[0],list,function(i){
   return h('tr',null,td(h('span',{class:'mono',text:i.ref})),
    td(h('b',{text:(i.key?'\u2605 ':'')+i.name}),i.code?h('span',{class:'mono',text:' ('+i.code+')'}):null,i.qual?h('span',{class:'small mute',text:' ('+i.qual+(i.clause?' '+i.clause:'')+')'}):null,i.term&&conceptById(i.term)?h('div',{class:'small mute',text:'Means: '+vLabel(conceptById(i.term))}):null,shareBlocked(i)?h('span',{class:'pill gov',text:'private: Obsidian'}):null,i.own?h('div',null,h('span',{class:'pill gov',text:'my suggestion, not a standard'})):null,akaList(i.aka).length?h('div',{class:'small mute',text:'Also: '+akaList(i.aka).join(', ')}):null,i.definition?h('div',{class:'small',text:i.definition}):null,extraLine(i)?h('div',{class:'small mono',text:extraLine(i)}):null,i.note?h('div',{class:'small mute',text:i.note}):null),
    td(i.owner||'\u2013'),td(i.version||'\u2013'),td(i.asOf||'\u2013'),td(i.impact||'Medium'),td(pill(i.status),i.validFrom||i.validTo?validPill(i):null,fbBadge(i.id),i.verifiedAt?h('div',{class:'small mute',text:'checked '+i.verifiedAt}):null),td(i.url?ext(i.url,'link'):'\u2013'),
    td(h('div',{class:'acts'},provBtn('items',i.id,i.name),btn('Feedback',function(){feedbackUI(i.id,i.name)}),S.sample?btn('Verify',function(){verifyItem(i)}):null,i.status==='official'?null:btn('Confirm',function(){confirmItem(i,i)}),btn('Edit',function(){itemForm(i.kind,i)}),btn('Delete',function(){askConfirm('Delete item','Delete "'+i.name+'" and its relationships?','Delete',function(){return Promise.all(R.filter(function(r){return r.from===i.id||r.to===i.id}).map(function(r){return del('relations',r.id)})).then(function(){return del('items',i.id)})})},'danger'))))},9)):h('p',{class:'empty',text:'None yet.'})));
 });
 return root;
};
/* the fields of an item, for its form and for the note editor (89zzyf) */
function itemFields(kind,it){return [
  {id:'name',label:'Name',value:it?it.name:'',hint:'Name first. The code goes in its own field.'},{id:'code',label:'Code',value:it?it.code:''},
  {id:'definition',label:'Definition',type:'textarea',value:it?(it.definition||(kind==='term'?it.note:'')||''):'',hint:'What it means, in plain English. Say whose definition it is in the note or source link.'},
  {id:'aka',label:'Also known as',value:it?akaList(it.aka).join(', '):'',hint:'Other names and acronyms, separated by commas. Search and duplicate checks use them.'},
  {id:'owner',label:'Owner',value:it?it.owner:''},{id:'version',label:'Version',value:it?it.version:''},
  {id:'asOf',label:'Version date',type:'date',value:it&&/^\d{4}-\d{2}-\d{2}$/.test(it.asOf||'')?it.asOf:''},
  {id:'url',label:'Source link',type:'url',value:it?it.url:'',placeholder:'https://'},
  {id:'start',label:'Start',type:'date',value:it&&isoOk(it.start)?it.start:''},{id:'due',label:'Due',type:'date',value:it&&isoOk(it.due)?it.due:'',hint:'Optional. Timeline and project plan views draw items that have dates.'}].concat(validFields(it),[
  {id:'impact',label:'Impact',type:'select',options:['High','Medium','Low'],value:it?it.impact:'Medium',hint:'High means it affects accuracy or legal use.'},
  {id:'status',label:'Label',type:'select',options:[['not checked','Not checked'],['my link','My link (unofficial)']],value:it&&it.status==='my link'?'my link':'not checked',hint:'To mark official, use Confirm on the table. Changing details of an official item drops it back to not checked.'},
  {id:'key',type:'check',label:'Key item for the main use case (shows a star)',value:it&&it.key},
  {id:'own',type:'check',label:'My suggestion, not a standard',value:it&&it.own},
  {id:'note',label:'Note',type:'textarea',value:it?(kind==='term'&&!it.definition?'':it.note):''}],extraInputs(kind,it),vocabInputs(kind,it),[{id:'props',label:'Properties (YAML: one "key: value" per line, lists as [a, b])',type:'textarea',rows:3,value:propsText(it)}])}
/* what an item may not say. only(id) limits the checks to the fields that changed. */
function itemCheck(it,v,only){only=only||function(){return true};
  if(only('name')&&!v.name)throw new Error('Name is required.');var dup=(only('name')||only('aka'))&&(findItem(v.name)||akaList(v.aka).map(findItem).filter(Boolean)[0]);if(dup&&(!it||dup.id!==it.id))throw new Error('"'+dup.name+'" already uses that name. Edit it instead, or pick another name.');
  if(only('url')&&v.url&&!/^https:\/\//.test(v.url))throw new Error('The source link must start with https://');
  if((only('start')||only('due'))&&v.start&&v.due&&v.start>v.due)throw new Error('Start is after the due date.');
  if(only('validFrom')||only('validTo'))validCheck(v)}
/* the record those values make. A changed detail of an official item drops it back to not checked: only Confirm makes one official. */
function itemRead(kind,it,v){var sp=splitProps(kind,parseProps(v.props));
  var o={topic:T.id,kind:kind,name:v.name,code:v.code,owner:v.owner,version:v.version,asOf:v.asOf,url:v.url,impact:v.impact,key:v.key,own:v.own,note:v.note,definition:v.definition,aka:akaList(v.aka),start:v.start,due:v.due,validFrom:v.validFrom||'',validTo:v.validTo||'',f:Object.assign(readExtra(kind,v),sp.f),props:sp.props};Object.assign(o,readVocab(v));
  if(it){var changed=['name','owner','version','asOf','url','validFrom','validTo'].some(function(f){return String(it[f]||'')!==String(o[f]||'')});
   o.ref=it.ref;o.createdAt=it.createdAt;o.status=(it.status==='official'&&!changed)?'official':v.status;o.verifiedAt=o.status==='official'?it.verifiedAt:'';o.verifiedBy=o.status==='official'?(it.verifiedBy||''):''}
  return o}
function itemForm(kind,it){
 var kd=KINDS.filter(function(k){return k[0]===kind})[0];
 openForm(it?'Edit item':'Add '+kd[1].toLowerCase(),itemFields(kind,it),'Save',function(v){itemCheck(it,v);var o=itemRead(kind,it,v);if(it)return put('items',it.id,o);
  var n=I.filter(function(i){return i.kind===kind}).reduce(function(m,i){return Math.max(m,parseInt(String(i.ref).slice(1),10)||0)},0)+1;
  o.ref=kd[2]+n;o.status=v.status;o.createdAt=now();return put('items',uid(),o);
 });
}
