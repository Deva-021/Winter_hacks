"use client";
import {useEffect, useRef, useState} from "react";
import {ArrowRight, SkipForward, Volume2, VolumeX, RotateCcw} from "lucide-react";
import "./procession.css";

const chapters = ["The threshold", "The aisle", "The mandap"];
const duration = 12000;

function Crest(){
  return <svg width="52" height="52" viewBox="-32 -32 64 64" fill="none" stroke="currentColor" aria-hidden="true">
    {Array.from({length:12},(_,i)=><g key={i} transform={`rotate(${i*30})`}>
      <path d="M0 0 Q-10 -9 0 -26 Q10 -9 0 0 M0 -9 V-21"/>
      <circle cy="-29" r="1" fill="currentColor"/>
    </g>)}<circle r="6"/></svg>
}

// An original, quiet chime motif. Only starts on an explicit audio gesture.
function bells(){
  const ctx = new AudioContext();
  const mix = ctx.createGain();
  mix.gain.value=.085;
  mix.connect(ctx.destination);
  for (const [i, note] of [293.66,440,587.33,659.25,880,659.25,440,392,587.33,440,293.66].entries()){
    for(const ratio of [1,2.003,3.01]){
      const osc=ctx.createOscillator(), envelope=ctx.createGain();
      const at=ctx.currentTime+i*.92;
      osc.frequency.value=note*ratio;
      envelope.gain.setValueAtTime(0,at);
      envelope.gain.linearRampToValueAtTime(1/(ratio*ratio),at+.04);
      envelope.gain.exponentialRampToValueAtTime(.0001,at+3.2);
      osc.connect(envelope).connect(mix);
      osc.start(at);osc.stop(at+3.25);
    }
  }
  return ctx;
}

export default function Procession({children}:{children:React.ReactNode}){
  const [mode,setMode]=useState<"invite"|"film"|"home">("invite");
  const [sound,setSound]=useState(false);
  const [chapter,setChapter]=useState(0);
  const scene=useRef<HTMLDivElement>(null);
  const stage=useRef<HTMLElement>(null);
  const audio=useRef<AudioContext|null>(null);
  const scrub=useRef<HTMLInputElement>(null);
  const position=useRef<number|null>(null);
  const palace=useRef<HTMLDivElement>(null);
  const first=useRef(true);
  function finish(){
    setMode("home");
    try { sessionStorage.setItem("warmseat.entered","yes"); } catch {}
  }
  function play(){
    if(matchMedia("(prefers-reduced-motion: reduce)").matches){finish();return;}
    if(sound) startSound();
    position.current=null;
    setChapter(0);setMode("film");
  }
  function startSound(){
    try{audio.current=bells();}catch{setSound(false);}
  }
  useEffect(()=>{
    try{if(sessionStorage.getItem("warmseat.entered")) setMode("home");}catch{}
    if(!matchMedia("(prefers-reduced-motion: reduce)").matches)
      void import("./venue3d/procession").catch(()=>{});
  },[]);
  useEffect(()=>{
    if(mode==="home" && !first.current) document.querySelector<HTMLElement>(".reception a")?.focus({preventScroll:true});
    if(mode==="invite" && !first.current) stage.current?.querySelector<HTMLButtonElement>(".process-enter")?.focus();
    first.current=false;
    if(mode!=="film")return;
    stage.current?.querySelector<HTMLButtonElement>(".process-skip")?.focus({preventScroll:true});
    const start=performance.now();
    let frame=0, closed=false;
    let world: {draw:(progress:number)=>void;dispose:()=>void}|undefined;
    import("./venue3d/procession").then(({buildProcession})=>{
      if(!closed && scene.current)world=buildProcession(scene.current);
    }).catch(()=>{}); // The painted hall and CSS timeline also work without WebGL.
    function tick(now:number){
      const t=position.current ?? Math.min(1,(now-start)/duration);
      if(scrub.current) scrub.current.value=String(Math.round(t*1000));
      palace.current?.style.setProperty("--entrance-zoom",String(1+t*.7));
      setChapter(Math.min(2,Math.floor(3*t)));
      world?.draw(t);
      if(t>=1) finish(); else frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return ()=>{closed=true;cancelAnimationFrame(frame);world?.dispose();
      void audio.current?.close();audio.current=null;};
  },[mode]);
  if(mode==="home")return <>{children}<button className="process-replay" onClick={()=>setMode("invite")}><RotateCcw size={15}/> Replay entrance</button></>;
  const running=mode==="film";
  return <main className={"process "+mode} ref={stage} onWheel={e=>{if(running && e.deltaY){
    const current=position.current ?? Number(scrub.current?.value ?? 0)/1000;
    position.current=Math.max(0,Math.min(.99,current+Math.sign(e.deltaY)*.025));
  }}} onKeyDown={e=>{if(e.key==="Escape")finish();}}>
    <div ref={palace} className="process-palace" aria-hidden="true"/>
    <div className="process-model" ref={scene} aria-hidden="true"/>
    <div className="process-veil"/>
    <div className="process-flurry" aria-hidden="true">{Array.from({length:38},(_,i)=>
      <i key={i} style={{left:(i*37%101)+"%",animationDelay:-(i*7%13)+"s",animationDuration:(8+i%7)+"s"}}/>)}</div>
    <header><span><Crest/>WarmSeatAI</span>
      <button className="process-skip" onClick={finish}>Skip intro <SkipForward size={15}/></button></header>
    {!running ? <section>
      <p className="process-rule">A winter wedding in Kashmir</p>
      <h1>Shaadi<em>Seating Solver</em></h1>
      <button className="process-enter" onClick={play}>Enter the wedding <ArrowRight size={19}/></button>
    </section> : <section className="film-caption" aria-live="polite" key={chapter}>
      <p className="process-rule">0{chapter+1} / 03</p><h2>{chapters[chapter]}</h2>
    </section>}
    <footer>
      <button aria-pressed={sound} onClick={()=>{
        if(sound){void audio.current?.close();audio.current=null;}
        else if(running)startSound();
        setSound(!sound);
      }}>{sound?<Volume2 size={17}/>:<VolumeX size={17}/>} Sound {sound?"on":"off"}</button>
      {running?<div className="process-timeline"><input ref={scrub} type="range" aria-label="Explore the wedding entrance" min={0} max={1000} defaultValue={0} onChange={e=>{position.current=Number(e.target.value)/1000;}}/><button onClick={finish}>Open reception <ArrowRight size={15}/></button></div>:<span>Gulmarg &nbsp; / &nbsp; 12 sec</span>}
    </footer>
  </main>
}
