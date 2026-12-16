import React, { useEffect, useState } from 'react';
import { Film, Loader2, Search, Star, X } from 'lucide-react';
import { TmdbSearchCandidate } from '@/types/media';
import { useApp } from '@/context/AppContext';

interface TmdbMatchModalProps {
  open: boolean;
  onClose: () => void;
  itemId: string;
  initialTitle: string;
  initialType?: 'movie' | 'tv';
  onMatched?: () => Promise<void> | void;
}

export const TmdbMatchModal: React.FC<TmdbMatchModalProps> = ({
  open,
  onClose,
  itemId,
  initialTitle,
  initialType,
  onMatched,
}) => {
  const { settings, refreshLibrary, showToast } = useApp();
  const [query, setQuery] = useState(initialTitle);
  const [mediaType, setMediaType] = useState<'all' | 'movie' | 'tv'>(initialType || 'all');
  const [loading, setLoading] = useState(false);
  const [applyingId, setApplyingId] = useState<number | null>(null);
  const [candidates, setCandidates] = useState<TmdbSearchCandidate[]>([]);

  const runSearch = async (kw: string, typeVal: 'all' | 'movie' | 'tv') => {
    if (!kw.trim() || !window.prismApi) return;
    setLoading(true);
    try {
      const list = await window.prismApi.tmdb.search(
        kw.trim(),
        typeVal === 'all' ? undefined : typeVal
      );
      setCandidates(list || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setQuery(initialTitle);
      const t = initialType || 'all';
      setMediaType(t);
      if (settings.tmdbApiKey) {
        void runSearch(initialTitle, t);
      }
    }
  }, [open, initialTitle, initialType, settings.tmdbApiKey]);

  if (!open) return null;

  const handleSelectCandidate = async (candidate: TmdbSearchCandidate) => {
    if (!window.prismApi) return;
    setApplyingId(candidate.id);
    try {
      const res = await window.prismApi.library.rematchTmdb(
        itemId,
        candidate.mediaType,
        candidate.id
      );
      if (res.ok) {
        await refreshLibrary();
        await onMatched?.();
        showToast(`已重新匹配 TMDB：${candidate.title}`, 'success');
        onClose();
      } else {
        showToast(res.message || '重新匹配失败', 'warning');
      }
    } finally {
      setApplyingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl glass-panel shadow-glass p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">手动搜索并重新匹配 TMDB</h3>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              选择正确条目后将立即更新高清海报、剧照、中文简介、演职员与分季分集信息
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!settings.tmdbApiKey ? (
          <div className="py-10 text-center text-xs text-amber-300/90 bg-amber-500/10 rounded-xl border border-amber-400/20">
            请先前往「设置 → 播放与桌面」填写免费 TMDB API Key（可同时配置国内镜像代理）
          </div>
        ) : (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch(query, mediaType);
              }}
              className="flex flex-wrap gap-2"
            >
              <select
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value as 'all' | 'movie' | 'tv')}
                className="h-9 px-3 rounded-lg bg-[#1c1c22] border border-white/[0.08] text-xs text-zinc-100"
              >
                <option value="all">全部</option>
                <option value="movie">电影</option>
                <option value="tv">剧集</option>
              </select>
              <div className="flex-1 min-w-[200px] h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-zinc-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="输入中文或英文片名搜索 TMDB…"
                  className="w-full bg-transparent text-xs text-zinc-100 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="h-9 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-white text-xs font-medium disabled:opacity-50"
              >
                {loading ? '搜索中…' : '搜索'}
              </button>
            </form>

            <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
              {loading ? (
                <div className="py-14 flex items-center justify-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                  正在查询 TMDB 中文数据库…
                </div>
              ) : candidates.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  未找到候选结果，请精简片名或去掉年份/季号后重试
                </div>
              ) : (
                candidates.map((c) => (
                  <div
                    key={`${c.mediaType}_${c.id}`}
                    className="p-3 rounded-xl glass-surface hover:border-sky-400/40 flex items-center gap-3.5 transition-colors"
                  >
                    <div className="w-12 h-18 aspect-[2/3] rounded-lg overflow-hidden bg-zinc-900 shrink-0 flex items-center justify-center">
                      {c.posterUrl ? (
                        <img
                          src={c.posterUrl}
                          alt={c.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-5 h-5 text-zinc-600" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-zinc-100 truncate">
                          {c.title}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] text-sky-300 shrink-0">
                          {c.mediaType === 'tv' ? '剧集' : '电影'}
                        </span>
                        {c.year && <span className="text-[11px] text-zinc-400">{c.year}</span>}
                        {c.rating ? (
                          <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-300">
                            <Star className="w-3 h-3 fill-current" />
                            {c.rating}
                          </span>
                        ) : null}
                      </div>
                      {c.originalTitle && c.originalTitle !== c.title && (
                        <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                          {c.originalTitle}
                        </div>
                      )}
                      <p className="text-[11px] text-zinc-400 line-clamp-2 mt-1">
                        {c.overview || '暂无中文简介'}
                      </p>
                    </div>

                    <button
                      onClick={() => void handleSelectCandidate(c)}
                      disabled={applyingId === c.id}
                      className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 text-xs font-medium shrink-0 disabled:opacity-50"
                    >
                      {applyingId === c.id ? '写入中…' : '选择匹配'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
