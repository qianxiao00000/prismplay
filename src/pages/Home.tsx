import React, { useEffect, useState } from 'react';
import { Clock, Compass, RefreshCw } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { AggregatedMediaItem, HistoryItem } from '@/types/media';
import { EmptyOnboarding } from '@/components/EmptyOnboarding';
import { ContinueWatchCard, MediaPosterCard } from '@/components/MediaCard';
import { SkeletonGrid } from '@/components/SkeletonGrid';

export const Home: React.FC = () => {
  const { sources, history, openDetail, openPlayer } = useApp();
  const [catalog, setCatalog] = useState<AggregatedMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [failedCount, setFailedCount] = useState(0);

  const enabledSources = sources.filter((s) => s.enabled);

  const loadCatalog = async () => {
    if (enabledSources.length === 0 || !window.prismApi) {
      setCatalog([]);
      setFailedCount(0);
      return;
    }
    setLoading(true);
    try {
      const res = await window.prismApi.sources.fetchHome();
      setCatalog(res.items || []);
      setFailedCount(res.failedCount || 0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
  }, [enabledSources.length]);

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
                  id: `${item.mediaKey}_resume`,
                  title: item.episodeTitle || '正片',
                  url: item.streamUrl,
                  episodeNumber: item.episodeNumber,
                  index: 0,
                },
              ],
            },
          ];

    const routeIdx = Math.max(
      0,
      routes.findIndex((r) => r.id === item.routeId)
    );
    const epIdx = Math.min(
      Math.max(0, item.episodeIndex),
      Math.max(0, (routes[routeIdx]?.episodes.length || 1) - 1)
    );

    openPlayer({
      mediaKey: item.mediaKey,
      title: item.title,
      poster: item.poster,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      vodId: item.vodId,
      routes,
      routeIndex: routeIdx,
      episodeIndex: epIdx,
      resumeTime: item.currentTime,
      currentTime: item.currentTime,
      duration: item.duration,
      type: item.type,
      year: item.year,
      remark: item.remark,
    });
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-5 space-y-7">
      {/* 第一屏固定：「继续观看」横栏 */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-zinc-100">继续观看</h2>
          </div>
          {history.length > 0 && (
            <span className="text-xs text-zinc-500">点击卡片直接断点续播</span>
          )}
        </div>

        {history.length > 0 ? (
          <div className="flex gap-3.5 overflow-x-auto pb-2">
            {history.slice(0, 12).map((item) => (
              <ContinueWatchCard
                key={item.mediaKey}
                item={item}
                onResume={handleResumeHistory}
              />
            ))}
          </div>
        ) : (
          <div className="h-24 rounded-xl glass-surface flex items-center justify-center text-xs text-zinc-500">
            暂无播放进度记录，开始观影后将自动在此展示续播卡片
          </div>
        )}
      </section>

      {/* 未添加片源时展示首次打开极简欢迎引导 */}
      {enabledSources.length === 0 ? (
        <EmptyOnboarding />
      ) : (
        <section>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <Compass className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-zinc-100">最新片源聚合</h2>
              {failedCount > 0 && (
                <span className="text-xs text-zinc-500">
                  （{failedCount} 个片源暂未响应，已自动跳过）
                </span>
              )}
            </div>
            <button
              onClick={() => void loadCatalog()}
              disabled={loading}
              className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs text-zinc-300 flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新片库
            </button>
          </div>

          {loading ? (
            <SkeletonGrid count={12} />
          ) : catalog.length === 0 ? (
            <div className="py-16 text-center text-xs text-zinc-500 rounded-2xl glass-surface">
              当前已启用片源暂未返回列表数据，可在顶部搜索框直接检索或前往设置检查片源接口。
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
              {catalog.map((media) => (
                <MediaPosterCard
                  key={`${media.mediaKey}_${media.vodId}`}
                  media={media}
                  onClick={openDetail}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
