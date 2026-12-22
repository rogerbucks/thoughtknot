/* ---------- research tools, release 3: standards lookup (spec/26). ---------- */
/* Claude looks up the publisher's record of a standard or framework that has a code.
 It finds the title, status, edition, date, committee and what replaced it. The answer is kept beside the
 element as a proposal. Only the person's "Use these" copies it into the element's own fields. */
var STD_SVC='Claude will read ISO Open Data, the NIST catalogue or the publisher\'s own page.';
var STD_STATUS=['published','withdrawn','under development','confirmed','unknown'];
var STD_SCHEMA='{"found":true,"title":"official title","code":"official reference","status":"published|withdrawn|under development|confirmed|unknown","edition":"edition or version","published":"YYYY-MM-DD","committee":"committee or body","url":"https://... the publisher\'s page","supersededBy":"code or empty","couldNotConfirm":""}';
function stdItems(){return I.filter(function(i){return (i.kind==='document'||i.kind==='framework')&&str(i.code).trim()})}
function stdFields(d){var u=str(d&&d.url),st=str(d&&d.status);return {title:trunc(str(d&&d.title),300),code:trunc(str(d&&d.code),80),status:STD_STATUS.indexOf(st)>=0?st:'unknown',edition:trunc(str(d&&d.edition),60),published:trunc(str(d&&d.published),20),committee:trunc(str(d&&d.committee),120),url:/^https:\/\//.test(u)?u:'',supersededBy:trunc(str(d&&d.supersededBy),80),note:trunc(str(d&&d.couldNotConfirm),300),by:'claude',at:now()}}
function lookupStd(it){
 if(!S.sample)return Promise.reject(new Error('Claude is not available here.'));
 return (typeof svcAllow==='function'?svcAllow('web',STD_SVC):Promise.resolve()).then(function(){
  var p='Look up this standard in its publisher\'s own record: '+JSON.stringify({code:it.code,name:it.name,owner:it.owner||''})+'\nUse ISO Open Data (iso_deliverables_metadata) for ISO and IEC, the NIST CSRC catalogue for NIST, else the publisher\'s site. Give the current edition and say if it was withdrawn or replaced. Return ONLY JSON: '+STD_SCHEMA;
  return S.sample(p,{webSearch:true,modelTier:'default',cache:false})}).then(function(res){var d=parseJson(res.text);
  if(!d||d.found===false)throw new Error('Claude could not find the record for '+it.code+'. '+str(d&&d.couldNotConfirm));
  var f=stdFields(d);return asSrc('ai',function(){return opsRun([opUpd('items',it,{std:f})],'Claude: standard looked up')}).then(function(){toast(f.status==='withdrawn'?it.code+' is withdrawn'+(f.supersededBy?', replaced by '+f.supersededBy:'')+'.':'Looked up. Use these to copy them in.')})})}
/* the person copies the record into the element; trust stays as it was */
function useStd(it){var s=it.std||{},f={};if(s.title)f.name=s.title;if(s.edition)f.version=s.edition;if(s.published)f.asOf=s.published;if(s.url)f.url=s.url;if(s.committee&&!it.owner)f.owner=s.committee;
 f.std=Object.assign({},s,{used:now()});return opsRun([opUpd('items',it,f)],'Standard details copied in')}
function stdDiff(it){var s=it.std;if(!s)return [];var d=[];if(s.title&&s.title!==it.name)d.push('Title: '+it.name+' \u2192 '+s.title);if(s.edition&&s.edition!==it.version)d.push('Edition: '+(it.version||'none')+' \u2192 '+s.edition);if(s.published&&s.published!==it.asOf)d.push('Date: '+(it.asOf||'none')+' \u2192 '+s.published);return d}
function stdSec(){var its=stdItems();if(!its.length)return null;
 return sec('Standards',h('p',{class:'sowhat',text:'Check each standard against its publisher\'s record. '+STD_SVC}),
  tbl(['Standard','Publisher\'s record',''],its.map(function(it){var s=it.std,d=stdDiff(it);
   return h('tr',{'data-std':it.id},td(h('b',{text:it.code}),h('div',{class:'small',text:it.name+(it.version?' \u00b7 '+it.version:'')})),
    td(s?h('div',null,h('span',{class:'pill '+(s.status==='withdrawn'?'bad':s.status==='published'||s.status==='confirmed'?'ok':'todo'),text:s.status}),s.supersededBy?h('span',{class:'small',text:' replaced by '+s.supersededBy}):null,
      h('div',{class:'small mute',text:[s.committee,s.published].filter(Boolean).join(' \u00b7 ')}),d.length?h('div',{class:'small',text:'Differs. '+d.join('; ')}):null,s.url?ext(s.url,'Publisher\'s page'):null):h('span',{class:'mute',text:'Not looked up'})),
    td(h('div',{class:'acts'},btn(s?'Look up again':'Look up',guard(function(){return lookupStd(it)})),s&&d.length&&!s.used?talkActs([{label:'Use these',cls:'primary',run:guard(function(){return useStd(it)})}],function(){return {key:'std'+it.id,title:'Use the publisher\'s details for '+nameCode(it)+'?',about:'Looked up by Claude, not checked',items:[it],details:d.concat('Status: '+s.status,s.supersededBy?'Replaced by: '+s.supersededBy:'','Publisher\'s page: '+(s.url||'none'),'Could not confirm: '+(s.note||'nothing noted'),ctxFacts(it))}}):null)))})))}
var evidenceBase=VIEWS.evidence;
VIEWS.evidence=function(){var root=evidenceBase.apply(this,arguments);if(!T)return root;var s=stdSec();if(s)root.append(s);return root};
