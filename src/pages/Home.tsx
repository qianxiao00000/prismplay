import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Compass, Globe, RefreshCw } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { AggregatedMediaItem, HistoryItem } from '@/types/media';
import { EmptyOnboarding } from '@/components/EmptyOnboarding';
import { ContinueWatchCard, MediaPosterCard } from '@/components/MediaCard';
import { SkeletonGrid } from '@/components/SkeletonGrid';

export const Home: React.FC = () => {
  const navigate = useNavigate();
  const { sources, history, openDetail, openPlayer } = useApp();
  const [catalog, setCatalog] = useState<AggregatedMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [failedCount, setFailedCount] = useState(0);

  const enabledSources = sources.filter((s) => s.enabled);
  const customMainSources = enabledSources.filter(
    (s) => s.type === 'custom_web' && s.role !== 'search_only'
  );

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
        <div className="space-y-6">
          {/* 自定义主站源快捷直达内置浏览器栏 */}
          {customMainSources.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-2.5">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-sky-400" />
                  <h2 className="text-sm font-semibold text-zinc-100">自定义网页源直达</h2>
                </div>
                <span className="text-[11px] text-zinc-500">点击可直接以内置 WebView 浏览</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {customMainSources.map((src) => (
                  <button
                    key={src.id}
                    onClick={() =>
                      navigate(
                        `/web?url=${encodeURIComponent(src.url)}&title=${encodeURIComponent(
                          src.name
                        )}`
                      )
                    }
                    className="px-3.5 py-2 rounded-xl glass-surface hover:bg-sky-500/15 hover:border-sky-400/40 text-xs text-zinc-200 hover:text-sky-100 flex items-center gap-2 transition-all"
                  >
                    <Globe className="w-3.5 h-3.5 text-sky-400" />
                    <span>{src.name}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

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
              <div className="py-14 px-4 text-center text-xs text-zinc-500 rounded-2xl glass-surface space-y-3">
                <p>当前已启用片源暂未提取到标准列表，可在顶部搜索框检索或切换内置浏览器直接访问。</p>
                {customMainSources.length > 0 && (
                  <button
                    onClick={() =>
                      navigate(
                        `/web?url=${encodeURIComponent(
                          customMainSources[0].url
                        )}&title=${encodeURIComponent(customMainSources[0].name)}`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-medium"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    在内置浏览器中打开 {customMainSources[0].name}
                  </button>
                )}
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
        </div>
      )}
    </div>
  );
};
