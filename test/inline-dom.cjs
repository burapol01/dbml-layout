// Narrow Obsidian DOM shims for the disk and write-guard tests.
// Visual geometry and pointer behavior are tested in Chrome, not here.
function install(Element, win) {
  function matches(el, selector) {
    return selector.split(',').some(s=>{
      const initial=s.trim();
      const cs=[...initial.matchAll(/\.([\w-]+)/g)].map(m=>m[1]);
      if(cs.some(c=>!el.classList.contains(c))) return false;
      const tag=initial.match(/^[\w-]+/);
      if(tag && el.tag!==tag[0]) return false;
      return !!(tag||cs.length);
    });
  }
  const p=Element.prototype;
  p.append=function(...children){
    for(const child of children) {
      if(child.parentElement) child.parentElement.children=child.parentElement.children.filter(c=>c!==child);
      child.parentElement=this;
      this.children.push(child);
    }
  };
  p.prepend=function(...children){this.append(...children);this.children.unshift(...this.children.splice(-children.length));};
  p.replaceChildren=function(...children){for(const child of this.children)child.parentElement=null;this.children=[];this.append(...children);};
  p.empty=function(){this.replaceChildren();};
  p.remove=function(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(c=>c!==this);this.parentElement=null;};
  p.removeChild=function(child){child.remove();return child;};
  p.getAttribute=function(k){return this[k]??null;};
  p.appendChild=function(child){this.append(child);return child;};
  p.insertBefore=function(child, before){if(!before)return this.append(child);child.parentElement=this;this.children.splice(this.children.indexOf(before),0,child);return child;};
  p.createEl=function(tag,{cls,text,attr}={}){
    const el=this.ownerDocument.createElement(tag);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    for(const [k,v] of Object.entries(attr??{}))el.setAttribute(k,v);
    this.append(el);return el;
  };
  p.createDiv=function(opts){return this.createEl('div',opts);};
  p.addClass=function(cls){this.classList.add(cls);};
  p.showModal=function(){this.open=true;this.setAttribute("open","");this.open=true;};
  p.close=function(){this.open=false;};
  p.setText=function(t){this.textContent=t;};
  p.querySelectorAll=function(s){return this.all().slice(1).filter(el=>matches(el,s));};
  p.querySelector=function(s){return this.querySelectorAll(s)[0]??null;};
  p.closest=function(s){return matches(this,s)?this:this.parentElement?.closest(s)??null;};
  p.toggleAttribute=function(k,v){if(v)this[k]='';else delete this[k];};
  p.getTotalLength=function(){return 100;};
  p.getPointAtLength=function(n){return {x:n,y:0};};
  p.getBoundingClientRect=function(){return {left:0,top:0,width:this.clientWidth,height:this.clientHeight};};
  p.releasePointerCapture=function(){};
  const get=(e)=>String(e.className??'').trim().split(/\s+/).filter(Boolean);
  Object.defineProperties(p,{
    classList:{configurable:true,get(){const e=this;return{
      contains:c=>get(e).includes(c),
      add:(...cs)=>{e.className=[...new Set([...get(e),...cs])].join(' ');},
      remove:(...cs)=>{e.className=get(e).filter(c=>!cs.includes(c)).join(' ');},
      toggle:(c,add=!get(e).includes(c))=>{if(add)e.classList.add(c);else e.classList.remove(c);}
    };}},
    childNodes:{configurable:true,get(){return this.children;}},
    lastChild:{configurable:true,get(){return this.children.at(-1)??null;}},
    firstChild:{configurable:true,get(){return this.children[0]??null;}},
    nextSibling:{configurable:true,get(){return this.parentElement?.children[this.parentElement.children.indexOf(this)+1]??null;}},
    offsetWidth:{configurable:true,get(){return 250;}}
  });
  win.requestAnimationFrame=()=>1;
  win.ResizeObserver=class{observe(){}disconnect(){}};
  const create=win.document?.createElement;
  if(create) {
    win.document.createElement=(...args)=>{
      const el=create(...args); el.style.setProperty=(k,v)=>{el.style[k]=v;}; return el;
    };
    win.document.createElementNS=(_,tag)=>win.document.createElement(tag);
  }
}
module.exports={install};
