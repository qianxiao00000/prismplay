import React from 'react';
import { RefreshCw, Signal, X } from 'lucide-react';
import { RouteItem, RouteSpeedResult } from '@/types/media';
import { getLatencyBadgeInfo } from '@/utils/format';

interface SourceEpisodePanelProps {
  open: boolean;
  onClose: () => void;
  routes: RouteItem[];
  routeIndex: number;
  episodeIndex: number;
  watchedEpisodes: number[];
  speedMap: Record<string, RouteSpeedResult>;
  testingSpeed: boolean;
  onRetestSpeed: () => void;
  onSelectRoute: (idx: number) => void;
  onSelectEpisode: (idx: number) => void;
}

export const SourceEpisodePanel: React.FC<SourceEpisodePanelProps> = ({
  open,
  onClose,
  routes,
  routeIndex,
  episodeIndex,
  watchedEpisodes,
  speedMap,
  testingSpeed,
  onRetestSpeed,
  onSelectRoute,
  onSelectEpisode,
}) => {
  if (!open) return null;

  const currentRoute = routes[routeIndex] || routes[0];
  const episodes = currentRoute?.episodes || [];
  const watchedSet = new Set(watchedEpisodes);

  return (
    <aside className="w-80 shrink-0 h-full bg-[#16161a]/95 backdrop-blur-2xl border-l border-white/[0.08] flex flex-col z-20">
      <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Signal className="w-4 h-4 text-sky-400" />
          <span className="text-xs font-semibold text-zinc-100">线路与选集</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={onRetestSpeed}
            disabled={testingSpeed}
            title="重新测速全部线路"
            className="px-2 py-1 rounded-md text-[11px] text-zinc-300 hover:bg-white/[0.08] flex items-center gap-1 disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${testingSpeed ? 'animate-spin' : ''}`} />
            测速
          </button>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 线路列表（含实时 TTFB 绿/黄/红延迟徽章） */}
      <div className="p-3 border-b border-white/[0.07]">
        <div className="text-[11px] text-zinc-400 mb-2 flex items-center justify-between">
          <span>切换线路（自动序号对齐并续播）</span>
          <span className="text-zinc-500">{routes.length} 条</span>
        </div>
        <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
          {routes.map((route, idx) => {
            const active = idx === routeIndex;
            const speed = speedMap[route.id];
            const badge = getLatencyBadgeInfo(speed?.latencyMs, speed?.ok);
            return (
              <button
                key={route.id}
                onClick={() => onSelectRoute(idx)}
                className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-2 border transition-all ${
                  active
                    ? 'bg-sky-500/15 border-sky-400/50 text-sky-100'
                    : 'bg-white/[0.03] border-white/[0.06] text-zinc-300 hover:bg-white/[0.07]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">
                    {route.sourceName} · {route.routeName}
                  </div>
                  <div className="text-[10px] text-zinc-500 mt-0.5">
                    共 {route.episodes.length} 集 {route.quality ? `· ${route.quality}` : ''}
                  </div>
                </div>
                <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-black/40 border border-white/[0.06] shrink-0">
                  <span className={`w-1.5 h-1.5 rounded-full ${badge.dotClass}`} />
                  <span className={`text-[10px] font-mono tabular-nums ${badge.textClass}`}>
                    {badge.label}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 分集三态格子：未看（普通深灰）、正在看（主题色高亮边框）、已看完（文字半透明变暗） */}
      <div className="flex-1 overflow-y-auto p-3">
        <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-2.5">
          <span>选集（共 {episodes.length} 集）</span>
          <div className="flex items-center gap-2 text-[10px] text-zinc-500">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-sm bg-sky-400" />
              正在看
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-sm bg-zinc-700" />
              已看完
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {episodes.map((ep, idx) => {
            const isPlaying = idx === episodeIndex;
            const isWatched = !isPlaying && watchedSet.has(idx);

            let stateClass =
              'bg-white/[0.05] border-white/[0.06] text-zinc-200 hover:bg-white/[0.1] hover:border-white/[0.14]';
            if (isPlaying) {
              stateClass =
                'bg-sky-500/20 border-sky-400 text-sky-200 font-semibold shadow-[0_0_12px_rgba(56,189,248,0.2)]';
            } else if (isWatched) {
              stateClass =
                'bg-white/[0.02] border-white/[0.04] text-zinc-500/60 hover:bg-white/[0.06] hover:text-zinc-300';
            }

            return (
              <button
                key={ep.id}
                onClick={() => onSelectEpisode(idx)}
                title={ep.title}
                className={`px-2 py-2 rounded-lg border text-xs truncate transition-all ${stateClass}`}
              >
                {ep.title}
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
};
