import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search as SearchIcon, SlidersHorizontal, Sparkles } from 'lucide-react';
import { libraryItemToMedia, useApp } from '@/context/AppContext';
import { AggregatedMediaItem } from '@/types/media';
import { MediaPosterCard } from '@/components/MediaCard';
import { SkeletonGrid } from '@/components/SkeletonGrid';
import { fuzzyMatchChinese } from '@/utils/chinese';

export const Search: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') || '';

  const {
    sources,
    libraryItems,
    selectedSourceIds,
    searchHistory,
    addSearchHistory,
    openDetail,
    openLibraryDetail,
  } = useApp();

  const [inputValue, setInputValue] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<AggregatedMediaItem[]>([]);
  const [failedSources, setFailedSources] = useState<
    Array<{ id: string; name: string; reason: string }>
  >([]);
  const [totalSources, setTotalSources] = useState(0);
  const [selectedType, setSelectedType] = useState<string>('全部');
  const [selectedQuality, setSelectedQuality] = useState<string>('全部');

  const runSearch = async (kw: string) => {
    const trimmed = kw.trim();
    if (!trimmed || !window.prismApi) return;
    setLoading(true);
    setSelectedType('全部');
    setSelectedQuality('全部');
    try {
      const res = await window.prismApi.sources.search(
        trimmed,
        selectedSourceIds.length > 0 ? selectedSourceIds : undefined
      );
      setResults(res.items || []);
      setFailedSources(res.failedSources || []);
      setTotalSources(res.totalSources || 0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const q = searchParams.get('q') || '';
    setInputValue(q);
    if (q.trim()) {
      void runSearch(q);
    }
  }, [searchParams, selectedSourceIds]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    await addSearchHistory(trimmed);
    setSearchParams({ q: trimmed });
  };

  const typeOptions = useMemo(() => {
    const set = new Set<string>(['全部']);
    results.forEach((r) => {
      if (r.type) set.add(r.type);
    });
    return Array.from(set);
  }, [results]);

  const qualityOptions = useMemo(() => {
    const set = new Set<string>(['全部']);
    results.forEach((r) => {
      if (r.quality) set.add(r.quality);
    });
    return Array.from(set);
  }, [results]);

  const filteredResults = useMemo(() => {
    return results.filter((item) => {
      if (selectedType !== '全部' && item.type !== selectedType) return false;
      if (selectedQuality !== '全部' && item.quality !== selectedQuality) return false;
      if (initialQuery && !fuzzyMatchChinese(item.title, initialQuery) && item.routes.length === 0) {
        return false;
      }
      return true;
    });
  }, [results, selectedType, selectedQuality, initialQuery]);

  // 本地 WebDAV 影院海报墙毫秒级离线模糊秒搜（支持简繁、原名、题材、演员）
  const matchedLibraryItems = useMemo(() => {
    const kw = initialQuery.trim();
    if (!kw) return [];
    return libraryItems.filter((item) => {
      const hay = [
        item.title,
        item.originalTitle,
        item.year,
        ...(item.genres || []),
        ...(item.cast || []).map((c) => c.name),
      ]
        .filter(Boolean)
        .join(' ');
      return fuzzyMatchChinese(hay, kw);
    });
  }, [libraryItems, initialQuery]);

  const enabledCount = sources.filter((s) => s.enabled).length;

  return (
    <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
      {/* 搜索输入与历史标签 */}
      <form onSubmit={(e) => void handleSubmit(e)} className="flex gap-2.5 max-w-2xl">
        <div className="flex-1 flex items-center px-4 h-10 rounded-xl bg-white/[0.05] border border-white/[0.08] focus-within:border-sky-400/50">
          <SearchIcon className="w-4 h-4 text-zinc-400 mr-2.5" />
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder="输入影片名、剧集名（自动多源并发聚合、支持简繁体匹配）…"
            className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="px-5 h-10 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-sm font-medium transition-colors shrink-0"
        >
          聚合搜索
        </button>
      </form>

      {!initialQuery && searchHistory.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-zinc-500">最近搜索：</span>
          {searchHistory.map((kw) => (
            <button
              key={kw}
              onClick={() => setSearchParams({ q: kw })}
              className="px-3 py-1 rounded-full text-xs bg-white/[0.05] hover:bg-sky-500/20 hover:text-sky-200 text-zinc-300 border border-white/[0.07]"
            >
              {kw}
            </button>
          ))}
        </div>
      )}

      {/* 温和灰字状态与二次筛选栏 */}
      {initialQuery && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-zinc-300">
              关键词 <span className="text-sky-300 font-medium">「{initialQuery}」</span> 共聚合{' '}
              <span className="text-zinc-100 font-semibold">{filteredResults.length}</span> 部影片
              {totalSources > 0 && (
                <span className="text-zinc-500 ml-2">（已并发检索 {totalSources} 个片源）</span>
              )}
            </div>
            {/* 温和容错灰字提示：绝不弹窗打断 */}
            {failedSources.length > 0 && (
              <div
                className="text-zinc-500"
                title={failedSources.map((f) => `${f.name}: ${f.reason}`).join('\n')}
              >
                {failedSources.length} 个片源超时或未响应（已静默忽略）
              </div>
            )}
          </div>

          {results.length > 0 && (
            <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl glass-surface text-xs">
              <div className="flex items-center gap-1.5 text-zinc-400">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>类型：</span>
                <div className="flex flex-wrap gap-1">
                  {typeOptions.map((t) => (
                    <button
                      key={t}
                      onClick={() => setSelectedType(t)}
                      className={`px-2.5 py-1 rounded-full transition-colors ${
                        selectedType === t
                          ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                          : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-zinc-400">
                <span>清晰度：</span>
                <div className="flex flex-wrap gap-1">
                  {qualityOptions.map((q) => (
                    <button
                      key={q}
                      onClick={() => setSelectedQuality(q)}
                      className={`px-2.5 py-1 rounded-full transition-colors ${
                        selectedQuality === q
                          ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/50'
                          : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 本地 WebDAV 影院海报墙秒搜结果 */}
      {initialQuery && matchedLibraryItems.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2 text-xs text-zinc-200 font-semibold">
            <Sparkles className="w-3.5 h-3.5 text-sky-400" />
            <span>个人云盘海报墙匹配（{matchedLibraryItems.length} 部）</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {matchedLibraryItems.map((item) => (
              <MediaPosterCard
                key={item.id}
                media={libraryItemToMedia(item)}
                onClick={() => openLibraryDetail(item)}
              />
            ))}
          </div>
        </section>
      )}

      {/* 结果区域 */}
      {enabledCount === 0 && matchedLibraryItems.length === 0 ? (
        <div className="py-16 text-center text-xs text-zinc-500 rounded-2xl glass-surface">
          当前尚未启用任何片源，请先前往「设置 → 片源管理」添加或导入片源配置。
        </div>
      ) : loading ? (
        <SkeletonGrid count={12} />
      ) : initialQuery && filteredResults.length === 0 && matchedLibraryItems.length === 0 ? (
        <div className="py-16 text-center text-xs text-zinc-500 rounded-2xl glass-surface">
          未找到与「{initialQuery}」匹配的影片，请尝试精简关键词或调整筛选条件。
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
          {filteredResults.map((media) => (
            <MediaPosterCard
              key={`${media.mediaKey}_${media.vodId}`}
              media={media}
              onClick={openDetail}
            />
          ))}
        </div>
      )}
    </div>
  );
};
