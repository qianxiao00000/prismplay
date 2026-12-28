import type {HistoryItem,RouteItem} from './types';

export function viewingPlan(route?:RouteItem,history?:HistoryItem){
  const eps=route?.episodes??[];
  let current=-1;
  if(history && route){
    const byUrl=eps.findIndex(ep=>ep.url && ep.url===history.streamUrl);
    const matches=eps.map((ep,i)=>({ep,i})).filter(({ep})=>ep.title===history.episodeTitle &&
      (history.episodeNumber==null || ep.episodeNumber===history.episodeNumber));
    if(byUrl>=0)current=byUrl;
    else if(history.routeId===route.id && matches.some(x=>x.i===history.episodeIndex))current=history.episodeIndex;
    else if(matches.length===1 && route.id===history.routeId)current=matches[0].i;
  }
  const watched=new Set(history?.routeId===route?.id && current===history?.episodeIndex?history?.watchedEpisodes:[]);
  const duration=history?.duration||0;
  const time=current<0?0:Math.max(0,history?.currentTime||0);
  const complete=duration>0 && time/duration>=0.95;
  const next=complete && current>=0 && eps.length>1 && Boolean(eps[current+1]) && !watched.has(current+1);
  const index=next?current+1:Math.max(0,current);
  return {index,current,watched,next,complete,resume:complete?0:time,season:eps[index]?.seasonNumber??1};
}
