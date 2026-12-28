import React,{useEffect,useState} from 'react';
import {ArrowLeft,ChevronRight,Expand,Minimize2,ListVideo,Pause,Play,RotateCcw,RotateCw,SkipForward,Volume2,VolumeX,X} from 'lucide-react';
import type {CinemaStatus,RouteItem} from '@shared/types';
import {CinemaPanel,CinemaTimeline} from './CinemaPanel';
import {formatDuration} from '@/utils/format';

const send=(action:string)=>void window.prismApi?.cinema.control(action);
interface Props {
  status:CinemaStatus|null; title:string; fullscreen:boolean;
  routes:RouteItem[]; routeIndex:number; episodeIndex:number;
  changeRoute:(i:number)=>void; changeEpisode:(i:number)=>void;
  back:()=>void; switchEngine:()=>void;
  panel:'episodes'|'picture'|null; setPanel:(panel:Props['panel'])=>void;
}

export function NativeControls({status:s,title,fullscreen,routes,routeIndex,episodeIndex,changeRoute,changeEpisode,back,switchEngine,panel,setPanel}:Props){
  const episodes=routes[routeIndex]?.episodes||[];
  const [volume,setVolume]=useState<number|null>(null);
  const [filter,setFilter]=useState('');
  const list=React.useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(panel==='episodes')list.current?.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
    else setFilter('');
  },[panel,episodeIndex]);
  const jump=(index:number)=>{
    setPanel(null);
    if(index!==episodeIndex)changeEpisode(index);
  };
  const visible=episodes.map((ep,index)=>({ep,index})).filter(({ep,index})=>
    (ep.title+' '+(ep.episodeNumber??index+1)).toLowerCase().includes(filter.trim().toLowerCase()));
  return <>
    <div className="native-title">
      <button aria-label="返回" title="返回" onClick={back}><ArrowLeft size={18}/></button>
      <strong>{title}</strong>
      {episodes.length>1 && <span className="truncate">{episodes[episodeIndex]?.title}</span>}
      <span className="native-state" role="status">{!s?'正在打开…':s.buffering?'缓冲中…':s.paused?'已暂停':s.rife?'RIFE · '+Math.round(s.outputFps)+' fps':'原画'}</span>
      <button onClick={switchEngine}>网页内核 <ChevronRight size={14}/></button>
    </div>
    {s && <>
      <div className="native-time">
        <span>{formatDuration(s.time)}</span>
        <CinemaTimeline status={s}/>
        <span>{s.duration>0?formatDuration(s.duration):'--:--'}</span>
        <span className="native-buffer" title={'预读目标 '+s.target+' 秒'}>预读 {Math.floor(s.ahead)} 秒 · {(s.speed/1048576).toFixed(1)} MiB/s</span>
      </div>
      <div className="native-transport">
        <button aria-label="后退 5 秒" title="后退 5 秒 (←)" onClick={()=>send('back')}><RotateCcw size={17}/>5</button>
        <button className="main-play" title={s.paused?'继续播放':'暂停'} aria-label={s.paused?'继续播放':'暂停'} onClick={()=>send('toggle')}>
          {s.paused?<Play size={19} fill="currentColor"/>:<Pause size={19} fill="currentColor"/>}
        </button>
        <button aria-label="前进 5 秒" title="前进 5 秒 (→)" onClick={()=>send('forward')}>5<RotateCw size={17}/></button>
        {episodeIndex+1<episodes.length && <button title="下一集" aria-label="下一集" onClick={()=>jump(episodeIndex+1)}><SkipForward size={17}/></button>}
        <button title={s.muted?'取消静音 (M)':'静音 (M)'} aria-label="静音" aria-pressed={s.muted} onClick={()=>send('mute')}>{s.muted?<VolumeX size={18}/>:<Volume2 size={18}/>}</button>
        <input className="native-volume" type="range" min="0" max="100" aria-label="音量" value={volume??Math.round(s.volume)}
          onChange={e=>{setVolume(+e.target.value);send('volume:'+e.target.value)}} onPointerUp={()=>setVolume(null)} onPointerCancel={()=>setVolume(null)} onBlur={()=>setVolume(null)} onKeyUp={()=>setVolume(null)}/>
        <div className="grow"/>
        <select aria-label="播放倍速" value={s.rate} onChange={e=>send('speed:'+e.target.value)}>
          {[...new Set([0.5,0.75,1,1.25,1.5,1.75,2,2.5,3,s.rate])].sort((a,b)=>a-b).map(rate=><option key={rate} value={rate}>{rate}×</option>)}
        </select>
        {(routes.length>1||episodes.length>1) && <button aria-expanded={panel==='episodes'} onClick={()=>setPanel(panel==='episodes'?null:'episodes')}><ListVideo size={17}/>选集与线路</button>}
        <CinemaPanel status={s} open={panel==='picture'} setOpen={open=>setPanel(open?'picture':null)}/>
        <button aria-label={fullscreen?'退出全屏':'全屏'} title="切换全屏 (F)" onClick={()=>send('fullscreen')}>{fullscreen?<Minimize2 size={18}/>:<Expand size={18}/>}</button>
      </div>
      {panel==='episodes' && <aside className="native-drawer">
        <header><strong>选集与线路</strong><button aria-label="关闭选集" onClick={()=>setPanel(null)}><X size={18}/></button></header>
        {routes.length>1 && <select aria-label="切换原画线路" value={routeIndex} onChange={e=>{setPanel(null);changeRoute(+e.target.value)}}>
          {routes.map((r,i)=><option key={r.id} value={i}>{r.routeName||r.sourceName}</option>)}
        </select>}
        {episodes.length>10 && <input type="search" aria-label="查找剧集" placeholder="输入集数或标题" value={filter} onChange={e=>setFilter(e.target.value)}/>}
        <div className="episode-options" ref={list}>{visible.map(({ep,index})=>
          <button key={ep.id} aria-current={index===episodeIndex?'true':undefined} onClick={()=>jump(index)}>
            <span>{ep.episodeNumber??index+1}</span><span className="truncate">{ep.title}</span>{index===episodeIndex&&<Play size={14}/>}
          </button>)}
          {!visible.length && <p>没有匹配的剧集</p>}
        </div>
      </aside>}
    </>}
  </>;
}
