/**
 * The styles and the one script of the report page. Both travel inside the
 * file, which must open with no connection and load nothing.
 *
 * The page works without the script (every passage is a link to its entry in
 * a list); the script adds the panel of a passage's details and the search.
 * It only ever reads the page's own text, and puts it back as text.
 */

export const PAGE_CSS = `
:root{color-scheme:light dark;--bg:#fff;--fg:#1d2127;--muted:#5b6270;--line:#d8dce3;--card:#f5f6f8;--accent:#1c5fb8;--mark:rgba(255,196,0,.22);--on:rgba(28,95,184,.30)}
@media (prefers-color-scheme:dark){:root{--bg:#16181c;--fg:#e8eaee;--muted:#a2a9b6;--line:#343a44;--card:#1f2228;--accent:#85b6ff;--mark:rgba(255,196,0,.18);--on:rgba(133,182,255,.36)}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:var(--accent)}
.skip{position:absolute;inset-inline-start:-999px}
.skip:focus{position:static;display:inline-block;padding:8px}
.wrap{max-width:1180px;margin:0 auto;padding:16px;display:grid;grid-template-columns:220px minmax(0,1fr);gap:28px}
header{grid-column:1/-1;border-bottom:1px solid var(--line)}
h1{font-size:1.5rem;margin:8px 0 4px}
h2{font-size:1.2rem;border-bottom:1px solid var(--line);padding-bottom:4px;margin-top:32px}
h3{font-size:1.05rem;margin:24px 0 4px}
h4{font-size:.95rem;margin:16px 0 2px}
.muted,.count,.by,.meta,.q{color:var(--muted);font-size:.86rem}
.notes{padding-inline-start:18px;margin:8px 0}
nav{position:sticky;top:8px;align-self:start;max-height:calc(100vh - 16px);overflow:auto;font-size:.9rem}
nav ul{list-style:none;padding-inline-start:0;margin:0}
nav ul ul{padding-inline-start:12px}
.tree,.tree ul{list-style:none;padding-inline-start:0}
.tree ul{padding-inline-start:18px;border-inline-start:1px solid var(--line)}
.tree li{margin:8px 0}
.tree p{margin:2px 0}
.sw{display:inline-block;width:11px;height:11px;border-radius:3px;margin-inline-end:6px}
.doc,.b{content-visibility:auto;contain-intrinsic-size:auto 300px}
.b{margin:10px 0}
.t{white-space:pre-wrap;overflow-wrap:anywhere;line-height:2;unicode-bidi:plaintext}
.excerpts .t{border-inline-start:3px solid var(--line);padding-inline-start:12px}
.h{background:var(--mark);cursor:pointer;padding-bottom:4px;-webkit-box-decoration-break:clone;box-decoration-break:clone;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.h.d2{filter:saturate(1.6);background:color-mix(in srgb,var(--mark),#e08a00 18%)}
.h.d3{background:color-mix(in srgb,var(--mark),#e06a00 34%)}
.h.on{background:var(--on)}
.n{font-size:.7rem;vertical-align:super;line-height:0;margin-inline:1px 3px;text-decoration:none}
.n::before{content:attr(data-n)}
.pl ol{padding-inline-start:36px}
.pl li{margin:10px 0}
.pl li p{margin:2px 0}
blockquote{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.memo{background:var(--card);border:1px solid var(--line);border-radius:6px;padding:6px 10px;margin:6px 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:.9rem}
summary{cursor:pointer}
table{border-collapse:collapse;width:100%;font-size:.88rem;display:block;overflow-x:auto}
th,td{border:1px solid var(--line);padding:5px 8px;text-align:start;vertical-align:top}
.timeline{list-style:none;padding:0}
.timeline li{border-bottom:1px solid var(--line);padding:6px 0;content-visibility:auto;contain-intrinsic-size:auto 44px}
#search input{width:100%;max-width:420px;padding:6px 8px;font:inherit;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:6px}
#results{max-height:260px;overflow:auto;margin:6px 0}
button{font:inherit;cursor:pointer;background:var(--card);color:var(--fg);border:1px solid var(--line);border-radius:6px;padding:4px 10px}
#results button{display:block;width:100%;text-align:start;margin:3px 0}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
#detail{position:fixed;inset-inline-end:12px;bottom:12px;width:min(380px,calc(100vw - 24px));max-height:60vh;overflow:auto;background:var(--bg);border:1px solid var(--line);border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.3);padding:10px 14px}
#detail-body>div{border-top:1px solid var(--line);margin-top:8px;padding-top:8px}
#detail-body>div p{margin:3px 0}
[hidden]{display:none!important}
@media (max-width:760px){.wrap{display:block}nav{position:static;max-height:none}}
@media print{body{font-size:11pt}.wrap{display:block;max-width:none;padding:0}nav,#search,#detail,.skip{display:none!important}.doc,.b,.timeline li{content-visibility:visible}.h{text-decoration:underline}a{color:inherit}h2,h3,h4{break-after:avoid}}
`

