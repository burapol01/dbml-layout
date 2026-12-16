// R46 regression: run the red-team scripts and assert the fixed findings (RT-01,02,03,05,10).
// Usage: node check-r46.cjs   (RT_HARNESS=file:///…/index.html to point at another build)
const {execFileSync}=require('child_process'); const assert=require('assert'); const path=require('path');
const run=n=>{const t=execFileSync(process.execPath,[path.join(__dirname,n)],{env:process.env,maxBuffer:64<<20}).toString();return JSON.parse(t.slice(t.indexOf('{')));};
const fails=[]; const check=(id,ok,info)=>{console.log(`${ok?'PASS':'FAIL'} ${id} ${JSON.stringify(info)}`); if(!ok) fails.push(id);};
const t10=run('t10-pan-reclip.cjs');
for(const k of Object.keys(t10)) if(t10[k].worstMissingOnScreen!==undefined) check('RT-01 '+k, t10[k].worstMissingOnScreen===0 && t10[k].at100.withDots===Math.min(16,t10[k].at100.onScreen), {worst:t10[k].worstMissingOnScreen,at100:t10[k].at100});
const t8=run('t8-leak.cjs'); const r0=t8.rows[0], r40=t8.rows.find(r=>r.n===40);
check('RT-02', r40.listeners<=r0.listeners*1.05 && r40.nodes<=r0.nodes*1.05, {n0:[r0.listeners,r0.nodes],n40:[r40.listeners,r40.nodes]});
const t4=run('t4-beautiful.cjs');
check('RT-03', t4.undo.posExact && t4.undo.heightsSame && t4.undo.overlaps===0, t4.undo);
const t2=run('t2-camera.cjs');
check('RT-05', t2.fit.edgeMut===0, {fit:t2.fit.edgeMut});
const t7=run('t7-misc.cjs');
check('RT-10', ['small:empty','small:one'].every(k=>!t7[k].undoVisible && /at least two/.test(t7[k].beautifulNotice)), {empty:t7['small:empty'].beautifulNotice,one:t7['small:one'].beautifulNotice});
const errs=[]; const walk=o=>{if(o&&typeof o==='object'){for(const [k,v] of Object.entries(o)){if(/errs$/i.test(k)&&Array.isArray(v))errs.push(...v); else walk(v);}}};
[t10,t8,t4,t2,t7].forEach(walk);
check('no page/console errors', errs.length===0, {count:errs.length,first:errs.slice(0,3)});
if(fails.length){console.error('FAILED',fails);process.exit(1);} console.log('check-r46 ok');
