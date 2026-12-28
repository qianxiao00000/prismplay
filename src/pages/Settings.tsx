import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Cloud, Globe, Info, Sliders } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { CloudSettingsTab } from '@/components/settings/CloudSettingsTab';
import { PlaybackSettingsTab } from '@/components/settings/PlaybackSettingsTab';
import { NetworkSettingsTab } from '@/components/settings/NetworkSettingsTab';
import { SystemSettingsTab } from '@/components/settings/SystemSettingsTab';

import { SubscriptionSettings } from '@/components/Subscriptions';
import {Diagnostics} from '@/components/settings/Diagnostics';
import {Activity,Monitor,HardDrive,Layers,Search} from 'lucide-react';

const categories=[
  ['cloud','云盘与媒体库',Cloud,'AList WebDAV 扫描 账号 目录'],
  ['feeds','片源管理',Layers,'订阅 服务器 M3U JSON Jellyfin Emby Plex'],
  ['playback','播放器与画质',Sliders,'内核 MPV 硬解 GPU HDR SDR RIFE 插帧 补帧 RTX 声音 音频 外置 夸克 极速 锁定原画'],
  ['buffer','缓冲与连播',HardDrive,'预读 缓存 内存 磁盘 自动跳过 片头 片尾 下一集 预热'],
  ['desktop','外观与快捷键',Monitor,'主题 桌面 动画 流光 托盘 老板键'],
  ['network','网络与 TMDB',Globe,'代理 加速 海报 刮削 API Key'],
  ['system','系统与更新',Info,'版本 备份 数据目录 恢复 升级'],
  ['diagnostics','诊断中心',Activity,'环境 空间 组件 日志 报告 连接 检测']
] as const;
type SettingsTab=typeof categories[number][0];

export const Settings: React.FC = () => {
  const [params,setParams]=useSearchParams();
  const active=categories.find(c=>c[0]===params.get('tab'))||categories[0];
  const tab=active[0];
  const [query,setQuery]=useState('');
  const matches=categories.filter(([,name,,keywords])=>query.toLowerCase().trim().split(/\s+/).every(q=>(name+' '+keywords).toLowerCase().includes(q)));
  const page=React.useRef<HTMLDivElement>(null);
  const field=React.useRef<HTMLInputElement>(null);
  useEffect(()=>{
    if(page.current)page.current.scrollTop=0;
    setQuery('');
  },[tab]);
  function switchTab(id:SettingsTab){
    setQuery('');
    setParams({tab:id});
    page.current?.scrollTo(0,0);
  }
  const { appVersion, sources, settings, updateState, alistStatus, refreshAlistStatus } = useApp();

  const webdavSources = sources.filter((s) => s.type === 'webdav');
  const alistOnline = alistStatus?.state === 'running' || alistStatus?.state === 'external';

  useEffect(() => {
    void refreshAlistStatus();
  }, [refreshAlistStatus]);

  return (
    <div ref={page} className="settings-center flex-1 overflow-y-auto bg-[#0C0D11]">
      <div className="settings-layout">
        <nav aria-label="设置分类" className="settings-nav">
          <h1>设置</h1>
          <div className="settings-search"><Search size={15}/><input type="search" placeholder="搜索设置" aria-label="搜索设置" ref={field} value={query}
            onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{
              if(e.nativeEvent.isComposing)return;
              if(e.key==='Escape')setQuery('');
              if(e.key==='Enter'&&matches.length)switchTab(matches[0][0]);
            }}/></div>
          <div className="category-list">
            {matches.map(([id,label,Icon])=><button key={id} aria-current={tab===id?'page':undefined} onClick={()=>switchTab(id)}>
              <Icon size={17}/>{label}</button>)}
            {!matches.length && <button onClick={()=>setQuery('')}>没有匹配项，清空搜索</button>}
          </div>
        </nav>
        <div className="min-w-0 space-y-5">
          <header className="settings-heading"><h2>{active[1]}</h2><small>PrismPlay · v{appVersion}</small></header>
        {tab === 'system' && (        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            onClick={() => switchTab('cloud')}
            className="p-3.5 rounded-2xl cinema-card hover:border-white/15 text-left transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-zinc-400">本机 Alist</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  alistOnline ? 'bg-emerald-400' : 'bg-zinc-600'
                }`}
              />
            </div>
            <div className="text-xs font-semibold text-zinc-100 mt-1.5 truncate">
              {alistOnline ? '运行中 · 5244' : '未运行'}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
              已配置 {webdavSources.length} 个云盘源
            </div>
          </button>

          <button
            onClick={() => switchTab('network')}
            className="p-3.5 rounded-2xl cinema-card hover:border-white/15 text-left transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-zinc-400">网络代理</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  settings.proxyUrl ? 'bg-sky-400' : 'bg-zinc-600'
                }`}
              />
            </div>
            <div className="text-xs font-semibold text-zinc-100 mt-1.5 truncate">
              {settings.proxyUrl==='direct'?'直连':settings.proxyUrl?'手动代理':'跟随系统'}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
              用于 TMDB 刮削与更新加速
            </div>
          </button>

          <button
            onClick={() => switchTab('network')}
            className="p-3.5 rounded-2xl cinema-card hover:border-white/15 text-left transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-zinc-400">TMDB 海报墙</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  settings.tmdbApiKey ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
            </div>
            <div className="text-xs font-semibold text-zinc-100 mt-1.5 truncate">
              {settings.tmdbApiKey ? '已配置 API Key' : '待填写 API Key'}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
              海报与剧照自动本地缓存
            </div>
          </button>

          <button
            onClick={() => switchTab('system')}
            className="p-3.5 rounded-2xl cinema-card hover:border-white/15 text-left transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-zinc-400">当前版本</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  updateState.status === 'available' || updateState.status === 'downloaded'
                    ? 'bg-sky-400 animate-pulse'
                    : 'bg-emerald-400'
                }`}
              />
            </div>
            <div className="text-xs font-semibold text-zinc-100 mt-1.5 tabular-nums">
              v{appVersion}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
              {updateState.status === 'available'
                ? `发现新版本 v${updateState.version}`
                : updateState.status === 'downloaded'
                ? `v${updateState.version} 已就绪`
                : '支持应用内一键更新'}
            </div>
          </button>
        </div>

        )}
        {tab === 'cloud' && <CloudSettingsTab />}
        {tab === 'feeds' && <SubscriptionSettings />}
        {(tab==='playback'||tab==='buffer'||tab==='desktop') && <PlaybackSettingsTab section={tab}/>}
        {tab==='diagnostics' && <Diagnostics/>}
        {tab === 'network' && <NetworkSettingsTab />}
        {tab === 'system' && <SystemSettingsTab />}
        </div>
      </div>
    </div>
  );
};
