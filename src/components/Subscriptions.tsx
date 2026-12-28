import React, { useEffect, useState } from 'react';
import {routeQuality} from '@shared/searchPolicy';
import { Link } from 'react-router-dom';
import { useApp } from '@/context/AppContext';
import type { SubscriptionResult } from '../../electron/services/subscriptions';

const panel = 'rounded-2xl border border-white/10 bg-white/[.035] p-5 space-y-3 text-sm text-zinc-200';
const control = 'rounded-lg bg-white/10 hover:bg-white/15 px-3 py-2 text-xs disabled:opacity-50';

type ServerInfo={id:string;name:string;base:string};
function ServerSettings(){
  const [servers,setServers]=useState<ServerInfo[]>([]);
  const [kind,setKind]=useState('Jellyfin');
  const [address,setAddress]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const reload=async()=>setServers(await window.prismApi!.app.servers());
  useEffect(()=>{void reload().catch(()=>setMessage('无法读取服务器列表'))},[]);
  return <div className="pt-3 border-t border-white/10 space-y-3">
    <h3 className="font-semibold">媒体服务器</h3>
    <p className="text-xs text-zinc-400">使用个人访问令牌连接，退出应用后需重新连接。建议使用 HTTPS。Emby 地址请包含 /emby。搜索可用的影片和单集，按原文件播放。</p>
    <form className="flex flex-wrap gap-2" onSubmit={async e=>{
      e.preventDefault();
      if(busy)return;
      const input=e.currentTarget.elements.namedItem('token') as HTMLInputElement;
      const token=input.value.trim();
      input.value='';
      setBusy(true);
      try{
        const error=await window.prismApi!.app.connectServer(kind,address.trim(),token);
        setMessage(error||'已连接，可在搜索页查询片名');
        if(!error){setAddress('');await reload()}
      }catch{setMessage('连接失败，请检查播放器版本和网络')}
      finally{setBusy(false)}
    }}>
      <select aria-label="服务器类型" className="rounded-lg bg-zinc-800 px-2" value={kind} onChange={e=>setKind(e.target.value)}>
        {['Jellyfin','Emby','Plex'].map(name=><option key={name}>{name}</option>)}
      </select>
      <input type="url" aria-label="服务器地址" placeholder="https://server.example" className={control+' flex-1 min-w-44'} required value={address} onChange={e=>setAddress(e.target.value)}/>
      <input name="token" type="password" autoComplete="off" placeholder="个人访问令牌" aria-label="个人访问令牌" required className={control}/>
      <button className={control} disabled={busy}>{busy?'验证中…':'连接'}</button>
    </form>
    {address.trim().startsWith('http:') && <p className="text-xs text-amber-300">HTTP 会明文传输令牌，仅在可信局域网使用。</p>}
    <p role="status" className="text-xs text-sky-200">{message}</p>
    {servers.map(s=><div key={s.id} className="flex items-center gap-3"><span className="flex-1 truncate">{s.name} · {s.base}</span>
      <button className={control} onClick={async()=>{await window.prismApi!.app.disconnectServer(s.id);await reload();setMessage('已断开连接')}}>断开</button></div>)}
  </div>;
}

