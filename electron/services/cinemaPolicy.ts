import type { AppSettings } from '../shared/types';
const clamp=(x:number,min:number,max:number)=>Math.min(max,Math.max(min,x));
export const diskBudget=(s:AppSettings)=>[2,4,8,12,20].find(v=>v===s.cinemaDiskGiB)??4;
// Leave room for decoded frames and the desktop when physical memory is scarce.
export function memoryLimit(settings:AppSettings,available:number){
  const requested=cachePlan(settings).memory;
  const ceiling=available<1024**3?64:available<3*1024**3?256:available<6*1024**3?512:2048;
  return Math.min(requested,settings.cinemaPreset==='eco'?256:2048,ceiling);
}
export function cachePlan(settings:AppSettings,bitrate=0,bytesPerSecond=0,buffering=false){
  const memory=[64,256,512,1024,2048].find(x=>x===settings.cinemaBuffer) || 512;
  const mode=settings.cinemaPlan || 'auto';
  const plans={lite:[30,10],balanced:[180,90],smooth:[300,120],uhd:[600,120],
    custom:[clamp(Number(settings.cinemaAhead)||180,10,1200),clamp(Number.isFinite(settings.cinemaBack)?Number(settings.cinemaBack):30,0,300)],
    auto:[buffering || (bitrate>0 && bytesPerSecond>0 && bytesPerSecond*8<bitrate*1.3)?300:bitrate>30000000?240:180,90]};
  const [forward,back]=plans[mode] || plans.auto;
  const bytes=bitrate>0?bitrate/8:4*1048576;
  const cap=settings.cinemaDisk?diskBudget(settings)*1024:memory;
  return {memory,cap,seconds:Math.max(1,Math.min(forward,Math.floor(cap*1048576/bytes))),
    back:Math.min(Math.floor(cap/2),Math.ceil(bytes*back/1048576))};
}
// Called every 500 ms. Count only time when video output is expected.
export function outputWatchdog(missing:number,ready:boolean,expected:boolean,visible:boolean){
  const ticks=expected && !visible ? missing+1 : 0;
  return {ticks, retry:ticks===(ready?6:12), failed:ticks>=(ready?24:36)};
}

// Sample playback clocks twice a second. Discard discontinuities and missing samples.
export function frameMonitor(){
  let lastVideo=NaN,lastAudio=NaN,stalled=0;
  return (expected:boolean,video:number,audio:number)=>{
    const delta=audio-lastAudio;
    stalled=expected && Number.isFinite(video) && video===lastVideo && delta>0 && delta<=2
      ? stalled+1 : 0;
    lastVideo=video;
    lastAudio=audio;
    return stalled>=8;
  };
}

export function cachedRanges(raw:unknown,duration:number,time:number,ahead:number){
  if(!(duration>0))return [];
  const ranges:{start:number;end:number}[]=[];
  if(Array.isArray(raw)){
    for(const item of raw){
      if(!Number.isFinite(item?.start)||!Number.isFinite(item?.end))continue;
      const start=Math.max(0,item.start),end=Math.min(duration,item.end);
      if(end>start)ranges.push({start,end});
      if(ranges.length>=64)break;
    }
  }
  if(!ranges.length && ahead>0 && time>=0 && time<duration)
    ranges.push({start:time,end:Math.min(duration,time+ahead)});
  return ranges;
}

export function displayOptions(sdr:boolean){
  return {
    'tone-mapping':sdr?'bt.2390':'auto',
    'gamut-mapping-mode':sdr?'perceptual':'auto',
    'target-colorspace-hint':sdr?'no':'auto',
    'target-trc':sdr?'bt.1886':'auto',
    'target-prim':sdr?'bt.709':'auto',
    'target-peak':sdr?'100':'auto'
  };
}

export const audioFilters={
  normal:'',
  night:'@prismnight:lavfi=[acompressor=threshold=0.08:ratio=5:makeup=2]',
  voice:'@prismvoice:lavfi=[equalizer=f=2000:t=q:w=1:g=4,alimiter=limit=0.95]'
};
export const presets={
  original:[0,0,0,0],cinema:[1,5,-3,0.15],bright:[3,6,12,0.25],anime:[0,3,7,0.45],eco:[0,0,0,0]
};
export function cinemaCommand(action:string){
  if(action==='sound:normal'||action==='sound:voice'||action==='sound:night'){
    return ['af','set',audioFilters[action.slice(6) as keyof typeof audioFilters]];
  }
  const match=/^(seek|speed|brightness|contrast|saturation|sharpen|volume|aid|sid|secondary-sid|sub-delay|audio-delay|sub-scale|sub-pos|deband):(-?\d+(?:\.\d+)?)$/.exec(action);
  if(!match)return;
  const [,key,raw]=match;
  const v=Number(raw);
  if(!Number.isFinite(v))return;
  if(key==='speed')return ['set_property','speed',clamp(v,0.25,3)];
  if(key==='seek')return ['seek',clamp(v,0,100),'absolute-percent+exact'];
  if(key==='sub-delay'||key==='audio-delay')return ['set_property',key,clamp(v,-10,10)];
  if(key==='sub-scale')return ['set_property',key,clamp(v,0.5,2)];
  if(key==='sub-pos')return ['set_property',key,clamp(Math.round(v),0,100)];
  if(key==='deband')return ['set_property',key,v===1];
  if(key==='aid'||key==='sid'||key==='secondary-sid')return ['set_property',key,v===0?'no':clamp(Math.floor(v),1,100000)];
  return ['set_property',key,key==='volume'?clamp(v,0,200):key==='sharpen'?clamp(v,0,1):clamp(v,-100,100)];
}

export function subtitleOptions(style: string):Record<string,string>{
  const original=style==='original', contrast=style==='contrast';
  return {
    'sub-font':original?'sans-serif':'Microsoft YaHei UI',
    'sub-font-size':original?'38':contrast?'35':'31',
    'sub-color':original||contrast?'#FFFFFFFF':'#F5F4F5F7',
    'sub-outline-color':original||contrast?'#FF000000':'#BD101216',
    'sub-outline-size':original?'1.65':contrast?'2.1':'1.05',
    'sub-shadow-offset':original?'0':'0.8',
    'sub-back-color':'#80000000',
    'sub-margin-y':original?'34':'42',
    'sub-ass-override':original?'scale':'force'
  };
}
