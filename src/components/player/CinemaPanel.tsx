import React,{useState} from 'react';
import type {CinemaStatus} from '@shared/types';
import {SlidersHorizontal, X} from 'lucide-react';
const send=(action:string)=>void window.prismApi?.cinema.control(action);
const sliders=[['brightness','亮度'],['contrast','对比度'],['saturation','饱和度'],['sharpen','锐化'],['volume','音量']] as const;
export function CinemaPanel({status:s,onPanel}:{status:CinemaStatus;onPanel?:(value:boolean)=>void}){
  const [open,setOpen]=useState(false);
  React.useEffect(()=>{onPanel?.(open);return ()=>onPanel?.(false)},[onPanel,open]);
  return <>
    <button onClick={()=>setOpen(!open)} className="rounded-lg hover:bg-white/10 px-3 py-2 text-sm flex items-center gap-2"><SlidersHorizontal size={16}/>画面与音轨</button>
    {open && <aside className="absolute right-0 bottom-full mb-3 w-[min(370px,92vw)] max-h-[60vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#0c111af7] p-5 shadow-2xl text-sm text-left">
      <header className="flex justify-between items-center mb-4"><strong>播放设置</strong><button aria-label="关闭" onClick={()=>setOpen(false)}><X size={18}/></button></header>
      <p className="text-sky-200">{s.video}</p>
      <p className="text-xs text-zinc-400 my-3 leading-6">{s.decoder} · {s.fps.toFixed(2)} fps {s.rife && <>→ {s.outputFps.toFixed(1)} fps · RIFE</>} · 丢帧 {s.drops}<br/>{(s.speed/1048576).toFixed(1)} MiB/s · {s.disk?'磁盘':'内存'}预读目标 {s.target} 秒</p>
      {(['audio','sub'] as const).map(type=><label className="flex gap-4 items-center mb-3" key={type}>{type==='audio'?'音轨':'字幕'}
        <select className="flex-1 min-w-0 p-2 bg-zinc-800 rounded-lg" value={s.tracks.find(t=>t.type===type&&t.selected)?.id||0}
          onChange={e=>send((type==='audio'?'aid:':'sid:')+e.target.value)}>
          <option value="0">关闭</option>{s.tracks.filter(t=>t.type===type).map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
        </select></label>)}
      {sliders.map(([key,label])=><label key={key} className="flex gap-3 items-center py-2">{label}
        <input className="flex-1 min-w-0 accent-sky-400" type="range" min={key==='volume'||key==='sharpen'?0:-100} max={key==='sharpen'?1:100}
          step={key==='sharpen'?0.05:1} key={s[key]} defaultValue={s[key]} onPointerUp={e=>send(key+':'+e.currentTarget.value)} onKeyUp={e=>send(key+':'+e.currentTarget.value)}/>
        <output className="text-right w-10 text-sky-200">{+s[key].toFixed(2)}</output></label>)}
      <button className="mt-3 text-sky-300" onClick={()=>sliders.slice(0,4).forEach(([key])=>send(key+':0'))}>还原画面</button>
    </aside>}
  </>
}

export function CinemaTimeline({status:s}:{status:CinemaStatus}){
  const [drag,setDrag]=useState<number|null>(null);
  const percent=Math.min(100,Math.max(0,100*s.time/s.duration));
  const commit=(value:string)=>{send('seek:'+value);setDrag(null)};
  return <div className="relative flex-1 h-1 rounded-full bg-white/15">
    {s.duration>0 && <>
      <div className="absolute inset-y-0 bg-white/35" style={{width:Math.min(100,100*(s.time+s.ahead)/s.duration)+'%'}}/>
      <div className="absolute inset-y-0 bg-sky-400" style={{width:(drag??percent)+'%'}}/>
      <input aria-label="原画播放位置" type="range" className="absolute z-10 w-full -top-2 h-5 opacity-0 cursor-pointer"
        min="0" max="100" step="0.1" value={drag??percent} onChange={e=>setDrag(+e.currentTarget.value)}
        onPointerUp={e=>commit(e.currentTarget.value)} onPointerCancel={()=>setDrag(null)}
        onKeyUp={e=>{if(drag!==null)commit(e.currentTarget.value)}} onBlur={()=>setDrag(null)}/>
      {drag!==null && <span className="absolute -top-8 -translate-x-1/2 bg-black/90 p-1 rounded" style={{left:drag+'%'}}>{formatDuration(s.duration*drag/100)}</span>}
    </>}
  </div>
}
import {formatDuration} from '@/utils/format';
