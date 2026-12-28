import type {AppSettings} from './types';

export function canPreheat(time:number,duration:number,ahead:number,threshold=85){
  if(!Number.isFinite(duration)||duration<=120||!(time>0 && time<duration))return false;
  const percent=[75,85,95].includes(threshold)?threshold:85;
  return time/duration>=percent/100 && ahead>=Math.min(15,duration-time-0.5) && ahead>0;
}

export function preferFast(mode:AppSettings['quarkStartMode'],webdav:boolean,source:string,url:string){
  return mode==='fast' && webdav && /^https?:\/\//i.test(url) && /夸克|quark/i.test(source+' '+url);
}

export function hlsBudget(s:AppSettings){
  const presets={lite:[30,10],balanced:[180,90],smooth:[300,120],uhd:[300,120],auto:[180,90],
    custom:[s.cinemaAhead??180,s.cinemaBack??90]};
  const [forward,back]=presets[s.cinemaPlan??'auto']??presets.auto;
  const seconds=Math.max(10,Math.min(300,forward));
  const mib=Math.max(64,Math.min(192,(s.cinemaBuffer||512)/4));
  return {maxBufferLength:Math.min(seconds,120),maxMaxBufferLength:seconds,
    backBufferLength:Math.max(0,Math.min(back,120)),maxBufferSize:mib*1048576};
}

export const controlsIdleMs=3000;
export function preferNative(settings:AppSettings, manual:'native'|'web'|null,fast:boolean,hdr:boolean,description:string){
  const engine=manual??settings.cinemaEngine;
  if(engine==='native'||engine==='web')return engine==='native';
  if(settings.cinemaMotion==='rife')return true;
  if(fast)return false;
  return hdr||/2160|4k|dolby|dovi|\bdv\b|hdr|hevc|h\.?265|av1|av01|eac3|truehd|dts|\.(mkv|m2ts|ts|avi|flv|wmv|vob)(?:$|[? #])/i.test(description);
}

export function resumeOffset(position:number,streamStart:number){
  return Number.isFinite(position-streamStart)?Math.max(0,position-streamStart):0;
}
