import React,{useState} from 'react';
import type {CinemaStatus} from '@shared/types';
import {SlidersHorizontal, X} from 'lucide-react';
const send=(action:string)=>void window.prismApi?.cinema.control(action);
const sliders=[['brightness','亮度'],['contrast','对比度'],['saturation','饱和度'],['sharpen','锐化'],['volume','音量']] as const;
const syncControls=[
  ['audioDelay','audio-delay','音频延迟',-10,10,0.05,0,'秒'],
  ['subDelay','sub-delay','字幕延迟',-10,10,0.05,0,'秒'],
  ['subScale','sub-scale','字幕大小',0.5,2,0.05,1,'×'],
  ['subPos','sub-pos','字幕位置',0,100,1,100,'%']
] as const;
const effects:Record<string,string>={rife:'RIFE 2×',motion:'运动补帧',hdr:'RTX HDR',super:'RTX 超分'};
export function CinemaPanel({status:s,open,setOpen}:{status:CinemaStatus;open:boolean;setOpen:(v:boolean)=>void}){
  return <>
    <button aria-expanded={open} onClick={()=>setOpen(!open)} className="rounded-lg hover:bg-white/10 px-3 py-2 text-sm flex items-center gap-2"><SlidersHorizontal size={16}/>画面与音轨</button>
    {open && <aside className="native-drawer text-sm text-left">
      <header className="flex justify-between items-center mb-4"><strong>播放设置</strong><button aria-label="关闭" onClick={()=>setOpen(false)}><X size={18}/></button></header>
      <p className="text-sky-200">{s.video}</p>
      <p className="text-xs text-zinc-400 my-3 leading-6">{s.decoder} · {s.fps.toFixed(2)} fps {s.rife && <>→ {s.outputFps.toFixed(1)} fps · RIFE</>} · 丢帧 {s.drops}<br/>{(s.speed/1048576).toFixed(1)} MiB/s · {s.disk?'磁盘':'内存'}预读目标 {s.target} 秒{s.memoryLimit && <> · 内存上限 {s.memoryLimit} MiB</>}</p>
      {s.recovered && <p role="status" className="text-xs text-amber-300 mb-3">检测到视频输出中断，已尝试软件解码恢复。</p>}
      <div className="grid grid-cols-2 gap-2 mb-2">
        <button className="rounded-lg bg-white/10 px-2 py-2 hover:bg-white/15" aria-pressed={s.software}
          onClick={()=>send(s.software?'decode:auto':'decode:software')}>{s.software?'恢复自动解码':'切换软件解码'}</button>
        <button className="rounded-lg bg-white/10 px-2 py-2 hover:bg-white/15" aria-pressed={s.sdr}
          onClick={()=>send(s.sdr?'color:auto':'color:sdr')}>{s.sdr?'恢复自动色彩':'映射到 SDR'}</button>
      </div>
      <button className="w-full rounded-lg bg-sky-400/10 text-sky-200 py-2 mb-2"
        onClick={()=>send(s.compat?'color:restore':'color:compat')}>
        {s.compat?'恢复默认解码与色彩':'偏色兼容 · 软解 + SDR'}
      </button>
      <p className="text-xs text-zinc-400 mb-4">杜比视界或 HDR 偏绿、偏紫时可试用兼容模式。会关闭画面增强，仅本次播放生效。</p>
      <div className="flex gap-2 mb-4 flex-wrap">
        {effects[s.enhancement] && <button className="rounded-lg bg-white/10 px-3 py-2 aria-pressed:bg-sky-800 disabled:opacity-40"
          aria-pressed={s.enhancementActive} disabled={s.enhancement==='hdr' && s.sdr}
          onClick={()=>send('enhancement:toggle')}>{s.enhancementActive?'关闭':'启用'} {effects[s.enhancement]}</button>}
        <button className="rounded-lg bg-white/10 px-3 py-2 aria-pressed:bg-sky-800"
          aria-pressed={s.deband} onClick={()=>send('deband:'+(s.deband?0:1))}>去色带</button>
      </div>
      {(['audio','sub'] as const).map(type=><label className="flex gap-4 items-center mb-3" key={type}>{type==='audio'?'音轨':'字幕'}
        <select className="flex-1 min-w-0 p-2 bg-zinc-800 rounded-lg" value={type==='sub'?s.primarySub:(s.tracks.find(t=>t.type===type&&t.selected)?.id||0)}
          onChange={e=>send((type==='audio'?'aid:':'sid:')+e.target.value)}>
          <option value="0">关闭</option>{s.tracks.filter(t=>t.type===type && (type==='audio'||t.id!==s.secondarySub)).map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
        </select></label>)}
      <label className="flex gap-4 items-center mb-3">声音模式
        <select className="flex-1 min-w-0 p-2 bg-zinc-800 rounded-lg" value={s.audioMode}
          onChange={e=>send('sound:'+e.target.value)}>
          <option value="normal">原声</option><option value="voice">对白增强</option><option value="night">夜间压缩</option>
        </select>
      </label>
      <label className="flex gap-4 items-center mb-3">第二字幕
        <select className="flex-1 min-w-0 p-2 bg-zinc-800 rounded-lg" value={s.secondarySub}
          onChange={e=>send('secondary-sid:'+e.target.value)}>
          <option value="0">关闭</option>
          {s.tracks.filter(t=>t.type==='sub'&&t.id!==s.primarySub).map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      <details className="border-y border-white/10 py-3 mb-2">
        <summary className="cursor-pointer text-sky-200">音画同步与字幕样式</summary>
        <p className="mt-2 text-xs text-zinc-400">正值推迟，负值提前。点击数值可复位。</p>
        {syncControls.map(([key,cmd,label,min,max,step,initial,unit])=><div key={key} className="flex items-center gap-2 mt-3">
          <label htmlFor={cmd}>{label}</label>
          <input id={cmd} type="range" className="flex-1 min-w-0 accent-sky-400" min={min} max={max} step={step}
            key={s[key]} defaultValue={s[key]} onPointerUp={e=>send(cmd+':'+e.currentTarget.value)} onKeyUp={e=>send(cmd+':'+e.currentTarget.value)}/>
          <button aria-label={'复位'+label} className="w-20 text-right text-sky-200 tabular-nums"
            onClick={()=>send(cmd+':'+initial)}>{+s[key].toFixed(2)} {unit}</button>
        </div>)}
      </details>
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
      {s.ranges.map(({start,end},i)=><div key={i} className="absolute inset-y-0 bg-white/35"
        style={{left:100*start/s.duration+'%',width:100*(end-start)/s.duration+'%'}}/> )}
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
