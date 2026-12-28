import type {EpisodeItem,RouteItem,RouteSpeedResult} from './types';

export function phoneticKey(title:string,convert:(text:string)=>string[]){
  const parts=convert(title).map(s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')).filter(Boolean);
  return parts.join('')+' '+parts.map(s=>s[0]).join('');
}

export function routeQuality(route:RouteItem){
  const text=[route.quality,route.routeName,...(route.episodes[0]?.specs||[])].join(' ');
  return /2160|4k|uhd/i.test(text)?2160:/1080|fhd/i.test(text)?1080:/720/i.test(text)?720:/480/i.test(text)?480:0;
}

export function episodeIdentity(ep:EpisodeItem){
  const title=ep.title.toLowerCase().replace(/\s/g,'');
  const match=title.match(/^(?:s(\d+))?(?:ep?|第)?0*(\d{1,3})(?:集|话|期)?$/);
  const season=ep.seasonNumber??(match?.[1]?Number(match[1]):0);
  if(match)return season+':e'+Number(match[2]);
  if(/^(播放|正片|电影|完整版|main|movie)$/.test(title))return season+':movie';
  return season+':'+title;
}

// Automatic fallback requires an unambiguous match. Manual switching can still use the index.
export function nextRoute(routes:RouteItem[],current:number,episode:EpisodeItem,failed:Set<string>,
  speeds:Record<string,RouteSpeedResult>){
  const identity=episodeIdentity(episode);
  return routes.flatMap((r,i)=>{
    if(i===current||failed.has(r.id)||speeds[r.id]?.ok===false)return [];
    const matches=r.episodes.filter(e=>episodeIdentity(e)===identity);
    if(matches.length!==1||matches[0].url===episode.url)return [];
    if(identity.endsWith(':movie')&&(routes[current]?.episodes.length!==1||r.episodes.length!==1))return [];
    const speed=speeds[r.id];
    return [{i,j:r.episodes.indexOf(matches[0]),ms:speed?.latencyMs??Infinity,quality:routeQuality(r)}];
  }).sort((a,b)=>a.ms-b.ms||b.quality-a.quality)[0];
}
