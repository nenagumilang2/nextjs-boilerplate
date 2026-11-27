const NAMES=["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"];
const TUNINGS={std:[40,45,50,55,59,64],dropd:[38,45,50,55,59,64],half:[39,44,49,54,58,63],
full:[38,43,48,53,57,62],dropc:[36,43,48,53,57,62],dadgad:[38,45,50,55,57,62],dbldrop:[38,45,50,55,59,62],
openg:[38,43,50,55,59,62],opend:[38,45,50,54,57,62],opene:[40,47,52,56,59,64],opena:[40,45,52,57,61,64],openc:[36,43,48,55,60,64]};
const hzOf=m=>440*Math.pow(2,(m-69)/12);
const $=id=>document.getElementById(id);
const nm=m=>NAMES[m%12];
let midis=TUNINGS.std,target=null,ctx=null,analyser=null,stream=null,buf=null;
let ang=0,vel=0,tgtAng=0,lastT=0,lastDet=0,lastHit=0;
let votes=[],hist=[],curIdx=null,curCents=0,inSince=0;
const done=new Set();
let pts=[];const WIN=8000;

(function(){let s="";for(let c=-50;c<=50;c+=10){const a=(c/50)*60*Math.PI/180,r1=c%50===0||c===0?112:120,r2=130;
s+=`<line x1="${170+Math.sin(a)*r1}" y1="${160-Math.cos(a)*r1}" x2="${170+Math.sin(a)*r2}" y2="${160-Math.cos(a)*r2}"/>`;}
$("ticks").innerHTML=s;})();

function setState(s){if(document.body.dataset.s!==s)document.body.dataset.s=s;}

function buildHead(){
  const order=[[2,1,0],[3,4,5]];
  $("head").innerHTML="";
  order.forEach((idxs,ci)=>{
    const col=document.createElement("div");col.className="col"+(ci?" r":"");
    idxs.forEach(i=>{
      const b=document.createElement("button");b.className="peg";b.dataset.i=i;
      b.setAttribute("aria-pressed",target===i);
      if(done.has(i))b.classList.add("done");
      if(curIdx===i&&target===null)b.classList.add("cur");
      b.innerHTML=`<b>${nm(midis[i])}</b><span>senar ${6-i}<br>${hzOf(midis[i]).toFixed(1)} Hz</span>`;
      b.onclick=()=>pick(i);col.appendChild(b);
    });
    $("head").appendChild(col);
  });
}
function resetTrack(){votes=[];hist=[];curIdx=null;inSince=0;}
function pick(i){
  if(target===i){target=null;}else{target=i;playTone(hzOf(midis[i]));}
  resetTrack();buildHead();
}
$("tuning").onchange=e=>{midis=TUNINGS[e.target.value];target=null;done.clear();resetTrack();buildHead();renderChords();};

function playTone(f){
  const ac=ctx||(ctx=new (window.AudioContext||window.webkitAudioContext)());
  if(ac.state==="suspended")ac.resume();
  const t=ac.currentTime,g=ac.createGain();
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.35,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+2.6);
  g.connect(ac.destination);
  [[1,1],[2,.25],[3,.08]].forEach(([k,v])=>{const o=ac.createOscillator(),h=ac.createGain();
    o.type="triangle";o.frequency.value=f*k;h.gain.value=v;o.connect(h);h.connect(g);o.start(t);o.stop(t+2.7);});
}

