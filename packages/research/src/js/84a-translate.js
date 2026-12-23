/* ---------- note languages and translation (spec/21) ----------
 A note keeps the language it was written in (lang, a BCP 47 code) and its translations
 (tr: {code: {text, state, by, src, at, vBy, vAt}}). src is a fingerprint of the note's text
 that the translation was made from, so a translation goes out of date when the note changes.
 Claude translates on request, or by itself into the languages a workspace names. Its work is
 saved as auto, not checked. Only a person's Confirm, after reading both side by side, marks a
 translation verified, and only while the note still says what was checked. */
var TR_LANGS=[['en','English'],['es','Spanish'],['fr','French'],['de','German'],['it','Italian'],['pt','Portuguese'],['nl','Dutch'],['sv','Swedish'],['pl','Polish'],['uk','Ukrainian'],['ru','Russian'],['ar','Arabic'],['hi','Hindi'],['zh','Chinese'],['ja','Japanese'],['ko','Korean'],['id','Indonesian'],['vi','Vietnamese']];
var TR_STATES={auto:'Auto, not checked',edited:'Edited, not checked',verified:'Verified'};
var TRQ={busy:false,tried:{},t:0,batch:6};
function trHash(t){var x=5381,v=String(t==null?'':t);for(var i=0;i<v.length;i++)x=((x<<5)+x+v.charCodeAt(i))|0;return (x>>>0).toString(36)}
function trCode(x){x=String(x||'').trim();if(!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/.test(x))return '';try{return Intl.getCanonicalLocales(x)[0]||''}catch(e){return ''}}
function trBase(c){return String(c||'').split('-')[0].toLowerCase()}
function trName(c){if(!c)return 'Not set';try{var n=new Intl.DisplayNames(['en'],{type:'language'}).of(c);if(n&&n!==c)return n+' ('+c+')'}catch(e){}return c}
function trList(v){var out=[];String(v||'').split(/[,;\s]+/).forEach(function(x){var c=trCode(x);if(c&&out.indexOf(c)<0)out.push(c)});return out.slice(0,8)}
function trOf(n,c){var t=n&&n.tr&&n.tr[c];return t&&typeof t.text==='string'?t:null}
function trCurrent(n,t){return !!t&&t.src===trHash(n.text)}
/* none, stale (the note changed since), or the saved state */
function trState(n,t){if(!t)return 'none';if(!trCurrent(n,t))return 'stale';return TR_STATES[t.state]?t.state:'auto'}
/* a language turned off for this note, or a translation a person wrote or checked, is never made again by itself */
function trNeeds(n,c){if(!n||n.type!=='note'||!String(n.text||'').trim()||(n.trOff||[]).indexOf(c)>=0)return false;if(n.lang&&trBase(n.lang)===trBase(c))return false;var t=trOf(n,c);return !t||(t.state==='auto'&&!trCurrent(n,t))}
function trNote(id){return EL.find(function(e){return e.id===id&&e.type==='note'})}
function trPill(st){var m={auto:'todo',edited:'todo',verified:'ok',stale:'todo'}[st]||'todo';return h('span',{class:'pill '+m,text:st==='stale'?'Out of date: the note changed':TR_STATES[st]||st})}

/* ---------- the trust rule, checked on every save ---------- */
function trCheck(o){
 var tr=o.tr;if(tr==null)return;
 if(typeof tr!=='object'||Array.isArray(tr))throw IntegrityError('Translations must be kept by language.');
 var old=((recNow('boardels',o.id||'')||{}).tr)||{},src=writeSrc();
 Object.keys(tr).forEach(function(c){
  var t=tr[c];if(trCode(c)!==c)throw IntegrityError('Unknown language code: '+c);
  if(!t||typeof t!=='object'||typeof t.text!=='string')throw IntegrityError('A translation must be text.');
  if(!TR_STATES[t.state])throw IntegrityError('Unknown translation state: '+t.state);
  if(same(t,old[c]))return;
  if(src==='ai'&&(t.state!=='auto'||t.by!=='claude'))throw IntegrityError('Claude\'s translations are saved as auto, not checked.','trust');
  if(t.state==='verified'&&!(src==='you'&&S.trOk)&&!((src==='sync'||src==='restore')&&t.vAt))throw IntegrityError('Only a person\'s Confirm marks a translation verified.','trust');
 });
}
var _trValidate=validateRec;
validateRec=function(c,o){
 var r=_trValidate.apply(this,arguments);
 if(c==='boardels'&&o){if('lang' in o&&o.lang&&trCode(o.lang)!==o.lang)throw IntegrityError('Unknown language code: '+o.lang);if('tr' in o)trCheck(o)}
 return r;
};
function trSave(id,f){return patch('boardels',id,f)}
function trPut(id,c,t){var n=trNote(id);if(!n)return Promise.reject(new Error('That note was deleted.'));var tr=Object.assign({},n.tr||{});if(t)tr[c]=t;else delete tr[c];return trSave(id,{tr:tr})}

