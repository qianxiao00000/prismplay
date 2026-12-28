import type {SiteResult} from './sites';
import type {LibraryItemWithEpisodes,RouteItem} from './types';
import type {SubscriptionResult} from '../services/subscriptions';
type Entry={id:string;title:string;year?:string|number};
type Group={identity:string;title:string;year:string;local:LibraryItemWithEpisodes[];routes:RouteItem[];
  refs:Map<string,string>;pages:Map<string,string>};
export interface Props{
  term:string;onlySites:boolean;library:LibraryItemWithEpisodes[];feeds:SubscriptionResult[];
  catalog:Entry[];online:Entry[];
}
export function groupSources({library,feeds,catalog,online}:Props,results:Record<string,SiteResult>,normalizeChinese:(input:string)=>string){
    const index=new Map<string,Group>();
    const names=new Map<string,Set<string>>();
    const alias=new Map<string,string>();
    const canonical=(s:string)=>normalizeChinese(s.normalize('NFKC')).toLowerCase();
    // Only resolve an undated hit when it points to a unique edition.
    const collect=(title:string,year?:string|number)=>{
      if(!year)return;
      const key=alias.get(canonical(title))||canonical(title),years=names.get(key)||new Set<string>();
      years.add(String(year));names.set(key,years);
    };
    const realTitles=new Set(library.map(x=>canonical(x.title)));
    const localIds=new Map<string,Set<string>>();
    for(const x of library){
      collect(x.title,x.year);
      const edition=canonical(x.title)+':'+(x.year||'');
      const ids=localIds.get(edition)??new Set<string>();
      ids.add((x.mediaType||'')+':'+(x.tmdbId||''));
      localIds.set(edition,ids);
      for(const other of [x.originalTitle,...(x.aliases||[])]){
        if(!other)continue;
        const k=canonical(other),v=canonical(x.title);
        if(realTitles.has(k))continue;
        alias.set(k,alias.has(k)&&alias.get(k)!==v?'':v);
      }
    }
    for(const x of online)collect(x.title,x.year);
    for(const r of Object.values(results))for(const x of r.hits)if(x.kind==='page')collect(x.title,x.year);
    for(const x of catalog)collect(x.title,x.year);
    for(const r of feeds)for(const x of r.films)collect(x.title,x.year);
    const group=(title:string,year?:string|number,local?:LibraryItemWithEpisodes)=>{
      const n=canonical(title),name=alias.get(n)||n;
      const years=names.get(name);
      const y=String(year||(years?.size===1?[...years][0]:''));
      const edition=name+':'+y;
      const split=(localIds.get(edition)?.size||0)>1;
      const id=split && local ? edition+':'+(local.mediaType||'')+':'+(local.tmdbId||'') : edition;
      const item:Group=index.get(id)||{identity:id,title,year:y,local:[],routes:[],refs:new Map(),pages:new Map()};
      if(name)index.set(id,item);
      return item;
    };
    for(const x of library)group(x.title,x.year,x).local.push(x);
    for(const r of feeds)for(const x of r.films){
      const g=group(x.title,x.year);
      for(const route of x.routes)if(!g.routes.some(t=>t.episodes.length===route.episodes.length &&
        t.episodes.every((ep,i)=>ep.url===route.episodes[i].url)))g.routes.push(route);
    }
    for(const x of catalog.slice(0,18))group(x.title,x.year).refs.set('资源库','catalog-'+x.id);
    for(const x of online.slice(0,20))group(x.title,x.year).refs.set('网盘','online-'+x.id);
    for(const r of Object.values(results))for(const x of r.hits)if(x.kind==='page')group(x.title,x.year).pages.set(r.label,x.key);
    return [...index.values()].filter(g=>g.local.length+g.routes.length+g.refs.size+g.pages.size>1)
      .sort((a,b)=>Number(!!b.local.length)-Number(!!a.local.length)||b.routes.length-a.routes.length);
}