// Deteksi nada: McLeod Pitch Method (NSDF) + interpolasi parabola
function detect(x,sr){
  const N=3072;
  let sq=0;for(let i=0;i<N;i++)sq+=x[i]*x[i];
  if(Math.sqrt(sq/N)<0.008)return -1;
  const minL=Math.floor(sr/450),maxL=Math.min(Math.floor(sr/58),x.length-N-2);
  const n=new Float32Array(maxL+2);
  let tail=0;for(let i=0;i<N;i++)tail+=x[i+minL]*x[i+minL];
  for(let l=minL;l<=maxL+1;l++){
    let r=0;for(let i=0;i<N;i++)r+=x[i]*x[i+l];
    n[l]=2*r/(sq+tail+1e-9);
    tail+=x[N+l]*x[N+l]-x[l]*x[l];
  }
  const peaks=[];let l=minL;
  while(l<maxL&&n[l]>0)l++;
  while(l<maxL){
    while(l<maxL&&n[l]<=0)l++;
    let p=0;
    while(l<maxL&&n[l]>0){if(!p||n[l]>n[p])p=l;l++;}
    if(p)peaks.push(p);
  }
  if(!peaks.length)return -1;
  let top=0;peaks.forEach(p=>{if(n[p]>top)top=n[p];});
  if(top<0.55)return -1;
  const p=peaks.find(p=>n[p]>=0.9*top);
  if(p<=minL||p>=maxL)return -1;
  const a=n[p-1],b=n[p],c=n[p+1],d=a-2*b+c;
  return sr/(p+(d?0.5*(a-c)/d:0));
}

// selisih (dalam semitone) terhadap senar i, memperhitungkan salah oktaf
function deltaFor(i,m){
  let best=null;
  for(const s of [0,-12,12]){const d=m-(midis[i]+s),cost=Math.abs(d)+(s?0.4:0);
    if(!best||cost<best.cost)best={cost,d};}
  return best;
}
function nearest(m){
  let bi=0,bc=1e9;
  for(let i=0;i<6;i++){const c=deltaFor(i,m).cost;if(c<bc){bc=c;bi=i;}}
  return bi;
}

function process(t){
  analyser.getFloatTimeDomainData(buf);
  const f=detect(buf,ctx.sampleRate);
  if(f<0)return;
  lastHit=t;
  const m=69+12*Math.log2(f/440);
  let idx;
  if(target!==null)idx=target;
  else{
    // pemungutan suara 6 bingkai terakhir agar senar tidak loncat-loncat
    votes.push(nearest(m));if(votes.length>6)votes.shift();
    const cnt={};votes.forEach(v=>cnt[v]=(cnt[v]||0)+1);
    const mode=+Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0][0];
    if(curIdx===null||(mode!==curIdx&&cnt[mode]>=4)){if(curIdx!==null)hist=[];curIdx=mode;buildHead();}
    idx=curIdx;
  }
  if(target!==null&&curIdx!==target){curIdx=target;}
  let c=deltaFor(idx,m).d*100;
  c=Math.max(-100,Math.min(100,c));
  hist.push(c);if(hist.length>5)hist.shift();
  const med=[...hist].sort((a,b)=>a-b)[hist.length>>1];
  curCents=hist.length===1?med:curCents*0.5+med*0.5;
  pts.push({t,c:curCents});while(pts.length&&t-pts[0].t>WIN)pts.shift();
  show(idx,f,curCents,t);
}

function show(idx,f,c,t){
  tgtAng=Math.max(-50,Math.min(50,c))/50*60;
  $("note").innerHTML=nm(midis[idx])+`<small>senar ${6-idx}</small>`;
  $("hz").textContent=`${f.toFixed(1)} Hz · target ${hzOf(midis[idx]).toFixed(1)} Hz`;
  const v=$("verdict");
  if(Math.abs(c)<=5){
    setState("ok");v.textContent="Pas ✓";v.style.color="var(--ok)";$("note").style.color="var(--ok)";
    if(!inSince)inSince=t;
    if(t-inSince>600&&!done.has(idx)){done.add(idx);buildHead();}
  }else{
    inSince=0;$("note").style.color="";
    if(c<0){setState("low");v.textContent=`Terlalu rendah: kencangkan senar (${Math.round(-c)} sen)`;v.style.color="var(--flat)";}
    else{setState("high");v.textContent=`Terlalu tinggi: kendurkan senar (${Math.round(c)} sen)`;v.style.color="var(--sharp)";}
  }
}

