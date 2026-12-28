import React,{useEffect,useMemo,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {ExternalLink,RefreshCw,Play} from 'lucide-react';
import {sites,type SiteResult} from '@shared/sites';
import {libraryItemToMedia,useApp} from '@/context/AppContext';
import {normalizeChinese} from '@/utils/chinese';

import {groupSources,type Props} from '@shared/sourceGroups';
export function SourceHub({term,onlySites,library,feeds,catalog,online}:Props){
  const {showToast,openPlayer,setSelectedDetailMedia}=useApp();
  const navigate=useNavigate();
  const [results,setResults]=useState<Record<string,SiteResult>>({});
  const [busy,setBusy]=useState<string[]>([]);
  const [expanded,setExpanded]=useState(false);
  const [siteOpen,setSiteOpen]=useState<boolean>();
  const current=React.useRef(0);
  const open=async(key:string)=>{
    const ok=await window.prismApi?.app.openSite(key).catch(()=>false);
    if(!ok)showToast('网页不可用，试试其他来源','warning');
  };
  const load=async(host:string,refresh=false)=>{
    const api=window.prismApi?.app;
    if(!api?.searchSite)return;
    const ticket=current.current;
    setBusy(p=>[...p,host]);
    try{
      const row=await api.searchSite(host,term,refresh);
      if(row && current.current===ticket)setResults(p=>({...p,[host]:row}));
    }catch{
      if(current.current===ticket)setResults(p=>({...p,[host]:{host,label:host,hits:[],note:'',ms:0,error:'读取失败'}}));
    }finally{if(current.current===ticket)setBusy(p=>p.filter(x=>x!==host))}
  };
  useEffect(()=>{
    const timer=setTimeout(()=>sites.forEach(([host])=>void load(host)),200);
    return ()=>{current.current++;clearTimeout(timer)};
  },[term]);
  const failed=Object.values(results).filter(r=>r.error);
  const grouped=useMemo(()=>{
    return groupSources({library,feeds,catalog,online,term,onlySites},results,normalizeChinese);
  },[library,feeds,catalog,online,results]);
  return <div className="max-w-6xl mx-auto mb-5 space-y-4">
    {!onlySites && grouped.length>0 && <section className="space-y-2">
      <h2 className="text-sm font-semibold">多来源匹配 · {grouped.length}</h2>
      {grouped.slice(0,expanded?undefined:6).map(g=>{
        const media=g.local.length?libraryItemToMedia(g.local[0],g.local):null;
        const routes=[...(media?.routes||[]),...g.routes];
        const identity='feed:'+g.identity;
        return <details key={identity} className="rounded-xl bg-[#171c25] px-4 text-sm">
          <summary className="cursor-pointer py-3 text-zinc-100">{g.title}　<span className="text-zinc-400">{g.year}</span>
            <span className="float-right text-sky-200 text-xs">{routes.length>0 && routes.length+' 条可选线路　'}{g.refs.size+g.pages.size>0 && (g.refs.size+g.pages.size)+' 个入口'}</span>
          </summary>
          <div className="pb-4 space-y-2">
            {media && <button className="text-sky-200" onClick={()=>{setSelectedDetailMedia({...media,routes});navigate('/detail')}}>查看全部版本与剧集 →</button>}
            {routes.map((r,i)=><div key={i} className="flex flex-wrap gap-2 items-center">
              <span className="text-xs mr-2 text-zinc-400">{r.routeName}</span>
              {r.episodes.map((ep,j)=><button className="flex items-center gap-1 bg-sky-400/10 px-2 py-1.5 rounded-md text-xs hover:bg-sky-400/25" key={j}
                onClick={()=>openPlayer({title:g.title,year:g.year,mediaKey:media?.mediaKey||identity,vodId:media?.vodId||identity,
                  poster:media?.poster,backdropUrl:media?.backdropUrl,routes,routeIndex:i,episodeIndex:j,sourceId:r.sourceId,sourceName:r.sourceName})}>
                <Play size={12}/>{ep.title}</button>)}
            </div>)}
            <div className="flex flex-wrap gap-4 text-xs text-sky-200">
              {[...g.refs].map(([name,id])=><button key={name} onClick={()=>document.getElementById(id)?.scrollIntoView({block:'center'})}>{name} · 查看转存 ↓</button>)}
              {[...g.pages].map(([name,id])=><button key={name} onClick={()=>void open(id)}>{name} · 原站 ↗</button>)}
            </div>
          </div>
        </details>
      })}
      {grouped.length>6 && <button className="text-sky-200 text-xs" onClick={()=>setExpanded(!expanded)}>{expanded?'收起':'显示全部匹配'}</button>}
    </section>}
    {failed.length>0 && <div className="flex gap-3 items-center text-xs text-zinc-400" role="status">
      <span>{failed.length} 个网站连接异常，其他结果仍可使用</span>
      <button className="text-sky-300 disabled:opacity-50" disabled={failed.some(r=>busy.includes(r.host))}
        onClick={()=>failed.forEach(r=>void load(r.host,true))}>重试失败来源</button>
    </div>}
    <details open={siteOpen??(onlySites||Object.values(results).some(r=>r.hits.length>0))} className="rounded-xl border border-white/10 p-4 text-xs">
      <summary onClick={e=>{e.preventDefault();setSiteOpen(!(e.currentTarget.parentElement as HTMLDetailsElement).open)}} className="cursor-pointer text-zinc-300">网站与目录 · {Object.values(results).reduce((n,r)=>n+r.hits.length,0)} 项　{busy.length?'查询中…':'查看来源状态'}</summary>
      {sites.map(([host,label])=>{
        const r=results[host];
        return <div key={host} className="pt-4">
          <div className="flex flex-wrap gap-3 items-center">
            <button className="inline-flex gap-1 text-sky-200" onClick={()=>void open(host)}>{label}<ExternalLink size={13}/></button>
            <span className={r?.error?'text-amber-300':'text-zinc-400'}>{busy.includes(host)?'查询中…':r?[r.error,r.note,r.hits.length?r.hits.length+' 项':'',r.ms+' ms'].filter(Boolean).join(' · '):'未查询'}</span>
            {r?.error==='HTTP 403' && <span className="text-amber-200">网站拒绝自动读取{host==='vidhub.tv'?'，可打开网页完成验证后重试':''}</span>}
            {r?.searchKey && <button className="text-sky-300" onClick={()=>void open(r.searchKey!)}>站内搜索 ↗</button>}
            {host==='vidhub.tv' && term && r && !r.hits.length && <button className="text-sky-300" onClick={()=>void open('vidhub-search:'+term)}>在网页搜索 ↗</button>}
            <button disabled={busy.includes(host)} aria-label={'重试'+label} className="ml-auto hover:text-sky-300" onClick={()=>void load(host,true)}><RefreshCw size={14}/></button>
          </div>
          {!!r?.entries?.length && <details className="mt-2"><summary className="cursor-pointer text-sky-200">发布页列出的 {r.entries.length} 个站点入口 · 可用性未验证</summary>
            <div className="flex flex-wrap gap-2 mt-2">{r.entries.map(x=><button key={x.key} onClick={()=>void open(x.key)} className="rounded-md py-2 px-3 bg-white/5">{x.title} ↗</button>)}</div></details>}
          {!!r?.hits.length && <div className="flex flex-wrap gap-2 mt-2 max-h-48 overflow-y-auto">
            {r.hits.map(x=><button key={x.key} className="rounded-md py-2 px-3 bg-white/5 hover:bg-white/10" onClick={()=>void open(x.key)}>{x.category && <span className="text-sky-300 mr-2">{x.category}</span>}{x.title} ↗</button>)}
          </div>}
        </div>
      })}
    </details>
  </div>
}