export function SubscriptionSettings() {
  const { sources, saveSources, showToast } = useApp();
  const [checking,setChecking]=useState(false);
  const targets=sources.filter(s=>s.type==='m3u'||s.type==='json_api');
  const [editing, edit] = useState('');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [type, setType] = useState<'json_api' | 'm3u'>('m3u');
  const [status, setStatus] = useState<Record<string,string>>({});
  const reset = () => { edit(''); setName(''); setUrl(''); };
  const check = async (id: string) => {
    const report = (msg: string) => setStatus(old => ({ ...old, [id]: msg }));
    report('检测中…');
    try {
      const [r] = await window.prismApi!.sources.feeds('', id);
      report((r.error || '可解析 · ' + r.films.length + ' 项') + ' · ' + r.ms + ' ms');
    } catch { report('检测失败'); }
  };
  return <section className={panel}>
    <div className="flex items-center justify-between">
      <h2 className="text-lg font-semibold">片源管理</h2>
      <button className={control} disabled={checking||!targets.length} onClick={async()=>{
        setChecking(true);
        const queue=[...targets];
        try{
          await Promise.all(Array.from({length:Math.min(3,queue.length)},async()=>{
            while(queue.length)await check(queue.shift()!.id);
          }));
        }finally{setChecking(false)}
      }}>{checking?'正在检测…':'检测全部订阅 · '+targets.length}</button>
    </div>
    <p className="text-xs text-zinc-400">添加有权访问的 HTTP(S) 订阅。检测显示读取和解析耗时，不代表视频带宽。启用后在搜索页输入片名并回车。</p>
    <form className="flex flex-wrap gap-2" onSubmit={async e => {
      e.preventDefault();
      const id = editing || crypto.randomUUID();
      const entry = { id, name: name.trim(), url: url.trim(), type };
      if (!entry.name || !/^https?:\/\//i.test(entry.url)) return showToast('请填写名称和 HTTP(S) 地址', 'warning');
      if (sources.some(s => s.id !== id && s.url === entry.url)) return showToast('已存在相同地址', 'warning');
      const current = sources.find(s => s.id === id);
      if (current?.headers && current.url !== entry.url) return showToast('带请求头的订阅请另建新源', 'warning');
      await saveSources(editing ? sources.map(s => s.id === id ? { ...s, ...entry } : s) : [...sources, { ...entry, enabled: true }]);
      reset();
      void check(id);
    }}>
      <input required placeholder="片源名称" className={control + ' w-36'} value={name} onChange={e => setName(e.target.value)} />
      <select className="bg-zinc-800 rounded-lg px-2" value={type} onChange={e => setType(e.target.value === 'm3u' ? 'm3u' : 'json_api')}>
        <option value="m3u">M3U / HLS</option><option value="json_api">JSON API</option>
      </select>
      <input type="url" required value={url} onChange={e => setUrl(e.target.value)} className={control + ' flex-1 min-w-48'} placeholder="https://…" />
      <button className={control + ' text-sky-300'}>{editing ? '保存' : '添加并检测'}</button>
      {editing && <button type="button" onClick={reset}>取消</button>}
    </form>
    {sources.filter(s => s.type !== 'webdav').map(s => <div key={s.id} className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
      <div className="flex-1">{s.name} · {s.type}<p className="text-xs text-zinc-400">{status[s.id]}</p></div>
      <button className={control} disabled={checking||status[s.id]==='检测中…'} onClick={() => check(s.id)}>检测</button>
      <button className={control} onClick={() => saveSources(sources.map(x => x.id === s.id ? {...x,enabled:!s.enabled} : x))}>{s.enabled ? '停用' : '启用'}</button>
      <button className={control} onClick={() => { edit(s.id); setName(s.name); setUrl(s.url); setType(s.type === 'm3u' ? 'm3u' : 'json_api'); }}>编辑</button>
      <button className={control} onClick={() => { if (confirm('删除订阅「' + s.name + '」？')) { if (editing === s.id) reset(); void saveSources(sources.filter(x => x.id !== s.id)); } }}>删除</button>
    </div>)}
    <ServerSettings/>
  </section>;
}

function CheckRoute({url}:{url:string}){
  const [status,setStatus]=useState('检测首集');
  return <button className={control+' text-sky-200'} disabled={status==='检测中…'}
    title="仅测试第一条播放地址的响应，不能保证整集可播放"
    onClick={async()=>{
      setStatus('检测中…');
      try{
        const [r]=await window.prismApi!.speed.testRoutes([{url,routeId:'first'}]);
        setStatus(r.ok?'可连接 · '+r.latencyMs+' ms':r.status?'响应异常 · '+r.status:'连接失败 · 重试');
      }catch{setStatus('检测失败 · 重试')}
    }}>{status}</button>;
}

type FeedRow=SubscriptionResult & {id:string};
const recent=new Map<string,boolean[]>();
const reliability=(id:string)=>{
  const items=recent.get(id)||[];
  return (items.filter(Boolean).length+1)/(items.length+2);
};
const feedCache=new Map<string,{expires:number;row:FeedRow}>();
export function SubscriptionShelf({ query,onRows }: { query:string;onRows?:(rows:FeedRow[])=>void }) {
  const { sources:configured, openPlayer } = useApp();
  const [servers,setServers]=useState<ServerInfo[]>([]);
  useEffect(()=>{let active=true;
    void window.prismApi?.app.servers().then(list=>{if(active)setServers(list)}).catch(()=>{});
    return ()=>{active=false};
  },[]);
  const sources=React.useMemo(()=>[...configured,...servers.map(s=>({
    id:s.id,name:s.name,type:'server',url:s.base,enabled:true,headers:undefined
  }))],[configured,servers]);
  const [results,setResults]=useState<FeedRow[]>([]);
  const [order,setOrder]=useState('speed');
  const [pending,setPending]=useState<string[]>([]);
  const enabled=sources.some(s=>s.enabled && s.type!=='webdav');
  const busy=pending.length>0;
  const generation=React.useRef(0);
  useEffect(()=>{onRows?.(results)},[results,onRows]);
  async function load(id:string,refresh=false){
    const source=sources.find(x=>x.id===id);
    if(!source || !window.prismApi || (source.type==='server'&&!query.trim()))return;
    const ticket=generation.current;
    const key=JSON.stringify([id,source.url,source.type,source.headers,query]);
    const cached=feedCache.get(key);
    setPending(p=>p.concat(id));
    let row:FeedRow;
    let timer=0;
    try{
      if(!refresh && cached && cached.expires>Date.now())row=cached.row;
      else {
        const response=await Promise.race([window.prismApi.sources.feeds(query,id),new Promise<never>((_,reject)=>{
          timer=window.setTimeout(()=>reject(new Error('连接超时')),15000);
        })]);
        if(!response[0])throw Error('无返回结果');
        row={...response[0],id};
        if(!row.error){
          if(feedCache.size>=24)feedCache.delete(feedCache.keys().next().value!);
          feedCache.set(key,{row,expires:Date.now()+120000});
        }
      }
    }catch(err){
      row={id,name:source.name,films:[],ms:0,error:err instanceof Error && err.message==='连接超时'?'连接超时':'连接失败'};
    }finally{clearTimeout(timer)}
    if(ticket!==generation.current)return;
    if(row!==cached?.row){
      if(recent.size>=128&&!recent.has(id))recent.delete(recent.keys().next().value!);
      recent.set(id,[...(recent.get(id)||[]).slice(-9),!row.error]);
    }
    setPending(p=>p.filter(x=>x!==id));
    setResults(prev=>[...prev.filter(x=>x.id!==id),row]);
  }
  useEffect(()=>{
    setResults([]);setPending([]);
    const ticket=generation.current;
    const timer=setTimeout(()=>{
      const queue=sources.filter(s=>s.enabled && s.type!=='webdav' && (query||s.type!=='server'));
      const worker=async()=>{
        while(ticket===generation.current && queue.length){
          const item=queue.shift();
          if(item)await load(item.id);
        }
      };
      for(let n=0;n<4;n++)void worker();
    },120);
    return ()=>{clearTimeout(timer);generation.current++};
  },[sources,query]);
  const failures=results.filter(r=>r.error);
  const merged = new Map<string, SubscriptionResult['films'][number]>();
  for (const r of [...results].sort((a,b) => (order==='stable'?reliability(b.id)-reliability(a.id):0)||a.ms-b.ms)) {
    for (const film of r.films) {
      const key = film.title.toLowerCase().replace(/\s+/g, '') + ':' + film.year;
      const item = merged.get(key) || {...film, routes: []};
      for (const route of film.routes) {
        if (!item.routes.some(x => x.episodes.length === route.episodes.length &&
          x.episodes.every((ep,i) => ep.url === route.episodes[i].url))) item.routes.push(route);
      }
      merged.set(key, item);
    }
  }
  if(order==='quality')for(const film of merged.values())film.routes.sort((a,b)=>routeQuality(b)-routeQuality(a));
  const rows = [...merged].sort((a,b) => Number(b[1].title === query) - Number(a[1].title === query) ||
    b[1].routes.length - a[1].routes.length || a[1].title.localeCompare(b[1].title, 'zh'));
  return <section className={panel + ' mx-auto max-w-6xl mb-4'}>
    <div className="flex justify-between"><strong>订阅点播 · {busy ? '读取中…' : rows.length}</strong>
      <select aria-label="订阅线路排序" className="rounded-md bg-zinc-800 px-2 text-xs" value={order} onChange={e=>setOrder(e.target.value)}>
        <option value="speed">订阅响应优先</option><option value="quality">清晰度优先</option><option value="stable">近期连接成功率优先</option>
      </select>
      <Link className="text-sky-300" to="/settings?tab=feeds">{enabled ? '管理片源' : '添加订阅或媒体服务器'}</Link></div>
    <div className="flex flex-wrap gap-2" aria-live="polite">
      {sources.filter(s=>s.enabled && s.type!=='webdav' && (query||s.type!=='server')).map(s=>{
        const r=results.find(row=>row.id===s.id);
        return <button key={s.id} className={control+(r?.error?' text-amber-300':'')} disabled={pending.includes(s.id)}
          onClick={()=>void load(s.id,true)}>{s.name}{order==='stable'&&recent.has(s.id)?' · '+recent.get(s.id)!.filter(Boolean).length+'/'+recent.get(s.id)!.length+' 成功':''} · {pending.includes(s.id)||!r?'读取中…':r.error?r.error+' · 重试':r.films.length+' 项 · '+r.ms+' ms ↻'}</button>
      })}
    </div>
    {failures.length>1 && <button className={control} disabled={busy}
      onClick={()=>failures.forEach(r=>void load(r.id,true))}>重试 {failures.length} 个失败订阅</button>}
    <div className="max-h-72 overflow-auto">
      {rows.map(([key, film]) => <details id={'feed-'+key} key={key} className="py-2 border-t border-white/10">
        <summary className="cursor-pointer">{film.title} {film.year} · {film.routes.length} 条线路</summary>
        {film.routes.map((route, routeIndex) => <div key={route.id} className="mt-2 flex flex-wrap items-center gap-2">
          {route.routeName}
          {route.episodes[0] && <CheckRoute key={route.episodes[0].url} url={route.episodes[0].url}/>}
          {route.episodes.map((ep,episodeIndex) => <button key={ep.id} className={control}
            onClick={() => openPlayer({...film, mediaKey:'feed:' + key, vodId:key, routeIndex, episodeIndex,
              sourceName:route.sourceName,sourceId:route.sourceId})}>{ep.title}</button>)}
        </div>)}
      </details>)}
    </div>
  </section>;
}
