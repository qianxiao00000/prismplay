import React from 'react';
import {
  Bookmark,
  Clock,
  Download,
  Film,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { FavoriteItem, HistoryItem } from '@/types/media';
import { formatDuration, formatRemainingMinutes } from '@/utils/format';

export const Library: React.FC<{ mode: 'favorites' | 'history' }> = ({ mode }) => {
  const {
    favorites,
    history,
    removeFavorite,
    clearFavorites,
    removeHistory,
    clearHistory,
    refreshStore,
    openDetail,
    openPlayer,
    showToast,
  } = useApp();

  const handleExportBackup = async () => {
    const res = await window.prismApi?.store.exportBackup();
    if (res?.ok) {
      showToast(`已导出 JSON 备份至：${res.filePath}`, 'success');
    }
  };

  const handleImportBackup = async () => {
    const res = await window.prismApi?.store.importBackup();
    if (res?.ok) {
      await refreshStore();
      showToast('已成功恢复备份数据', 'success');
    } else if (res?.message && res.message !== '取消导入') {
      showToast(res.message, 'warning');
    }
  };

  const handleResumeHistory = (item: HistoryItem) => {
    const routes =
      item.routes && item.routes.length > 0
        ? item.routes
        : [
            {
              id: item.routeId,
              sourceId: item.sourceId,
              sourceName: item.sourceName,
              routeName: item.routeName,
              episodes: [
                {
                  id: `${item.mediaKey}_h0`,
                  title: item.episodeTitle || '正片',
                  url: item.streamUrl,
                  episodeNumber: item.episodeNumber,
                  index: 0,
                },
              ],
            },
          ];
    const rIdx = Math.max(
      0,
      routes.findIndex((r) => r.id === item.routeId)
    );
    const epIdx = Math.min(
      Math.max(0, item.episodeIndex),
      Math.max(0, (routes[rIdx]?.episodes.length || 1) - 1)
    );
    openPlayer({
      mediaKey: item.mediaKey,
      title: item.title,
      poster: item.poster,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      vodId: item.vodId,
      routes,
      routeIndex: rIdx,
      episodeIndex: epIdx,
      resumeTime: item.currentTime,
      currentTime: item.currentTime,
      duration: item.duration,
      type: item.type,
      year: item.year,
      remark: item.remark,
    });
  };

  const handleOpenFavorite = (fav: FavoriteItem) => {
    openDetail({
      mediaKey: fav.mediaKey,
      title: fav.title,
      poster: fav.poster,
      sourceId: fav.sourceId,
      sourceName: fav.sourceName,
      vodId: fav.vodId,
      type: fav.type,
      year: fav.year,
      remark: fav.remark,
      sourceNames: [fav.sourceName],
      routes: fav.routes || [],
    });
  };

  const isFav = mode === 'favorites';
  const count = isFav ? favorites.length : history.length;

  return (
    <div className="saved-screen flex-1 overflow-y-auto px-[var(--edge)] py-9 space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {isFav ? (
            <Bookmark className="w-5 h-5 text-sky-400" />
          ) : (
            <Clock className="w-5 h-5 text-sky-400" />
          )}
          <h1 className="text-lg font-semibold text-zinc-100">
            {isFav ? '我的收藏' : '观看历史'}
          </h1>
          <span className="text-xs text-zinc-500">共 {count} 条</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => void handleExportBackup()}
            className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            导出备份
          </button>
          <button
            onClick={() => void handleImportBackup()}
            className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            导入恢复
          </button>
          {count > 0 && (
            <button
              onClick={async () => {
                if (isFav) {
                  await clearFavorites();
                  showToast('已清空收藏夹', 'info');
                } else {
                  await clearHistory();
                  showToast('已清空观看历史', 'info');
                }
              }}
              className="h-8 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/25 text-xs text-rose-300 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              一键清空
            </button>
          )}
        </div>
      </div>

      {count === 0 ? (
        <div className="py-20 rounded-2xl glass-surface text-center text-xs text-zinc-500">
          {isFav ? '收藏夹空空如也，在详情页或播放页点击爱心即可收藏' : '暂无观看历史记录'}
        </div>
      ) : isFav ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(164px,1fr))] gap-x-5 gap-y-7">
          {favorites.map((fav) => (
            <div key={fav.mediaKey} className="group relative flex flex-col">
              <button
                onClick={() => handleOpenFavorite(fav)}
                className="relative aspect-[2/3] w-full rounded-xl overflow-hidden bg-zinc-900 border border-white/[0.07] group-hover:border-sky-400/50 transition-all"
              >
                {fav.poster ? (
                  <img
                    src={fav.poster}
                    alt={fav.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-zinc-600">
                    <Film className="w-8 h-8" />
                  </div>
                )}
              </button>
              <button
                onClick={() => void removeFavorite(fav.mediaKey)}
                title="移除收藏"
                className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-black/70 hover:bg-rose-500 text-zinc-200 hover:text-white opacity-0 group-hover:opacity-100 flex items-center justify-center transition-all"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <div className="mt-2">
                <div className="text-xs font-medium text-zinc-100 truncate">{fav.title}</div>
                <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                  {[fav.year, fav.type, fav.sourceName].filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-2.5">
          {history.map((item) => {
            const pct =
              item.duration > 0
                ? Math.min(100, Math.round((item.currentTime / item.duration) * 100))
                : 0;
            return (
              <div
                key={item.mediaKey}
                className="p-3 rounded-xl glass-surface hover:border-sky-400/30 flex items-center justify-between gap-4 transition-colors"
              >
                <button
                  onClick={() => handleResumeHistory(item)}
                  className="flex items-center gap-3.5 flex-1 min-w-0 text-left group"
                >
                  <div className="w-24 h-14 rounded-lg overflow-hidden bg-zinc-900 shrink-0 relative">
                    {item.poster ? (
                      <img
                        src={item.poster}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-zinc-600">
                        <Film className="w-5 h-5" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                      <Play className="w-4 h-4 text-white fill-white" />
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
                      <div className="h-full bg-sky-400" style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-zinc-100 truncate group-hover:text-sky-300 transition-colors">
                      {item.title}
                    </div>
                    <div className="text-xs text-zinc-400 mt-0.5 truncate">
                      {item.episodeTitle} · {formatRemainingMinutes(item.currentTime, item.duration)}（
                      {formatDuration(item.currentTime)} / {formatDuration(item.duration)}）
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      {item.sourceName} · {new Date(item.updatedAt).toLocaleString()}
                    </div>
                  </div>
                </button>

                <button
                  onClick={() => void removeHistory(item.mediaKey)}
                  title="删除本条记录"
                  className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
