import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CloudDownload,
  Film,
  FolderOpen,
  Globe,
  Play,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { RECOMMENDED_MOVIES } from '@/data/recommendedMovies';
import { ResourceCatalogData } from '@/types/media';
import { fuzzyMatchChinese } from '@/utils/chinese';
import { groupCatalogItems, searchGroupedResources } from '@/utils/resourceSearch';

interface SpotlightSearchModalProps {
  open: boolean;
  onClose: () => void;
}

export const SpotlightSearchModal: React.FC<SpotlightSearchModalProps> = ({ open, onClose }) => {
  const navigate = useNavigate();
  const {
    libraryItems,
    openLibraryDetail,
    startLibraryScan,
    addSearchHistory,
  } = useApp();

  const inputRef = useRef<HTMLInputElement>(null);
  const [kw, setKw] = useState('');
  const [catalog, setCatalog] = useState<ResourceCatalogData | null>(null);

  useEffect(() => {
    if (!open) return;
    setKw('');
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    if (!catalog && window.prismApi) {
      void window.prismApi.resources
        .getCatalog()
        .then((c) => {
          if (c) setCatalog(c);
        })
        .catch(() => {});
    }
    return () => window.clearTimeout(t);
  }, [open, catalog]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const groupedCatalog = useMemo(() => groupCatalogItems(catalog?.items || []), [catalog?.items]);

  const q = kw.trim();

  const libHits = useMemo(() => {
    if (!q) return libraryItems.slice(0, 5);
    return libraryItems
      .filter((item) =>
        [item.title, item.originalTitle || '', item.year || '', ...(item.genres || []), ...(item.cast || []).map((c) => c.name)].some(
          (f) => fuzzyMatchChinese(f, q)
        )
      )
      .slice(0, 6);
  }, [libraryItems, q]);

  const recHits = useMemo(() => {
    if (!q) return [];
    return RECOMMENDED_MOVIES.filter((r) =>
      [r.title, r.tag, ...(r.aliases || [])].some((f) => fuzzyMatchChinese(f, q))
    ).slice(0, 5);
  }, [q]);

  const catalogHits = useMemo(() => {
    if (!q) return [];
    return searchGroupedResources(groupedCatalog, {
      category: 'all',
      provider: 'all',
      quality: 'all',
      onlyNotInLibrary: false,
      keyword: q,
      scopeSearchToCategory: false,
      sortMode: 'default',
      isInLibrary: () => false,
    }).slice(0, 6);
  }, [groupedCatalog, q]);

  if (!open) return null;

  const goFullSearch = async (targetKw: string) => {
    const clean = targetKw.trim();
    if (clean) {
      await addSearchHistory(clean);
      navigate(`/search?q=${encodeURIComponent(clean)}`);
    } else {
      navigate('/search');
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[92] bg-black/65 backdrop-blur-md flex items-start justify-center pt-[11vh] px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[#121722]/95 backdrop-blur-2xl border border-white/15 shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden flex flex-col max-h-[74vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部输入条 */}
        <div className="px-5 h-16 py-3 border-b border-white/[0.08] flex items-center gap-3">
          <Search className="w-4.5 h-4.5 text-sky-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={kw}
            onChange={(e) => setKw(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (q && libHits.length === 1 && catalogHits.length === 0) {
                  openLibraryDetail(libHits[0]);
                  onClose();
                } else {
                  void goFullSearch(q);
                }
              }
            }}
            placeholder="瞬时速查：海报墙影片 / 113部私藏推荐 / 8000+免费资源库（回车全站搜）…"
            className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          {kw && (
            <button
              onClick={() => setKw('')}
              className="p-1 rounded-md hover:bg-white/10 text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <kbd className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[10px] text-zinc-400 font-mono">
            ESC
          </kbd>
        </div>

        {/* 实时结果区 */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {/* 1. 海报墙直达 */}
          {libHits.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-emerald-300/85">
                {q ? `我的海报墙（${libHits.length}）` : '最近入库 · 秒播'}
              </div>
              {libHits.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    openLibraryDetail(item);
                    onClose();
                  }}
                  className="w-full px-2.5 py-2 rounded-xl hover:bg-white/[0.07] flex items-center justify-between gap-3 text-left transition-colors group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-11 rounded-md overflow-hidden bg-zinc-800 shrink-0">
                      {item.posterUrl ? (
                        <img src={item.posterUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Film className="w-4 h-4 text-zinc-600" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-100 group-hover:text-emerald-300 truncate">
                        {item.title}
                      </div>
                      <div className="text-[10px] text-zinc-500 flex items-center gap-2 mt-0.5">
                        {item.year && <span>{item.year}</span>}
                        {item.rating ? (
                          <span className="text-amber-300 flex items-center gap-0.5">
                            <Star className="w-2.5 h-2.5 fill-amber-400" />
                            {item.rating.toFixed(1)}
                          </span>
                        ) : null}
                        <span>{item.sourceName}</span>
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-[10px] text-emerald-300 flex items-center gap-1 shrink-0">
                    <Play className="w-2.5 h-2.5 fill-current" />
                    播放
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* 2. 私藏推荐命中 */}
          {recHits.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-amber-300/85">
                私藏必看推荐（{recHits.length}）
              </div>
              {recHits.map((r) => (
                <button
                  key={r.id}
                  onClick={() => void goFullSearch(r.title)}
                  className="w-full px-2.5 py-2 rounded-xl hover:bg-white/[0.07] flex items-center justify-between gap-2 text-left transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-xs text-zinc-100 truncate">{r.title}</span>
                    <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[10px] text-zinc-400">
                      {r.tag}
                    </span>
                  </div>
                  <span className="text-[10px] text-zinc-500 flex items-center gap-1">
                    搜片导入 <ArrowRight className="w-3 h-3" />
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* 3. 免费资源库 8,000+ 命中 */}
          {catalogHits.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-sky-300/85">
                免费资源库（可一键导入网盘）
              </div>
              {catalogHits.map((g) => (
                <button
                  key={g.id}
                  onClick={() => void goFullSearch(g.title)}
                  className="w-full px-2.5 py-2 rounded-xl hover:bg-white/[0.07] flex items-center justify-between gap-2 text-left transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CloudDownload className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="text-xs text-zinc-100 truncate">{g.title}</span>
                    {g.year && <span className="text-[10px] text-zinc-500">{g.year}</span>}
                    <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-[10px] text-zinc-400">
                      {g.categoryLabel}
                    </span>
                  </div>
                  <span className="text-[10px] text-sky-300 shrink-0">去导入 →</span>
                </button>
              ))}
            </div>
          )}

          {/* 4. 快捷命令（无输入或底部兜底） */}
          <div className="space-y-1 pt-1 border-t border-white/[0.06]">
            <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              快捷指令
            </div>
            {q && (
              <button
                onClick={() => void goFullSearch(q)}
                className="w-full px-2.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/25 flex items-center justify-between text-xs text-sky-200 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Globe className="w-3.5 h-3.5" />
                  在全站聚合搜索页检索「{q}」（含 quanpan.xyz 全网盘）
                </span>
                <span className="text-[10px] font-mono">Enter</span>
              </button>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
              {[
                { label: '打开资源库', icon: CloudDownload, action: () => navigate('/discover') },
                { label: '浏览云盘文件', icon: FolderOpen, action: () => navigate('/files') },
                { label: '扫描更新片库', icon: RefreshCw, action: () => void startLibraryScan() },
                { label: '打开系统设置', icon: Settings, action: () => navigate('/settings') },
              ].map((cmd) => {
                const Icon = cmd.icon;
                return (
                  <button
                    key={cmd.label}
                    onClick={() => {
                      cmd.action();
                      onClose();
                    }}
                    className="px-2.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.06] text-[11px] text-zinc-300 flex items-center gap-1.5 transition-colors"
                  >
                    <Icon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="truncate">{cmd.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