function idle(){
  setState("idle");tgtAng=0;resetTrack();pts=[];
  $("note").textContent="–";$("note").style.color="";$("hz").innerHTML="&nbsp;";
  $("verdict").textContent=analyser?"Petik satu senar…":"Tekan “Mulai” untuk mengaktifkan mikrofon";
  $("verdict").style.color="";buildHead();
}

function drawTrace(t){
  const cv=$("trace"),dpr=window.devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight;
  if(!w)return;
  if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);}
  const g=cv.getContext("2d"),cs=getComputedStyle(document.documentElement),col=n=>cs.getPropertyValue(n).trim();
  g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
  const Y=c=>h/2-(Math.max(-50,Math.min(50,c))/50)*(h/2-6);
  g.globalAlpha=.2;g.fillStyle=col("--ok");g.fillRect(0,Y(5),w,Y(-5)-Y(5));g.globalAlpha=1;
  g.strokeStyle=col("--line");g.lineWidth=1;
  [-50,-25,0,25,50].forEach(c=>{g.beginPath();g.moveTo(0,Y(c));g.lineTo(w,Y(c));g.stroke();});
  g.font="600 11px system-ui,sans-serif";
  g.fillStyle=col("--sharp");g.fillText("▲ tinggi",6,14);
  g.fillStyle=col("--flat");g.fillText("▼ rendah",6,h-6);
  // saat senyap, grafik berhenti bergeser supaya posisi terakhir tetap terlihat
  const live=analyser&&t-lastHit<=700,now=live?t:(lastHit||t);
  g.lineWidth=3;g.lineCap="round";
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i];if(b.t-a.t>200)continue;
    const xa=w-(now-a.t)/WIN*w,xb=w-(now-b.t)/WIN*w;if(xb<0)continue;
    g.strokeStyle=b.c<-5?col("--flat"):b.c>5?col("--sharp"):col("--ok");
    g.beginPath();g.moveTo(xa,Y(a.c));g.lineTo(xb,Y(b.c));g.stroke();
  }
}
function frame(t){
  requestAnimationFrame(frame);
  const dt=Math.min(.05,(t-lastT)/1000||.016);lastT=t;
  if(analyser&&t-lastDet>=33){lastDet=t;process(t);}
  const silent=!analyser||t-lastHit>700;
  if(analyser&&lastHit&&t-lastHit>8000&&document.body.dataset.s!=="idle")idle();
  // jarum: pegas teredam agar gerakannya halus naik-turun
  const k=90,cdamp=2*Math.sqrt(k)*0.9;
  vel+=(k*(tgtAng-ang)-cdamp*vel)*dt;ang+=vel*dt;
  const nd=$("needle");drawTrace(t);
  nd.style.transform=`rotate(${ang.toFixed(2)}deg)`;
  nd.style.opacity=!analyser?".35":silent?".6":"1";
}

async function start(){
  $("err").textContent="";
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  }catch(e){
    $("err").textContent="Mikrofon tidak bisa diakses. Izinkan akses mikrofon di browser, lalu coba lagi.";return;
  }
  ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();
  if(ctx.state==="suspended")await ctx.resume();
  const an=ctx.createAnalyser();an.fftSize=8192;an.smoothingTimeConstant=0;
  ctx.createMediaStreamSource(stream).connect(an);
  buf=new Float32Array(an.fftSize);analyser=an;lastHit=0;
  $("mic").textContent="Berhenti";$("mic").classList.add("on");
  idle();
}
function stop(){
  if(stream)stream.getTracks().forEach(t=>t.stop());
  stream=null;analyser=null;
  $("mic").textContent="Mulai";$("mic").classList.remove("on");
  idle();
}
$("mic").onclick=()=>stream?stop():start();

