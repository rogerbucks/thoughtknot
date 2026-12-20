
(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)};
function h(tag,attrs){
 var e=document.createElement(tag);
 if(attrs)for(var k in attrs){var v=attrs[k];if(v==null||v===false)continue;
  if(k==='class')e.className=v;else if(k==='text')e.textContent=v;
  else if(k.slice(0,2)==='on')e.addEventListener(k.slice(2),v);
  else if(v===true)e.setAttribute(k,'');else e.setAttribute(k,v);}
 for(var i=2;i<arguments.length;i++){var c=arguments[i];if(Array.isArray(c))c.forEach(function(x){add(e,x)});else add(e,c);}
 return e;
}
function add(e,c){if(c==null||c===false)return;if(Array.isArray(c)){c.forEach(function(x){add(e,x)});return}e.append(c.nodeType?c:document.createTextNode(String(c)))}
var NS='http://www.w3.org/2000/svg';
function s(tag,attrs){
 var e=document.createElementNS(NS,tag);
 if(attrs)for(var k in attrs){if(attrs[k]!=null)e.setAttribute(k,attrs[k]);}
 for(var i=2;i<arguments.length;i++){var c=arguments[i];if(Array.isArray(c))c.forEach(function(x){add(e,x)});else add(e,c);}
 return e;
}
function ext(url,text){return /^https:\/\//.test(url||'')?h('a',{href:url,target:'_blank',rel:'noopener noreferrer',text:text||url}):h('span',{text:text||url||''})}
function trunc(t,n){t=String(t||'');return t.length>n?t.slice(0,n-1)+'\u2026':t}
function today(){return new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)}
function uid(){return Math.random().toString(36).slice(2,8)+Date.now().toString(36).slice(-4)}
function ageDays(d){var t=Date.parse(d);return isNaN(t)?null:(Date.now()-t)/864e5}