/* ---------- Claude translates ---------- */
function trPrompt(notes,langs){
 return 'You translate notes on a research workspace. Keep the meaning and tone. Keep Markdown marks, names, codes, numbers, dates and links exactly. Do not add, explain or shorten anything. Never translate the words of a standard\'s official title: keep them as written.\n'+
  'Target languages (BCP 47): '+JSON.stringify(langs)+'.\nNotes: '+JSON.stringify(notes.map(function(n){return {id:n.id,text:n.text}}))+'\n'+
  'Return ONLY JSON: {"notes":[{"id":"","source":"BCP 47 code of the language the note is written in","translations":{"<code>":"the translated text"}}]}';
}
/* one call for a batch of notes; each note is saved on its own, as Claude's (auto, not checked) */
function trRun(notes,langs,force){
 if(!S.sample)return Promise.reject(new Error('Claude features are not available in this view.'));
 var sent={};notes.forEach(function(n){sent[n.id]=n.text});
 return ask(trPrompt(notes,langs),{modelTier:'default',cache:false}).then(function(r){
  var got=arr(r.data&&r.data.notes),done=0;
  return got.reduce(function(p,x){return p.then(function(){
   var id=str(x&&x.id),n=trNote(id);if(!n||!(id in sent))return;
   var srcLang=trCode(str(x.source)),lang=n.lang||srcLang,tr=Object.assign({},n.tr||{}),ch=false,map=(x&&x.translations)||{};
   langs.forEach(function(c){
    var txt=str(map[c]);if(!txt.trim()||(lang&&trBase(lang)===trBase(c)))return;
    var old=tr[c];if(!force&&((n.trOff||[]).indexOf(c)>=0||(old&&old.state!=='auto')))return;
    tr[c]={text:txt,state:'auto',by:'claude',src:trHash(sent[id]),at:now()};ch=true;
   });
   var f={};if(ch)f.tr=tr;if(!n.lang&&srcLang)f.lang=srcLang;
   if(!Object.keys(f).length)return;done++;
   return asSrc('ai',function(){return trSave(id,f)});
  })},Promise.resolve()).then(function(){return done});
 });
}
/* automatic: the workspace's languages, a few notes per call, each note text tried once per language set */
function trWanted(){
 var langs=trList(wsSet('trLangs'));if(!langs.length||!T)return null;
 var key=langs.join(','),todo=EL.filter(function(n){return n.topic===T.id&&!TRQ.tried[n.id+'|'+trHash(n.text)+'|'+key]&&langs.some(function(c){return trNeeds(n,c)})});
 return todo.length?{langs:langs,key:key,notes:todo.slice(0,TRQ.batch)}:null;
}
function trKick(){
 if(TRQ.busy||!S.sample)return;
 var w=trWanted();if(!w)return;
 TRQ.busy=true;w.notes.forEach(function(n){TRQ.tried[n.id+'|'+trHash(n.text)+'|'+w.key]=1});
 trRun(w.notes,w.langs.filter(function(c){return w.notes.some(function(n){return trNeeds(n,c)})}),false)
  .catch(function(e){if(e&&e.code)handleErr(e)}).then(function(){TRQ.busy=false;trSoon()});
}
function trSoon(){clearTimeout(TRQ.t);TRQ.t=setTimeout(trKick,1200)}
var _trRender=render;
render=function(){var r=_trRender.apply(this,arguments);if(!TRQ.busy&&T&&wsSet('trLangs'))trSoon();return r};