export const PAGE_SCRIPT = `
(()=>{
const d=document,all=(s,e)=>[...(e||d).querySelectorAll(s)];
const panel=d.getElementById('detail'),body=d.getElementById('detail-body');
let back=null,marks=null,lit=[];
const marked=id=>{if(!marks){marks=new Map();for(const e of all('.h'))for(const p of e.dataset.p.split(' '))(marks.get(p)||marks.set(p,[]).get(p)).push(e)}return marks.get(id)||[]};
function show(ids,from){
  body.textContent='';
  lit.forEach(e=>e.classList.remove('on'));lit=[];
  for(const id of ids){
    const entry=d.getElementById(id);if(!entry)continue;
    const box=d.createElement('div');
    box.append(...entry.cloneNode(true).childNodes);
    all('[id]',box).forEach(e=>e.removeAttribute('id'));
    body.append(box);
    for(const e of marked(id)){e.classList.add('on');lit.push(e)}
  }
  panel.hidden=false;
  if(from){back=from;body.focus({preventScroll:true})}
}
function close(){panel.hidden=true;lit.forEach(e=>e.classList.remove('on'));lit=[];if(back&&back.isConnected)back.focus({preventScroll:true});back=null}
function open(el){for(let p=el;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true}
// What is off screen is only laid out when reached, so a place far down is
// first an estimate: lay out what holds the target, go, and go again while
// it has not stayed in view.
function jump(el,block){
  for(let p=el;p;p=p.parentElement)if(p.matches('.doc,.b'))p.style.contentVisibility='visible';
  let n=0,last=NaN;
  const go=()=>{
    const now=el.getBoundingClientRect().top;
    if(n>1&&now>=0&&now<innerHeight&&Math.abs(now-last)<2)return;
    el.scrollIntoView({block});last=el.getBoundingClientRect().top;
    if(++n<8)setTimeout(go,80);
  };
  go();
}
window.addEventListener('hashchange',()=>{const el=d.getElementById(location.hash.slice(1));if(el)jump(el,'start')});
d.addEventListener('click',e=>{
  const t=e.target.closest?e.target:e.target.parentElement;
  if(t.closest('#close'))return close();
  const go=t.closest('a[data-go]');
  if(go){
    const id=go.dataset.go,at=d.getElementById('s-'+id)||d.getElementById(id);
    if(!at)return;
    e.preventDefault();open(at);jump(at,'center');show([id],go);return;
  }
  const n=t.closest('a.n');
  if(n){e.preventDefault();return show([n.getAttribute('href').slice(1)],n)}
  const h=t.closest('.h');
  if(h&&!String(window.getSelection()))show(h.dataset.p.split(' '));
});
d.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden)close()});
window.addEventListener('beforeprint',()=>all('details').forEach(e=>e.open=true));
const search=d.getElementById('search'),q=d.getElementById('q'),found=d.getElementById('found'),results=d.getElementById('results');
search.hidden=false;
const fold=s=>s.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase();
let index=null,timer=0;
function places(raw,folded){
  if(folded.length===raw.length)return null;
  const at=[];let i=0;
  for(const c of raw){for(let k=fold(c).length;k>0;k--)at.push(i);i+=c.length}
  at.push(i);return at;
}
function select(el,from,to){
  const walker=d.createTreeWalker(el,4),range=d.createRange();
  let seen=0,started=false,node;
  while((node=walker.nextNode())){
    const end=seen+node.length;
    if(!started&&from<end){range.setStart(node,from-seen);started=true}
    if(started&&to<=end){range.setEnd(node,to-seen);break}
    seen=end;
  }
  if(!started)return;
  jump(range.startContainer.parentElement,'center');
  const s=window.getSelection();s.removeAllRanges();s.addRange(range);
}
function run(){
  results.textContent='';found.textContent='';
  const term=fold(q.value.trim());
  if(term.length<2)return;
  index=index||all('.t').map(el=>{const raw=el.textContent,folded=fold(raw);return{el,raw,folded,at:places(raw,folded),name:el.closest('article').querySelector('h3').textContent}});
  let count=0;
  for(const x of index){
    for(let i=x.folded.indexOf(term);i>=0;i=x.folded.indexOf(term,i+term.length)){
      if(++count>100)break;
      const from=x.at?x.at[i]:i,to=x.at?x.at[i+term.length]:i+term.length;
      const item=d.createElement('li'),b=d.createElement('button');
      b.type='button';
      b.textContent=x.name+': …'+x.raw.slice(Math.max(0,from-40),to+40)+'…';
      b.addEventListener('click',()=>select(x.el,from,to));
      item.append(b);results.append(item);
    }
    if(count>100)break;
  }
  found.textContent=count===0?search.dataset.none:count>100?search.dataset.more:search.dataset.some.replace('#',count);
}
q.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(run,250)});
})();
`
