import type { AppSettings } from '../shared/types';
const clamp=(x:number,min:number,max:number)=>Math.min(max,Math.max(min,x));
export function cachePlan(settings:AppSettings,bitrate=0,bytesPerSecond=0,buffering=false){
  const memory=[64,256,512,1024].find(x=>x===settings.cinemaBuffer) || 512;
  const mode=settings.cinemaPlan || 'auto';
  const plans={lite:[30,10],balanced:[120,30],smooth:[300,60],uhd:[600,120],
    custom:[clamp(Number(settings.cinemaAhead)||180,10,1200),clamp(Number.isFinite(settings.cinemaBack)?Number(settings.cinemaBack):30,0,300)],
    auto:[buffering || (bitrate>0 && bytesPerSecond>0 && bytesPerSecond*8<bitrate*1.3)?300:bitrate>30000000?240:180,45]};
  const [forward,back]=plans[mode] || plans.auto;
  const bytes=bitrate>0?bitrate/8:4*1048576;
  const cap=settings.cinemaDisk?Math.max(memory,4096):memory;
  return {memory,cap,seconds:Math.max(1,Math.min(forward,Math.floor(cap*1048576/bytes))),
    back:Math.min(Math.floor(cap/2),Math.ceil(bytes*back/1048576))};
}
export const presets={
  original:[0,0,0,0],cinema:[1,5,-3,0.15],bright:[3,6,12,0.25],anime:[0,3,7,0.45],eco:[0,0,0,0]
};
export function cinemaCommand(action:string){
  const match=/^(seek|brightness|contrast|saturation|sharpen|volume|aid|sid):(-?\d+(?:\.\d+)?)$/.exec(action);
  if(!match)return;
  const [,key,raw]=match;
  const v=Number(raw);
  if(!Number.isFinite(v))return;
  if(key==='seek')return ['seek',clamp(v,0,100),'absolute-percent+exact'];
  if(key==='aid'||key==='sid')return ['set_property',key,v===0?'no':clamp(Math.floor(v),1,100000)];
  return ['set_property',key,key==='volume'?clamp(v,0,100):key==='sharpen'?clamp(v,0,1):clamp(v,-100,100)];
}