/* ---------- reading notes in your language ---------- */
function trReadLang(){return trCode(userSet('noteLang'))}
/* the translation a reader sees on the board, if there is a current one */
function trShown(n){var c=trReadLang();if(!c||!n||n.type!=='note'||(n.lang&&trBase(n.lang)===trBase(c)))return null;var t=trOf(n,c);return t&&trCurrent(n,t)?{c:c,t:t}:null}
var _trNoteG=noteG;
noteG=function(b){
 var sh=b&&trShown(b.o);if(!sh)return _trNoteG.apply(this,arguments);
 var a=[].slice.call(arguments);a[0]=Object.assign({},b,{o:Object.assign({},b.o,{text:sh.t.text})});
 var g=_trNoteG.apply(this,a),ok=sh.t.state==='verified';
 g.classList.add('trn');g.setAttribute('data-tr',sh.c+':'+sh.t.state);
 g.append(s('text',{class:'code trmark',x:b.w-10,y:16,'font-size':10.5,'text-anchor':'end'},(ok?'\u2713 ':'')+sh.c.toUpperCase()));
 var ti=g.querySelector('title');if(!ti){ti=s('title');g.append(ti)}
 ti.textContent=trName(sh.c)+' translation, '+TR_STATES[sh.t.state].toLowerCase()+'. Written in '+trName(b.o.lang)+': '+trunc(b.o.text,200);
 return g;
};

/* ---------- the Languages part of the note dialog ---------- */
function trLangSel(val,first){return h('select',null,h('option',{value:'',text:first}),TR_LANGS.concat(val&&!TR_LANGS.some(function(x){return x[0]===val})?[[val,val]]:[]).map(function(x){return h('option',{value:x[0],text:trName(x[0]),selected:x[0]===val})}))}
function trPanel(id){
 var n=trNote(id),box=h('div',{class:'trpanel',id:'trpanel'});if(!n)return box;
 var again=function(){setTimeout(function(){var o=document.getElementById('trpanel');if(o)o.replaceWith(trPanel(id))},250)};
 var run=function(p){return Promise.resolve(p).then(again,function(e){toast((e&&e.message)||'That did not save.');again()})};
 var src=trLangSel(n.lang||'','Not set');src.setAttribute('aria-label','Written in');
 src.addEventListener('change',function(){run(trSave(id,{lang:src.value}))});
 var codes=Object.keys(n.tr||{}).sort();
 var rows=codes.map(function(c){var t=n.tr[c],st=trState(n,t);
  return h('tr',{'data-lang':c},h('td',{text:trName(c)}),h('td',null,trPill(st),t.state==='verified'&&t.vAt?h('div',{class:'small mute',text:'Checked '+t.vAt+(t.vBy?' by '+whoName(t.vBy):'')}):null),h('td',{class:'small',text:trunc(t.text,160)}),
   h('td',null,h('div',{class:'acts'},st!=='verified'?btn('Check and confirm',function(){trConfirmForm(id,c)}):null,btn('Edit',function(){trEditForm(id,c)}),
    st!=='verified'&&S.sample?btn('Translate again',function(){run(trRun([trNote(id)],[c],true))}):null,
    btn('Remove',function(){run(trPut(id,c,null))},'danger'))))});
 var add=trLangSel('','Choose a language');add.setAttribute('aria-label','Translate into');
 var go=h('button',{class:'btn small',type:'button',text:'Translate',disabled:!S.sample,onclick:function(){var c=add.value;if(!c){toast('Choose a language first.');return}if(n.lang&&trBase(n.lang)===trBase(c)){toast('The note is already in '+trName(c)+'.');return}go.disabled=true;go.textContent='Translating\u2026';run(trRun([trNote(id)],[c],true))}});
 box.append(h('h3',{text:'Languages'}),
  h('div',{class:'frow'},h('label',{class:'small',text:'Written in '}),src),
  rows.length?scrolls(h('div',{class:'scroll'},h('table',{class:'cmp'},h('thead',null,h('tr',null,['Language','State','Text',''].map(function(x){return h('th',{text:x})}))),h('tbody',null,rows))),'Table: translations'):h('p',{class:'small mute',text:'No translations yet.'}),
  h('div',{class:'frow'},add,go),
  h('p',{class:'small mute',text:S.sample?'Claude\'s translations start as auto, not checked. Only your Confirm marks one verified.':'Claude features are not available in this view. You can still add a translation by hand with Edit.'}));
 return box;
}
var _trNoteForm=noteForm;
noteForm=function(n){var r=_trNoteForm.apply(this,arguments);if(n&&n.id&&dlg.open){var d=dlg.querySelector('.dbox');if(d)d.append(trPanel(n.id))}return r};
function trBack(id){var n=trNote(id);if(n)setTimeout(function(){noteForm(n,n.x,n.y,{cid:n.container||'main'})},0)}
/* a person writes or fixes a translation by hand: saved as edited, not checked */
function trEditForm(id,c0){
 var n=trNote(id),t=trOf(n,c0)||{};
 openForm('Translation of this note',[{id:'lang',label:'Language (a code such as de or pt-BR)',value:c0||''},{id:'text',label:'Translation',type:'textarea',rows:6,value:t.text||''}],'Save',function(v){
  var c=trCode(v.lang),m=trNote(id);if(!m)throw new Error('That note was deleted.');
  if(!c)throw new Error('Give a language code, such as de or pt-BR.');if(!v.text)throw new Error('Write the translation first.');
  return trPut(id,c,{text:v.text,state:'edited',by:'you',uid:S.me||'',src:trHash(m.text),at:now()}).then(function(){trBack(id)});
 });
}
/* the one way to verify: read the original beside the translation, tick, confirm */
function trConfirmForm(id,c){
 var n=trNote(id),t=trOf(n,c);if(!n||!t)return;var at=trHash(n.text);
 var f=formEl([{id:'text',label:trName(c)+' translation',type:'textarea',rows:6,value:t.text},{id:'ok',type:'check',label:'I read the original and this translation, and they say the same thing.'}],'Confirm translation',function(v){
  if(!v.ok)throw new Error('Tick the box once you have read both.');if(!v.text)throw new Error('The translation is empty.');
  var m=trNote(id);if(!m||trHash(m.text)!==at)throw new Error('The note changed while you were checking. Open it again.');
  var tr=Object.assign({},m.tr||{});tr[c]={text:v.text,state:'verified',by:'you',uid:S.me||'',src:at,at:now(),vBy:S.me||'',vAt:today()};
  var p;S.trOk=true;try{p=trSave(id,{tr:tr})}finally{S.trOk=false}
  return p.then(function(){toast(trName(c)+' translation verified.');trBack(id)});
 });
 modal('Check translation: '+trName(c),h('div',null,h('h3',{text:'Original, written in '+trName(n.lang)}),h('div',{class:'trorig',text:n.text}),f));
}

