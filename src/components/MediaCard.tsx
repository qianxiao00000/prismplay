import {viewingPlan} from '@shared/viewing';
import React from 'react';
import { Film, Play } from 'lucide-react';
import { AggregatedMediaItem, HistoryItem } from '@/types/media';
import { formatRemainingMinutes } from '@/utils/format';

export const ContinueWatchCard: React.FC<{
  item: HistoryItem;
  onResume: (item: HistoryItem) => void;
}> = ({ item, onResume }) => {
  const route=item.routes?.find(r=>r.id===item.routeId);
  const plan=viewingPlan(route,item);
  const pct =
    item.duration > 0
      ? Math.min(100, Math.max(2, Math.round((item.currentTime / item.duration) * 100)))
      : 5;
  const epLabel = item.episodeNumber
    ? `第 ${item.episodeNumber} 集`
    : item.episodeTitle || '正片';
  const thumb = item.backdropUrl || item.poster;

  return (
    <button
      onClick={() => onResume(item)}
      className="group w-[clamp(268px,24vw,400px)] shrink-0 rounded-2xl overflow-hidden cinema-card hover:border-sky-400/40 text-left transition-all duration-200 hover:-translate-y-0.5"
    >
      <div className="relative aspect-video bg-zinc-900 overflow-hidden">
        {thumb ? (
          <img
            src={thumb}
            alt={item.title}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-950">
            <Film className="w-8 h-8 text-zinc-600" />
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-[#0C0D11] via-[#0C0D11]/25 to-transparent" />

        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
          <div className="w-11 h-11 rounded-full bg-white/95 text-zinc-950 flex items-center justify-center shadow-2xl scale-95 group-hover:scale-100 transition-transform">
            <Play className="w-5 h-5 fill-zinc-950 ml-0.5" />
          </div>
        </div>

        <div className="absolute bottom-3 left-3.5 right-3.5">
          <div className="text-[13px] font-semibold text-white truncate drop-shadow">
            {item.title}
          </div>
          <div className="text-[11px] text-zinc-300/90 mt-0.5 truncate tabular-nums">
            {plan.next?'接下来 · '+route?.episodes[plan.index]?.title:plan.complete?'已看完 · 重新播放':epLabel+' · '+formatRemainingMinutes(item.currentTime,item.duration)}
          </div>
        </div>

        {/* 底部发光进度条 */}
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
          <div
            className="h-full bg-gradient-to-r from-sky-400 to-cyan-300 shadow-[0_0_8px_rgba(56,189,248,0.85)]"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    </button>
  );
};

export const MediaPosterCard: React.FC<{
  media: AggregatedMediaItem;
  onClick: (media: AggregatedMediaItem) => void;
}> = ({ media, onClick }) => {
  return (
    <button
      onClick={() => onClick(media)}
      className="group flex flex-col text-left focus:outline-none"
    >
      <div className="relative aspect-[2/3] w-full rounded-2xl overflow-hidden cinema-card group-hover:border-sky-400/45 transition-all duration-200 group-hover:-translate-y-1">
        {media.poster ? (
          <img
            src={media.poster}
            alt={media.title}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-800/80 to-zinc-950 text-zinc-600 p-3">
            <Film className="w-7 h-7" />
            <span className="text-[11px] text-center line-clamp-2 text-zinc-400">{media.title}</span>
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-60 group-hover:opacity-90 transition-opacity" />

        {media.quality && (
          <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md bg-black/65 backdrop-blur-md text-[10px] font-medium text-sky-200 border border-white/10">
            {media.quality}
          </span>
        )}
      </div>

      <div className="mt-2.5 px-0.5">
        <div className="text-[13px] font-medium text-zinc-100 truncate group-hover:text-sky-300 transition-colors">
          {media.title}
        </div>
        <div className="text-[11px] text-zinc-500 truncate mt-0.5">
          {[media.year, media.type, media.sourceName].filter(Boolean).join(' · ')}
        </div>
      </div>
    </button>
  );
};
