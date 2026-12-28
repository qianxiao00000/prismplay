import React from 'react';
import {Clock,Sliders,Volume2,Subtitles,Pause,Play,RotateCcw,RotateCw} from 'lucide-react';

export function Transport({playing,toggle,step}:{playing:boolean;toggle:()=>void;step:(n:number)=>void}){
  const label=playing?'暂停':'播放';
  return <div className="shared-transport">
    <button aria-label="后退 5 秒" title="后退 5 秒 (←)" onClick={()=>step(-5)}><RotateCcw size={16}/>5</button>
    <button className="main-play" title={label+' (Space)'} aria-label={label} onClick={toggle}>
      {playing?<Pause size={17} fill="currentColor"/>:<Play size={17} fill="currentColor"/>}
    </button>
    <button aria-label="前进 5 秒" title="前进 5 秒 (→)" onClick={()=>step(5)}>5<RotateCw size={16}/></button>
  </div>;
}

export function BufferRanges({ranges,duration}:{ranges:{start:number;end:number}[];duration:number}){
  if(!(duration>0))return null;
  return <>{ranges.map(({start,end},i)=>{
    const left=Math.max(0,start),right=Math.min(duration,end);
    return right>left && <div key={i} className="absolute inset-y-0 bg-white/35 rounded-full pointer-events-none"
      style={{left:100*left/duration+'%',width:100*(right-left)/duration+'%'}}/>;
  })}</>;
}

const tabs=[
  {id:'subtitle',label:'字幕',icon:Subtitles},
  {id:'video',label:'画面',icon:Sliders},
  {id:'audio',label:'音轨',icon:Volume2},
  {id:'timer',label:'跳过/定时',icon:Clock}
] as const;
type Section=typeof tabs[number]['id'];
export function PlaybackTabs({tab,select,timer=false}:{tab:Section;select:(id:Section)=>void;timer?:boolean}){
  return <div className="flex items-center gap-1" role="group" aria-label="播放设置">
    {tabs.filter(t=>timer||t.id!=='timer').map(({id,label,icon:Icon})=>
      <button key={id} onClick={()=>select(id)} aria-pressed={tab===id}
        className="px-2 py-1 rounded-lg flex items-center gap-1 text-zinc-400 hover:bg-white/10 aria-pressed:bg-sky-500/20 aria-pressed:text-sky-300">
        <Icon size={14}/>{label}
      </button>)}
  </div>;
}