/* ---------- settings and the context menu ---------- */
var _trSettings=VIEWS.settings;
VIEWS.settings=function(){
 var root=_trSettings.apply(this,arguments);
 var mine=trLangSel(trReadLang(),'As written');mine.id='set-trread';
 mine.addEventListener('change',function(){Promise.resolve(saveUser({noteLang:mine.value})).then(function(){toast('Saved.');render()}).catch(handleErr)});
 var lab=function(f,t,hint){return h('div',{class:'setrow'},h('label',{class:'setlab',for:f.id},h('b',{text:t}),h('span',{class:'small mute',text:hint})),f)};
 var sec2=sec('Languages',h('p',{class:'sowhat',text:'Notes can be read in your language. A translation is marked auto until a person checks it against the original.'}),
  lab(mine,'Show notes in','Where a current translation exists, the canvas shows it with the language code. A tick means a person verified it.'));
 if(T){var ws=h('input',{type:'text',id:'set-trauto',value:wsSet('trLangs')||'',placeholder:'for example: en, de, ja',style:'width:16em'});
  ws.addEventListener('change',function(){var l=trList(ws.value).join(', ');ws.value=l;Promise.resolve(saveWs({trLangs:l})).then(function(){toast(l?'Claude will translate this workspace\'s notes into '+l+'.':'Automatic translation is off.')}).catch(handleErr)});
  sec2.append(lab(ws,'Translate this workspace\'s notes into','Language codes. Claude translates new and changed notes by itself, as auto, not checked. Leave empty to turn it off.'))}
 root.append(sec2);return root;
};
ctxAction({id:'note.translate',group:'a',label:'Languages and translation\u2026',when:function(t){return t.kind==='note'},run:function(t){var n=trNote(t.id);if(n){noteForm(n,n.x,n.y,ctxBoardC(t));var p=document.getElementById('trpanel');if(p)p.scrollIntoView({block:'nearest'})}}});
