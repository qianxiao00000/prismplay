import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Film, Play, Search as SearchIcon, Sparkles, Star, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { fuzzyMatchChinese } from '@/utils/chinese';

export const Search: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') || '';

  const { libraryItems, searchHistory, addSearchHistory, openLibraryDetail } = useApp();
  const [input, setInput] = useState(initialQuery);
  const [typeFilter, setTypeFilter] = useState<'all' | 'movie' | 'tv'>('all');

  const query = (searchParams.get('q') || input).trim();

  const handleSubmit = async (kw?: string) => {
    const target = (kw ?? input).trim();
    setInput(target);
    if (target) {
      setSearchParams({ q: target });
      await addSearchHistory(target);
    } else {
      setSearchParams({});
    }
  };

  const results = useMemo(() => {
    if (!query) return [];
    return libraryItems.filter((item) => {
      if (typeFilter !== 'all' && item.mediaType !== typeFilter) return false;
      const fields = [
        item.title,
        item.originalTitle || '',
        item.year || '',
        ...(item.genres || []),
        ...(item.cast || []).map((c) => c.name),
        ...item.episodes.map((ep) => ep.title),
      ];
      return fields.some((f) => fuzzyMatchChinese(f, query));
    });
  }, [libraryItems, query, typeFilter]);

  return (
    <div className="flex-1 overflow-y-auto px-7 py-6 space-y-6 bg-[#0C0D11]">
      {/* 居中搜索头 */}
      <div className="max-w-2xl mx-auto space-y-3">
        <div className="flex items-center h-11 px-4 rounded-2xl cinema-card focus-within:border-sky-400/50 transition-colors">
          <SearchIcon className="w-4 h-4 text-zinc-400 mr-3 shrink-0" />
          <input
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setSearchParams(e.target.value.trim() ? { q: e.target.value.trim() } : {});
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSubmit();
            }}
            placeholder="输入片名、原名、演员、题材或年份（支持简繁体）…"
            className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          {input && (
            <button
              onClick={() => {
                setInput('');
                setSearchParams({});
              }}
              className="p-1 text-zinc-400 hover:text-zinc-200"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {searchHistory.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-zinc-500 mr-1">最近：</span>
            {searchHistory.slice(0, 5).map((kw) => (
              <button
                key={kw}
                onClick={() => void handleSubmit(kw)}
                className="px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-sky-500/20 hover:text-sky-200 text-zinc-300 border border-white/[0.06] transition-colors"
              >
                {kw}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 结果区 */}
      {query ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-xs text-zinc-400">
              在海报墙片库中找到{' '}
              <span className="text-sky-300 font-semibold tabular-nums">{results.length}</span>{' '}
              部匹配「{query}」的影片
            </div>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.06]">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'movie', label: '电影' },
                  { id: 'tv', label: '剧集' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTypeFilter(t.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                    typeFilter === t.id
                      ? 'bg-sky-500 text-white font-medium'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {results.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-5">
              {results.map((item) => (
                <button
                  key={item.id}
                  onClick={() => openLibraryDetail(item)}
                  className="group flex flex-col text-left focus:outline-none"
                >
                  <div className="relative aspect-[2/3] w-full rounded-2xl overflow-hidden cinema-card group-hover:border-sky-400/45 transition-all group-hover:-translate-y-1">
                    {item.posterUrl ? (
                      <img
                        src={item.posterUrl}
                        alt={item.title}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-zinc-900 p-3 text-center">
                        <Film className="w-7 h-7 text-zinc-600" />
                        <span className="text-xs text-zinc-400 line-clamp-2">{item.title}</span>
                      </div>
                    )}
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/30">
                      <div className="w-10 h-10 rounded-full bg-white/90 text-zinc-950 flex items-center justify-center">
                        <Play className="w-4 h-4 fill-zinc-950 ml-0.5" />
                      </div>
                    </div>
                    {item.rating && item.rating > 0 ? (
                      <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-black/65 text-[10px] font-semibold text-amber-300 flex items-center gap-0.5">
                        <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                        {item.rating.toFixed(1)}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-2 px-0.5">
                    <div className="text-[13px] font-medium text-zinc-100 truncate group-hover:text-sky-300">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                      {[item.year, item.mediaType === 'tv' ? `${item.episodes.length} 集` : '电影']
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="py-20 rounded-2xl cinema-card flex flex-col items-center justify-center gap-2 text-zinc-400">
              <Sparkles className="w-7 h-7 text-zinc-600" />
              <div className="text-sm text-zinc-300">未找到与「{query}」匹配的影片</div>
              <div className="text-xs text-zinc-500">
                可尝试缩短关键词，或先在首页点击「扫描更新」同步最新网盘影片
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="py-20 text-center text-xs text-zinc-500">
          输入任意片名、演员或年份，瞬间检索你的云盘海报墙（共 {libraryItems.length} 部影片）
        </div>
      )}
    </div>
  );
};