// ===== Pustaka chord =====
const CT=[
{k:"maj",l:"Mayor",s:"",iv:[0,4,7]},{k:"m",l:"Minor",s:"m",iv:[0,3,7]},{k:"7",l:"Dominan 7",s:"7",iv:[0,4,7,10]},
{k:"maj7",l:"Mayor 7",s:"maj7",iv:[0,4,7,11]},{k:"m7",l:"Minor 7",s:"m7",iv:[0,3,7,10]},
{k:"sus2",l:"Sus2",s:"sus2",iv:[0,2,7]},{k:"sus4",l:"Sus4",s:"sus4",iv:[0,5,7]},
{k:"add9",l:"Add9",s:"add9",iv:[0,2,4,7]},{k:"6",l:"Mayor 6",s:"6",iv:[0,4,7,9]},{k:"9",l:"Dominan 9",s:"9",iv:[0,2,4,7,10]},
{k:"dim",l:"Diminished",s:"dim",iv:[0,3,6]},{k:"dim7",l:"Diminished 7",s:"dim7",iv:[0,3,6,9]},
{k:"m7b5",l:"Half-diminished",s:"m7♭5",iv:[0,3,6,10]},{k:"aug",l:"Augmented",s:"aug",iv:[0,4,8]},{k:"5",l:"Power chord",s:"5",iv:[0,7]}];
let cRoot=0,cType="maj";

// cari bentuk chord yang mudah dimainkan untuk stem yang sedang dipilih
function voicings(r,iv){
  const S=iv.map(x=>(r+x)%12),req=new Set(S);
  if(iv.length>=4)req.delete((r+7)%12);
  const minS=iv.length<=2?3:4,seen=new Map();
  function check(v){
    const so=[];v.forEach((f,i)=>{if(f>=0)so.push(i);});
    if(so.length<minS||so[so.length-1]-so[0]+1!==so.length)return;
    if((midis[so[0]]+v[so[0]])%12!==r)return;
    const pcs=new Set(so.map(i=>(midis[i]+v[i])%12));
    for(const p of req)if(!pcs.has(p))return;
    const fr=v.filter(f=>f>0);let pos=0,fingers=0;
    if(fr.length){
      const mn=Math.min(...fr),mx=Math.max(...fr);if(mx-mn>3)return;
      const at=[];v.forEach((f,i)=>{if(f===mn)at.push(i);});
      if(at.length>1)for(let j=at[0]+1;j<at[at.length-1];j++)if(v[j]===0)return;
      fingers=fr.length-at.length+1;pos=mn;if(fingers>4)return;
    }
    const key=v.join();
    if(!seen.has(key))seen.set(key,{v:v.slice(),pos,sc:(6-so.length)*10+fingers});
  }
  for(let b=0;b<=12;b++){
    const lo=b,hi=b?b+3:4,cand=[];
    for(let i=0;i<6;i++){
      const c=[-1];
      for(let f=lo;f<=hi;f++){if(b&&!f)continue;if(S.includes((midis[i]+f)%12))c.push(f);}
      cand.push(c);
    }
    const cur=[];
    (function rec(i){if(i===6){check(cur);return;}for(const f of cand[i]){cur[i]=f;rec(i+1);}})(0);
  }
  const best=new Map();
  for(const o of seen.values()){const q=best.get(o.pos);if(!q||o.sc<q.sc)best.set(o.pos,o);}
  const arr=[...best.values()].sort((a,b)=>a.pos-b.pos),out=[];let last=-9;
  for(const o of arr){if(!out.length||o.pos-last>=2){out.push(o);last=o.pos;}if(out.length>=6)break;}
  return out;
}

