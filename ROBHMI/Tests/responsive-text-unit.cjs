/* Deterministic fitting/lifecycle tests. Browser geometry is stubbed here;
   responsive-text.cjs is the separate real-browser suite. */
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
let frames = new Map(), frameId=0, interval, resize, mutation;
const all=[];
function host(id,text,width,height,max=14) {
    const props=new Map(), attrs=new Map();
    const h={id, nodeType:1, isConnected:true, clientWidth:width,clientHeight:height,hidden:false,max,
        style:{getPropertyValue:k=>props.get(k)||'',setProperty:(k,v)=>props.set(k,v),removeProperty:k=>props.delete(k)},
        matches:()=>true,contains:()=>true,closest:()=>h,querySelector:s=>s.includes('input')?(h.input||null):null,querySelectorAll:()=>[],
        getClientRects:()=>h.hidden?[]:[{}],getAttribute:k=>attrs.get(k)||null,hasAttribute:k=>attrs.has(k),
        setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)};
    const parent={closest:s=>s==='script,style'?null:s.includes('-template')?null:h,getClientRects:h.getClientRects};
    h.text={nodeType:3,nodeValue:text,parentElement:parent,host:h};
    Object.defineProperty(h,'title',{get:()=>attrs.get('title'),set:v=>attrs.set('title',v)});
    all.push(h);return h;
}
const label=host('label','Operational',180,30);
// A native Textblock text-container shrinks to its text, while its root
// template supplies the real available width (including subpixel rounding).
const shrinkwrap=host('shrinkwrap','Frame',180,36,16);
const rootTemplate={clientWidth:180,clientHeight:36,host:shrinkwrap};
const textContainer={clientWidth:43,clientHeight:19,host:shrinkwrap};
shrinkwrap.querySelector=s=>s==='[class*="-template"]'?rootTemplate:null;
shrinkwrap.text.parentElement.closest=s=>s==='script,style'?null:s.includes('-template')?textContainer:shrinkwrap;
const title=host('title','MANIPULATOR JOG',120,32,18);
const compact=host('compact','123.456',90,16);
const long=host('long','A very long translated operator status',90,28);
const hidden=host('hidden','Hidden control becomes visible',150,28);hidden.hidden=true;
const input=host('input','',160,30);input.input={value:'123.45',placeholder:'',clientWidth:156,clientHeight:28,host:input,getClientRects:()=>[{}]};
function computed(e) {
    const h=e.host||e;const size=Number(h.style.getPropertyValue('--hmi-font-size')||h.max);
    return {paddingLeft:'0',paddingRight:'0',paddingTop:'0',paddingBottom:'0',fontSize:size+'px',fontWeight:'400',fontStyle:'normal',fontFamily:'Arial',letterSpacing:'0',lineHeight:size*1.2+'px',
        getPropertyValue:k=>k==='--hmi-font-min'?'12':k==='--hmi-text-size'?String(h.max):''};
}
let canvasFont='14px Arial';
const context2d={set font(v){canvasFont=v;},measureText:text=>({width:text.length*parseFloat(canvasFont.match(/([\d.]+)px/)[1])*0.55})};
const document={readyState:'complete',documentElement:{nodeType:1,matches:()=>false,querySelectorAll:()=>all.filter(h=>h.isConnected)},
    createElement:()=>({getContext:()=>context2d}),createTreeWalker:h=>{let done=false;return {nextNode:()=>done?null:(done=true,h.text)};},
    createRange:()=>{let node;return {selectNodeContents:n=>node=n,getBoundingClientRect:()=>{const size=parseFloat(computed(node.host).fontSize);return {left:0,top:0,right:node.nodeValue.length*size*0.55,bottom:size*1.2};}};},
    addEventListener:()=>{},removeEventListener:()=>{}};
const window={document,innerWidth:1280,NodeFilter:{SHOW_TEXT:4},getComputedStyle:computed,
    requestAnimationFrame:fn=>{frames.set(++frameId,fn);return frameId;},cancelAnimationFrame:id=>frames.delete(id),
    setInterval:fn=>{interval=fn;return 1;},clearInterval:()=>{},addEventListener:()=>{},removeEventListener:()=>{},
    ResizeObserver:class {constructor(fn){resize=fn;}observe(){}unobserve(){}disconnect(){}},
    MutationObserver:class {constructor(fn){mutation=fn;}observe(){}disconnect(){}}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../Scripts/ResponsiveText.js'),'utf8'),{window,document,Map,Set,isFinite});
function flush(){const work=[...frames.values()];frames.clear();work.forEach(fn=>fn());}
const size=h=>Number(h.style.getPropertyValue('--hmi-font-size'));
flush();assert.equal(size(label),14);assert(size(title)>=12&&size(title)<18);assert(size(compact)>=12);assert.equal(size(long),12);assert.equal(long.getAttribute('data-hmi-text-overflow'),'true');assert.match(long.title,/translated/);assert.equal(size(hidden),0);
assert.equal(size(shrinkwrap),16);assert.notEqual(shrinkwrap.getAttribute('data-hmi-text-overflow'),'true');
title.clientWidth=400;resize([{target:title}]);flush();assert.equal(size(title),18);
window.innerWidth=800;window.HmiResponsiveText.refresh();flush();assert(size(label)>=12&&size(label)<14);
label.text.nodeValue='A dynamically updated long state name';mutation([{type:'characterData',target:label.text}]);flush();assert(size(label)<14);
input.input.value='12345678901234567890123456789';interval();flush();assert.equal(size(input),12);
hidden.hidden=false;resize([{target:hidden}]);flush();assert(size(hidden)>=12);
// Own font updates must never enqueue another fitting frame.
mutation([{type:'attributes',attributeName:'style',target:title,oldValue:'--hmi-font-size:12;'}]);assert.equal(frames.size,0);
long.title='Author tooltip';window.HmiResponsiveText.stop();assert.equal(long.title,'Author tooltip');assert.equal(size(label),0);window.HmiResponsiveText.start();flush();assert(size(label)>=12);
assert.equal(frames.size,0);
console.log('PASS: bounded shrink/restore, screen resize, small row, dynamic text/input, hidden controls, self-mutation suppression and restart (stubbed geometry)');
