regView('overview',{label:'Overview',rank:10});
VIEWS.overview=function(){
 if(!T){return h('div',{class:'stack'},
  sec('Start a research workspace',h('p',{text:'One app for the whole research whiteboard standard: facts with trust labels, a relationship map, a capped research queue, a review and a plan.'}),loopSvg(null),
   h('div',{class:'row'},h('button',{class:'btn primary',type:'button',onclick:newTopic,text:'Start a workspace'}),h('button',{class:'btn',type:'button',onclick:guard(exampleTopic),text:'Try an example workspace'}))),
  sec('Read first',h('p',{text:'This app holds the research board standard itself (version 2026-12-20.6); read it in full under How it works. Open "How it works" for the standard laid out, and ".Rules" for the 24 rules and how this app enforces each.'})))}
 var st=stats(),g=gate(),w=T.w5||{},rl=lastReview();
 var root=h('div',{class:'stack'});
 root.append(h('section',{class:'card'},
  h('div',{class:'hero'},h('h1',{text:T.name}),h('span',{class:'pill '+(g.wait?'todo':g.ready?'ok':'bad'),text:g.wait?g.wait.label:g.ready?'Ready to share':'Not ready to share'}),h('span',{class:'sp'}),btn('Edit workspace',editTopic),btn('Copy report',showReport),btn('Export',function(){exportDialog()})),
  h('p',{class:'sowhat',text:countLine()+(g.wait?'. '+g.wait.text:g.ready?'. Every check passes, so it is ready to share.':'. '+g.fails.length+' check'+(g.fails.length>1?'s':'')+' to fix before sharing.')}),
  h('div',{style:'margin:12px 0 6px'},statusBar(st)),legend()));
 root.append(sec('Research loop',loopSvg({open:openQs().length,found:Q.filter(function(q){return q.state==='answered'&&q.fstatus!=='official'}).length,off:st.off})));
 var cells=[['Who',w.who],['What',w.what],['When',(w.when||'')+(T.asOf?(w.when?' \u00b7 ':'')+'as of '+T.asOf:'')],['Where',w.where],['Why',w.why],['How',w.how]];
 root.append(sec('Who, what, when, where, why, how',h('div',{class:'w5'},cells.map(function(c){return h('div',null,h('b',{text:c[0]}),h('span',{text:c[1]||'Not set'}))}))));
 var offs=I.filter(function(i){return i.status==='official'});
 root.append(sec('As of',h('p',null,T.asOf?'As of '+T.asOf+'.':'No as-of date yet.',rl?' Reviewed '+new Date(rl).toLocaleDateString()+'.':' Not reviewed.'),
  h('p',{class:'small mute',text:offs.length?'Versions checked: '+offs.map(function(i){return i.name+' '+i.version}).join('; '):'No versions checked yet.'}),
  btn('Set as of today',guard(function(){return patch('topics',T.id,{asOf:today()})}))));
 root.append(sec('Ready to share?',g.wait?h('p',{class:'readywait',text:g.wait.text}):checks().map(function(c){return h('div',{class:'check'},h('span',{class:'pill '+(c.ok?'ok':(c.block?'bad':'todo')),text:c.ok?'Pass':(c.block?'Fix':'Warn')}),h('div',{class:'t'},h('b',{text:c.title}),h('div',{class:'small mute',text:c.detail+' (rule '+c.rule+')'})),c.ok?null:btn('Open',function(){go(c.view)}))})));
 root.append(sec('Sources',h('p',{text:SR.length+' recorded. Search results add themselves; confirmed items add the owner\'s link.'}),btn('See sources',function(){go('research')})));
 root.append(h('p',null,btn('Delete this workspace',function(){askConfirm('Delete workspace','Delete "'+T.name+'" and everything in it? It stays in the recycle bin for 30 days.','Delete',deleteTopic)},'danger ghost')));
 return root;
};

function relForm(r){
 var opts=I.map(function(i){return [i.id,nameCode(i)]});
 openForm(r?'Edit relationship':'Add relationship',[
  {id:'from',label:'From',type:'select',options:opts,value:r?r.from:''},
  {id:'label',label:'Relationship',value:r?r.label:'maps to',hint:'For example: '+VERBS.join(', ')+'.'},
  {id:'to',label:'To',type:'select',options:opts,value:r?r.to:(opts[1]?opts[1][0]:'')},
  linkArrowField(r||{},r&&(itemById(r.from)||{}).name,r&&(itemById(r.to)||{}).name),
  {id:'status',label:'Label',type:'select',options:[['my link','My link (unofficial)'],['official','Official (published by the owner)']],value:r?r.status:'my link',hint:'Only choose Official if the owner publishes this mapping.'},
  {id:'strength',label:'How close is the match? (for "maps to")',type:'select',options:[['','Not set']].concat(STRENGTHS.map(function(s){return [s[0],s[1]+': '+s[2]]})),value:r?r.strength||'':''},
  {id:'why',label:'Why',type:'textarea',value:r?r.why||'':'',hint:'The reason for this link, in a sentence.'},
  {id:'sourceUrl',label:'Source that backs it',type:'url',value:r?r.sourceUrl||'':'',placeholder:'https://'},
  {id:'note',label:'Note',value:r?r.note:''}].concat(validFields(r)),'Save',function(v){
  validCheck(v);
  if(v.sourceUrl&&!/^https:\/\//.test(v.sourceUrl))throw new Error('The source link must start with https://');
  if(!v.label)throw new Error('Name the relationship.');if(v.from===v.to)throw new Error('Pick two different items.');
  if(ORDER_WORDS.test(v.label))throw new Error('That label implies an order. Use a neutral verb unless the source defines one.');
  var id=r?r.id:uid(),way=linkTurn({from:v.from,to:v.to,arrow:r&&r.arrow,status:r&&r.status==='official'?v.status:''},v.arrow),was=r&&Object.assign({},r);
  return put('relations',id,Object.assign({topic:T.id,from:v.from,to:v.to,label:v.label,status:v.status,note:v.note,strength:String(v.label).toLowerCase()==='maps to'?v.strength:'',why:v.why,sourceUrl:v.sourceUrl,validFrom:v.validFrom,validTo:v.validTo,by:r?(r.by||'you'):'you',createdAt:r?r.createdAt:now()},way)).then(function(){if(was)linkTurned('relations',was,way)});
 });
}