function diagram(v){
  const fr=v.filter(f=>f>0),mx=fr.length?Math.max(...fr):1,mn=fr.length?Math.min(...fr):1;
  const base=mx<=4?1:mn,X=i=>26+i*14,Y=k=>34+k*20;
  let s=`<svg viewBox="0 0 112 140" width="112" height="140" aria-hidden="true">`;
  for(let k=0;k<=4;k++)s+=`<line x1="${X(0)}" x2="${X(5)}" y1="${Y(k)}" y2="${Y(k)}" stroke="var(--mute)" stroke-width="${k===0&&base===1?4:1}"/>`;
  for(let i=0;i<6;i++)s+=`<line x1="${X(i)}" x2="${X(i)}" y1="${Y(0)}" y2="${Y(4)}" stroke="var(--mute)" stroke-width="1.2"/>`;
  if(base>1)s+=`<text x="1" y="${Y(0)+14}" font-size="11" fill="var(--mute)">${base}fr</text>`;
  const at=[];v.forEach((f,i)=>{if(f>0&&f===mn)at.push(i);});
  if(at.length>1)s+=`<rect x="${X(at[0])-6}" y="${Y(mn-base)+4}" width="${X(at[at.length-1])-X(at[0])+12}" height="12" rx="6" fill="currentColor"/>`;
  v.forEach((f,i)=>{
    if(f<0)s+=`<text x="${X(i)}" y="26" font-size="13" text-anchor="middle" fill="var(--mute)">×</text>`;
    else if(f===0)s+=`<circle cx="${X(i)}" cy="22" r="4" fill="none" stroke="currentColor" stroke-width="1.5"/>`;
    else s+=`<circle cx="${X(i)}" cy="${Y(f-base)+10}" r="6" fill="currentColor"/>`;
    if(f>=0)s+=`<text x="${X(i)}" y="134" font-size="10" text-anchor="middle" fill="var(--mute)">${nm(midis[i]+f)}</text>`;
  });
  return s+"</svg>";
}

function strum(v){
  const ac=ctx||(ctx=new (window.AudioContext||window.webkitAudioContext)());
  if(ac.state==="suspended")ac.resume();
  let k=0;
  v.forEach((f,i)=>{
    if(f<0)return;
    const t=ac.currentTime+k++*0.055,fq=hzOf(midis[i]+f),g=ac.createGain();
    g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.16,t+.01);g.gain.exponentialRampToValueAtTime(.001,t+1.8);
    g.connect(ac.destination);
    [[1,1],[2,.3]].forEach(([m,a])=>{const o=ac.createOscillator(),h=ac.createGain();
      o.type="triangle";o.frequency.value=fq*m;h.gain.value=a;o.connect(h);h.connect(g);o.start(t);o.stop(t+1.9);});
  });
}

function renderChords(){
  const ct=CT.find(c=>c.k===cType),name=NAMES[cRoot]+ct.s;
  $("roots").innerHTML="";
  NAMES.forEach((n,i)=>{const b=document.createElement("button");b.textContent=n;
    b.setAttribute("aria-pressed",i===cRoot);b.onclick=()=>{cRoot=i;renderChords();};$("roots").appendChild(b);});
  $("chinfo").textContent=`${name}: ${ct.iv.map(x=>NAMES[(cRoot+x)%12]).join(" ")}. Bentuk dihitung sesuai stem yang dipilih. Ketuk kartu untuk mendengarnya.`;
  const list=voicings(cRoot,ct.iv),box=$("cards");box.innerHTML="";
  if(!list.length){box.textContent="Belum ada bentuk yang mudah dimainkan di stem ini. Coba stem lain.";return;}
  list.forEach(o=>{
    const b=document.createElement("button");b.className="cc";
    const open=o.v.some(f=>f===0);
    b.innerHTML=diagram(o.v)+`<small>${open?"Terbuka":"Fret "+o.pos}</small>`;
    b.setAttribute("aria-label",`${name}, ${open?"posisi terbuka":"posisi fret "+o.pos}`);
    b.onclick=()=>strum(o.v);box.appendChild(b);
  });
}
(function(){const sel=$("ctype");CT.forEach(c=>{const o=document.createElement("option");o.value=c.k;o.textContent=c.l;sel.appendChild(o);});
  sel.onchange=()=>{cType=sel.value;renderChords();};})();
renderChords();
buildHead();
requestAnimationFrame(frame);
