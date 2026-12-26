import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '@/context/AppContext';
import type { SubscriptionResult } from '../../electron/services/subscriptions';

const panel = 'rounded-2xl border border-white/10 bg-white/[.035] p-5 space-y-3 text-sm text-zinc-200';
const control = 'rounded-lg bg-white/10 hover:bg-white/15 px-3 py-2 text-xs disabled:opacity-50';

export function SubscriptionSettings() {
  const { sources, saveSources, showToast } = useApp();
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
    <h2 className="text-lg font-semibold">片源管理</h2>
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
      <button className={control} onClick={() => check(s.id)}>检测</button>
      <button className={control} onClick={() => saveSources(sources.map(x => x.id === s.id ? {...x,enabled:!s.enabled} : x))}>{s.enabled ? '停用' : '启用'}</button>
      <button className={control} onClick={() => { edit(s.id); setName(s.name); setUrl(s.url); setType(s.type === 'm3u' ? 'm3u' : 'json_api'); }}>编辑</button>
      <button className={control} onClick={() => { if (confirm('删除订阅「' + s.name + '」？')) { if (editing === s.id) reset(); void saveSources(sources.filter(x => x.id !== s.id)); } }}>删除</button>
    </div>)}
  </section>;
}

type FeedRow=SubscriptionResult & {id:string};
const feedCache=new Map<string,{expires:number;row:FeedRow}>();
export function SubscriptionShelf({ query,onRows }: { query:string;onRows?:(rows:FeedRow[])=>void }) {
  const { sources, openPlayer } = useApp();
  const [results,setResults]=useState<FeedRow[]>([]);
  const [pending,setPending]=useState<string[]>([]);
  const enabled=sources.some(s=>s.enabled && s.type!=='webdav');
  const busy=pending.length>0;
  const generation=React.useRef(0);
  useEffect(()=>{onRows?.(results)},[results,onRows]);
  async function load(id:string,refresh=false){
    const source=sources.find(x=>x.id===id);
    if(!source || !window.prismApi)return;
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
    setPending(p=>p.filter(x=>x!==id));
    setResults(prev=>[...prev.filter(x=>x.id!==id),row]);
  }
  useEffect(()=>{
    setResults([]);setPending([]);
    const timer=setTimeout(()=>sources.filter(s=>s.enabled&&s.type!=='webdav').forEach(s=>void load(s.id)),120);
    return ()=>{clearTimeout(timer);generation.current++};
  },[sources,query]);
  const merged = new Map<string, SubscriptionResult['films'][number]>();
  for (const r of [...results].sort((a,b) => a.ms - b.ms)) {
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
  const rows = [...merged].sort((a,b) => Number(b[1].title === query) - Number(a[1].title === query) ||
    b[1].routes.length - a[1].routes.length || a[1].title.localeCompare(b[1].title, 'zh'));
  return <section className={panel + ' mx-auto max-w-6xl mb-4'}>
    <div className="flex justify-between"><strong>订阅点播 · {busy ? '读取中…' : rows.length}</strong>
      <Link className="text-sky-300" to="/settings?tab=feeds">{enabled ? '管理片源' : '添加 M3U / JSON 片源'}</Link></div>
    <div className="flex flex-wrap gap-2" aria-live="polite">
      {sources.filter(s=>s.enabled && s.type!=='webdav').map(s=>{
        const r=results.find(row=>row.id===s.id);
        return <button key={s.id} className={control+(r?.error?' text-amber-300':'')} disabled={pending.includes(s.id)}
          onClick={()=>void load(s.id,true)}>{s.name} · {pending.includes(s.id)||!r?'读取中…':r.error?r.error+' · 重试':r.films.length+' 项 · '+r.ms+' ms ↻'}</button>
      })}
    </div>
    <div className="max-h-72 overflow-auto">
      {rows.map(([key, film]) => <details id={'feed-'+key} key={key} className="py-2 border-t border-white/10">
        <summary className="cursor-pointer">{film.title} {film.year} · {film.routes.length} 条线路</summary>
        {film.routes.map((route, routeIndex) => <div key={route.id} className="mt-2 flex flex-wrap items-center gap-2">
          {route.routeName}
          {route.episodes.map((ep,episodeIndex) => <button key={ep.id} className={control}
            onClick={() => openPlayer({...film, mediaKey:'feed:' + key, vodId:key, routeIndex, episodeIndex,
              sourceName:route.sourceName,sourceId:route.sourceId})}>{ep.title}</button>)}
        </div>)}
      </details>)}
    </div>
  </section>;
}
