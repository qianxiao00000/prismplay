import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Film, Play, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { formatDuration } from '@/utils/format';

export const MiniPlayerBar: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { activePlayback, setActivePlayback, isMiniMode } = useApp();

  if (!activePlayback || location.pathname === '/player' || isMiniMode) {
    return null;
  }

  const currentRoute = activePlayback.routes[activePlayback.routeIndex] || activePlayback.routes[0];
  const currentEpisode = currentRoute?.episodes[activePlayback.episodeIndex];
  const progressPct =
    activePlayback.duration && activePlayback.duration > 0
      ? Math.min(100, Math.round(((activePlayback.currentTime || 0) / activePlayback.duration) * 100))
      : 0;

  return (
    <div className="h-14 shrink-0 px-4 bg-[#17171c]/95 backdrop-blur-xl border-t border-white/[0.08] flex items-center justify-between gap-4 z-30">
      <button
        onClick={() => navigate('/player')}
        className="flex items-center gap-3 flex-1 min-w-0 text-left group"
      >
        <div className="w-10 h-10 rounded-lg overflow-hidden bg-white/[0.06] shrink-0 flex items-center justify-center relative">
          {activePlayback.poster ? (
            <img
              src={activePlayback.poster}
              alt={activePlayback.title}
              className="w-full h-full object-cover"
            />
          ) : (
            <Film className="w-5 h-5 text-sky-400" />
          )}
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
            <Play className="w-4 h-4 text-white fill-white" />
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-zinc-100 truncate group-hover:text-sky-300 transition-colors">
              {activePlayback.title}
            </span>
            {currentEpisode && (
              <span className="text-[11px] px-1.5 py-0.5 rounded bg-white/[0.07] text-zinc-300 shrink-0">
                {currentEpisode.title}
              </span>
            )}
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="flex-1 max-w-xs h-1 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-sky-400 to-cyan-300 rounded-full transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="text-[11px] text-zinc-400 tabular-nums">
              {formatDuration(activePlayback.currentTime)} / {formatDuration(activePlayback.duration)}
            </span>
          </div>
        </div>
      </button>

      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={() => navigate('/player')}
          className="h-8 px-3.5 rounded-full bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          返回播放页
        </button>
        <button
          onClick={() => setActivePlayback(null)}
          title="关闭迷你播放条"
          className="w-8 h-8 rounded-full text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
