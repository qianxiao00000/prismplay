import React from 'react';
import { Film, Play } from 'lucide-react';
import { AggregatedMediaItem, HistoryItem } from '@/types/media';
import { formatRemainingMinutes } from '@/utils/format';

export const ContinueWatchCard: React.FC<{
  item: HistoryItem;
  onResume: (item: HistoryItem) => void;
}> = ({ item, onResume }) => {
  const pct =
    item.duration > 0 ? Math.min(100, Math.max(2, Math.round((item.currentTime / item.duration) * 100))) : 5;
  const epLabel = item.episodeNumber
    ? `第 ${item.episodeNumber} 集`
    : item.episodeTitle || '正片';

  return (
    <button
      onClick={() => onResume(item)}
      className="group w-64 shrink-0 rounded-xl overflow-hidden glass-surface hover:border-sky-400/40 text-left transition-all hover:-translate-y-0.5"
    >
      <div className="relative h-36 bg-zinc-900 overflow-hidden">
        {item.poster ? (
          <img
            src={item.poster}
            alt={item.title}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-900">
            <Film className="w-8 h-8 text-zinc-600" />
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />

        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
          <div className="w-11 h-11 rounded-full bg-sky-500/90 text-white flex items-center justify-center shadow-glow">
            <Play className="w-5 h-5 fill-white ml-0.5" />
          </div>
        </div>

        <div className="absolute bottom-2.5 left-3 right-3">
          <div className="text-xs font-semibold text-white truncate">{item.title}</div>
          <div className="text-[11px] text-zinc-300 mt-0.5 truncate">
            {epLabel} · {formatRemainingMinutes(item.currentTime, item.duration)}
          </div>
        </div>

        {/* 底部播放进度条 */}
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
          <div
            className="h-full bg-gradient-to-r from-sky-400 to-cyan-300"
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
      <div className="relative aspect-[2/3] w-full rounded-xl overflow-hidden bg-zinc-900 border border-white/[0.07] group-hover:border-sky-400/50 transition-all group-hover:-translate-y-1 shadow-sm">
        {media.poster ? (
          <img
            src={media.poster}
            alt={media.title}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-800/80 to-zinc-900 text-zinc-600 p-3">
            <Film className="w-7 h-7" />
            <span className="text-[11px] text-center line-clamp-2 text-zinc-500">{media.title}</span>
          </div>
        )}

        {/* 顶部角标：清晰度 / 多源数量 */}
        <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
          {media.quality && (
            <span className="px-1.5 py-0.5 rounded bg-black/65 backdrop-blur-md text-[10px] font-medium text-sky-300 border border-white/10">
              {media.quality}
            </span>
          )}
          {media.sourceNames.length > 1 && (
            <span className="px-1.5 py-0.5 rounded bg-sky-500/80 text-[10px] font-medium text-white ml-auto">
              {media.sourceNames.length} 源
            </span>
          )}
        </div>

        {/* 底部备注 */}
        {media.remark && (
          <div className="absolute bottom-0 left-0 right-0 px-2.5 py-1.5 bg-gradient-to-t from-black/90 to-transparent">
            <span className="text-[11px] text-zinc-200 truncate block">{media.remark}</span>
          </div>
        )}
      </div>

      <div className="mt-2 px-0.5">
        <div className="text-xs font-medium text-zinc-100 truncate group-hover:text-sky-300 transition-colors">
          {media.title}
        </div>
        <div className="text-[11px] text-zinc-500 truncate mt-0.5">
          {[media.year, media.type, media.sourceName].filter(Boolean).join(' · ')}
        </div>
      </div>
    </button>
  );
};
