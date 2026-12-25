import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Cloud, Globe, Info, Sliders } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { CloudSettingsTab } from '@/components/settings/CloudSettingsTab';
import { PlaybackSettingsTab } from '@/components/settings/PlaybackSettingsTab';
import { NetworkSettingsTab } from '@/components/settings/NetworkSettingsTab';
import { SystemSettingsTab } from '@/components/settings/SystemSettingsTab';

import { SubscriptionSettings } from '@/components/Subscriptions';
type SettingsTab = 'feeds' | 'cloud' | 'playback' | 'network' | 'system';

export const Settings: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as SettingsTab) || 'cloud';
  const [tab, setTab] = useState<SettingsTab>(
    ['feeds', 'cloud', 'playback', 'network', 'system'].includes(initialTab) ? initialTab : 'cloud'
  );

  useEffect(()=>setTab(initialTab),[initialTab]);
  const { appVersion, sources, settings, updateState, alistStatus, refreshAlistStatus } = useApp();

  const webdavSources = sources.filter((s) => s.type === 'webdav');
  const alistOnline = alistStatus?.state === 'running' || alistStatus?.state === 'external';

  const switchTab = (next: SettingsTab) => {
    setTab(next);
    setSearchParams({ tab: next });
  };

  useEffect(() => {
    void refreshAlistStatus();
  }, [refreshAlistStatus]);

  return (
    <div className="flex-1 overflow-y-auto px-7 py-6 bg-[#0C0D11]">
      <div className="max-w-6xl mx-auto grid gap-6 pb-10 lg:grid-cols-[174px_minmax(0,1fr)] items-start">
        {/* 顶部标题 */}
        <div className="space-y-5 lg:sticky lg:top-0">
          <div>
            <h1 className="text-lg font-semibold text-white tracking-tight">设置</h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              PrismPlay · v{appVersion}
            </p>
          </div>

          <div className="flex flex-wrap lg:flex-col gap-1.5">
            {(
              [
                { id: 'cloud', label: '云盘与媒体库', icon: Cloud },
                { id: 'feeds', label: '片源管理', icon: Globe },
                { id: 'playback', label: '播放与桌面', icon: Sliders },
                { id: 'network', label: '网络与 TMDB', icon: Globe },
                { id: 'system', label: '系统与更新', icon: Info },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => switchTab(item.id)}
                  className={`px-3 py-3 rounded-lg text-sm font-medium flex items-center gap-3 transition-all ${
                    tab === item.id
                      ? 'bg-sky-500 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-w-0 space-y-5">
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
              {settings.proxyUrl || '系统直连'}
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
        {tab === 'playback' && <PlaybackSettingsTab />}
        {tab === 'network' && <NetworkSettingsTab />}
        {tab === 'system' && <SystemSettingsTab />}
        </div>
      </div>
    </div>
  );
};
