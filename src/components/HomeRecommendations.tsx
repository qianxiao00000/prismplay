import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  Film,
  Image as ImageIcon,
  Loader2,
  Play,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  RECOMMENDED_MOVIES,
  RecommendedMovieItem,
  RecommendTag,
} from '@/data/recommendedMovies';
import {
  LibraryItemWithEpisodes,
  ResourceCatalogData,
  SheetResourceItem,
} from '@/types/media';
import { normalizeChinese } from '@/utils/chinese';
import { groupCatalogItems } from '@/utils/resourceSearch';

const POSTER_CACHE_KEY = 'prismplay_rec_posters_v1';

interface CachedRecMeta {
  posterUrl?: string;
  rating?: number;
  year?: string;
}

const TAG_GRADIENTS: Record<RecommendTag, string> = {
  经典: 'from-amber-900/65 via-zinc-900 to-zinc-950',
  治愈: 'from-emerald-900/65 via-zinc-900 to-zinc-950',
  爱情: 'from-rose-900/65 via-zinc-900 to-zinc-950',
  科幻: 'from-sky-900/65 via-indigo-950 to-zinc-950',
  悬疑: 'from-violet-900/65 via-zinc-900 to-zinc-950',
  剧集: 'from-cyan-900/65 via-zinc-900 to-zinc-950',
  喜剧: 'from-orange-900/60 via-zinc-900 to-zinc-950',
  动画: 'from-fuchsia-900/60 via-zinc-900 to-zinc-950',
};

function loadCachedPosters(): Record<string, CachedRecMeta> {
  try {
    const raw = localStorage.getItem(POSTER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, CachedRecMeta>) : {};
  } catch {
    return {};
  }
}

export const HomeRecommendations: React.FC = () => {
  const navigate = useNavigate();
  const {
    settings,
    libraryItems,
    openLibraryDetail,
    scanTargetedImport,
    refreshLibrary,
    showToast,
  } = useApp();

  const [catalog, setCatalog] = useState<ResourceCatalogData | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_library' | 'importable' | 'search'>(
    'all'
  );
  const [tagFilter, setTagFilter] = useState<'全部' | RecommendTag>('全部');
  const [busyMap, setBusyMap] = useState<Record<string, string>>({});
  const [posterCache, setPosterCache] = useState<Record<string, CachedRecMeta>>(() =>
    loadCachedPosters()
  );
  const [fetchingPosters, setFetchingPosters] = useState(false);

  // 加载本地片单缓存，自动关联可一键导入的网盘源
  useEffect(() => {
    if (!window.prismApi) return;
    void window.prismApi.resources
      .getCatalog()
      .then((c) => {
        if (c) setCatalog(c);
      })
      .catch(() => {});
  }, []);

  // P3：若已配置 TMDB API Key，空闲 1.5 秒后后台低速静默补齐首批 10 张缺失封面并落盘持久化缓存
  useEffect(() => {
    if (!window.prismApi || !settings.tmdbApiKey?.trim()) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const currentCache = loadCachedPosters();
      const missing = RECOMMENDED_MOVIES.filter((r) => !currentCache[r.id]?.posterUrl).slice(0, 10);
      if (missing.length === 0) return;

      const updated = { ...currentCache };
      for (const rec of missing) {
        if (cancelled) break;
        const meta = await window.prismApi?.tmdb.scrape(rec.title).catch(() => null);
        if (cancelled) break;
        if (meta?.posterUrl) {
          updated[rec.id] = {
            posterUrl: meta.posterUrl,
            rating: meta.rating,
            year: meta.releaseDate ? meta.releaseDate.slice(0, 4) : undefined,
          };
          setPosterCache({ ...updated });
          try {
            localStorage.setItem(POSTER_CACHE_KEY, JSON.stringify(updated));
          } catch {
            // ignore
          }
        }
        await new Promise((r) => setTimeout(r, 320));
      }
    }, 1500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [settings.tmdbApiKey]);

  // 构建海报墙归一化索引
  const libraryIndex = useMemo(() => {
    const map = new Map<string, LibraryItemWithEpisodes>();
    const list: Array<{ norm: string; item: LibraryItemWithEpisodes }> = [];
    for (const item of libraryItems) {
      const n1 = normalizeChinese(item.title);
      if (n1) {
        map.set(n1, item);
        list.push({ norm: n1, item });
      }
      if (item.originalTitle) {
        const n2 = normalizeChinese(item.originalTitle);
        if (n2 && !map.has(n2)) map.set(n2, item);
      }
    }
    return { map, list };
  }, [libraryItems]);

  // 构建 8,000+ 本地资源库归一化索引
  const catalogIndex = useMemo(() => {
    const grouped = groupCatalogItems(catalog?.items || []);
    const exact = new Map<string, SheetResourceItem>();
    for (const g of grouped) {
      if (g.normTitle && !exact.has(g.normTitle) && g.variants[0]) {
        exact.set(g.normTitle, g.variants[0]);
      }
    }
    return { exact, grouped };
  }, [catalog?.items]);

  // 为 113 部推荐片单自动计算三态联动信息
  const enrichedList = useMemo(() => {
    return RECOMMENDED_MOVIES.map((rec) => {
      const candidates = [rec.title, ...(rec.aliases || [])]
        .map((t) => normalizeChinese(t))
        .filter((t) => t.length >= 2);

      // 1. 匹配海报墙已入库
      let libMatch: LibraryItemWithEpisodes | null = null;
      for (const c of candidates) {
        const exact = libraryIndex.map.get(c);
        if (exact) {
          libMatch = exact;
          break;
        }
      }
      if (!libMatch) {
        for (const c of candidates) {
          if (c.length < 3) continue;
          const fuzzy = libraryIndex.list.find(
            (e) => e.norm.length >= 3 && (e.norm.includes(c) || c.includes(e.norm))
          );
          if (fuzzy) {
            libMatch = fuzzy.item;
            break;
          }
        }
      }

      // 2. 匹配本地资源库可一键导入片源
      let sheetMatch: SheetResourceItem | null = null;
      if (!libMatch) {
        for (const c of candidates) {
          const hit = catalogIndex.exact.get(c);
          if (hit) {
            sheetMatch = hit;
            break;
          }
        }
        if (!sheetMatch) {
          for (const c of candidates) {
            if (c.length < 3) continue;
            const gHit = catalogIndex.grouped.find(
              (g) => g.normTitle.length >= 3 && (g.normTitle === c || g.normTitle.startsWith(c))
            );
            if (gHit?.variants[0]) {
              sheetMatch = gHit.variants[0];
              break;
            }
          }
        }
      }

      const cached = posterCache[rec.id];
      return {
        rec,
        libMatch,
        sheetMatch,
        posterUrl: libMatch?.posterUrl || cached?.posterUrl,
        rating: libMatch?.rating || cached?.rating,
        year: libMatch?.year || cached?.year || sheetMatch?.year,
      };
    });
  }, [libraryIndex, catalogIndex, posterCache]);

  const counts = useMemo(() => {
    let inLib = 0;
    let importable = 0;
    let search = 0;
    for (const x of enrichedList) {
      if (x.libMatch) inLib += 1;
      else if (x.sheetMatch) importable += 1;
      else search += 1;
    }
    return { total: enrichedList.length, inLib, importable, search };
  }, [enrichedList]);

  const visibleList = useMemo(() => {
    return enrichedList.filter((x) => {
      if (tagFilter !== '全部' && x.rec.tag !== tagFilter) return false;
      if (statusFilter === 'in_library' && !x.libMatch) return false;
      if (statusFilter === 'importable' && (x.libMatch || !x.sheetMatch)) return false;
      if (statusFilter === 'search' && (x.libMatch || x.sheetMatch)) return false;
      return true;
    });
  }, [enrichedList, tagFilter, statusFilter]);

  // 后台按需拉取 TMDB 封面缓存到本地（配置了 TMDB Key 时生效）
  const handleFetchMissingPosters = useCallback(async () => {
    if (!window.prismApi || fetchingPosters) return;
    if (!settings.tmdbApiKey?.trim()) {
      showToast('请在「设置 → 播放与桌面」填写 TMDB API Key 后即可自动拉取高清电影海报', 'info');
      return;
    }
    const missing = enrichedList.filter((x) => !x.posterUrl).slice(0, 30);
    if (missing.length === 0) {
      showToast('全部推荐影片均已拥有高清海报', 'success');
      return;
    }
    setFetchingPosters(true);
    const nextCache = { ...posterCache };
    let fetched = 0;
    try {
      for (const item of missing) {
        const meta = await window.prismApi.tmdb.scrape(item.rec.title).catch(() => null);
        if (meta?.posterUrl) {
          nextCache[item.rec.id] = {
            posterUrl: meta.posterUrl,
            rating: meta.rating,
            year: meta.releaseDate ? meta.releaseDate.slice(0, 4) : undefined,
          };
          fetched += 1;
          setPosterCache({ ...nextCache });
          try {
            localStorage.setItem(POSTER_CACHE_KEY, JSON.stringify(nextCache));
          } catch {
            // ignore quota
          }
        }
      }
      showToast(
        fetched > 0
          ? `已为 ${fetched} 部推荐影片拉取 TMDB 高清海报`
          : '未能获取到新的海报，请检查 TMDB 网络连接',
        fetched > 0 ? 'success' : 'warning'
      );
    } finally {
      setFetchingPosters(false);
    }
  }, [enrichedList, fetchingPosters, posterCache, settings.tmdbApiKey, showToast]);

  // 一键转存推荐影片到个人网盘并秒级自动入库更新首页
  const handleQuickImportRec = async (
    e: React.MouseEvent,
    rec: RecommendedMovieItem,
    sheet: SheetResourceItem
  ) => {
    e.stopPropagation();
    if (!window.prismApi || busyMap[rec.id]) return;

    const accounts = await window.prismApi.cloud.getAccountStatuses();
    if (!accounts[sheet.provider]?.loggedIn) {
      showToast(`请先扫码绑定${sheet.provider === 'quark' ? '夸克' : '百度'}网盘账号`, 'info');
      const logged = await window.prismApi.cloud.login(sheet.provider);
      if (!logged?.loggedIn) return;
    }

    setBusyMap((prev) => ({ ...prev, [rec.id]: '转存中…' }));
    try {
      const res = await window.prismApi.cloud.transfer({
        provider: sheet.provider,
        shareUrl: sheet.shareUrl,
        passcode: sheet.passcode,
        title: rec.title,
      });
      if (!res.ok) {
        showToast(res.message, 'warning');
        return;
      }
      setBusyMap((prev) => ({ ...prev, [rec.id]: '入库中…' }));
      await scanTargetedImport({
        provider: sheet.provider,
        targetDirPath: res.targetDirPath,
        expectedTitle: rec.title,
      });
      await refreshLibrary();
      showToast(`《${rec.title}》已导入网盘并自动更新到首页海报墙！`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入网盘失败', 'warning');
    } finally {
      setBusyMap((prev) => {
        const next = { ...prev };
        delete next[rec.id];
        return next;
      });
    }
  };

  const displayList = expanded ? visibleList : visibleList.slice(0, 18);

  return (
    <section className="space-y-3.5">
      {/* 标题与状态筛选头 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Sparkles className="w-4 h-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-zinc-100">精选片单</h2>
          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-[10px] font-medium text-amber-200 tabular-nums">
            {counts.total} 部精选
          </span>
          {counts.inLib > 0 && (
            <span className="text-[11px] text-emerald-300/90 tabular-nums">
              已入库 {counts.inLib}
            </span>
          )}
          {counts.importable > 0 && (
            <span className="text-[11px] text-sky-300/90 tabular-nums">
              · 可一键导入 {counts.importable}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.04] border border-white/[0.06] text-[11px]">
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'in_library', label: `已入库 ${counts.inLib}` },
                { id: 'importable', label: `可导入 ${counts.importable}` },
                { id: 'search', label: '待寻源' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setStatusFilter(opt.id)}
                className={`px-2 py-1 rounded-md transition-colors ${
                  statusFilter === opt.id
                    ? 'bg-sky-500 text-white font-medium'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => void handleFetchMissingPosters()}
            disabled={fetchingPosters}
            title="使用 TMDB 自动拉取未入库推荐影片的高清海报（每次最多 30 张并本地缓存）"
            className="h-7 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] disabled:opacity-50 text-[11px] text-zinc-300 flex items-center gap-1 transition-colors"
          >
            {fetchingPosters ? (
              <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
            ) : (
              <ImageIcon className="w-3 h-3 text-sky-400" />
            )}
            拉取封面
          </button>

          <button
            onClick={() => setExpanded((v) => !v)}
            className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200 flex items-center gap-1 transition-colors"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                收起片单
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                展开全部 ({visibleList.length})
              </>
            )}
          </button>
        </div>
      </div>

      {/* 展开模式下显示题材快捷标签条 */}
      {expanded && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {(['全部', '经典', '治愈', '爱情', '科幻', '悬疑', '剧集', '喜剧', '动画'] as const).map(
            (t) => (
              <button
                key={t}
                onClick={() => setTagFilter(t)}
                className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors ${
                  tagFilter === t
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                    : 'bg-white/[0.03] text-zinc-400 border-white/[0.06] hover:text-zinc-200'
                }`}
              >
                {t}
              </button>
            )
          )}
        </div>
      )}

      {/* 推荐卡片列表：收起时横向影院画廊，展开时响应式全网格 */}
      {visibleList.length === 0 ? (
        <div className="py-8 rounded-2xl cinema-card text-center text-xs text-zinc-500">
          当前筛选下暂无推荐影片
        </div>
      ) : (
        <div
          className={
            expanded
              ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 gap-4'
              : 'flex gap-3.5 overflow-x-auto pb-2 no-scrollbar'
          }
        >
          {displayList.map(({ rec, libMatch, sheetMatch, posterUrl, rating, year }) => {
            const busy = busyMap[rec.id];
            return (
              <div
                key={rec.id}
                onClick={() => {
                  if (libMatch) {
                    openLibraryDetail(libMatch);
                  } else {
                    navigate(`/search?q=${encodeURIComponent(rec.title)}`);
                  }
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (libMatch) openLibraryDetail(libMatch);
                    else navigate(`/search?q=${encodeURIComponent(rec.title)}`);
                  }
                }}
                title={
                  libMatch
                    ? `已在海报墙，点击查看《${rec.title}》详情并播放`
                    : sheetMatch
                    ? `资源库有源，可点右下角一键导入，或点击全站搜索`
                    : `点击前往全站搜索《${rec.title}》`
                }
                className={`group flex flex-col text-left cursor-pointer focus:outline-none ${
                  expanded ? '' : 'w-[var(--tile)] shrink-0'
                }`}
              >
                <div className="relative aspect-[2/3] w-full rounded-2xl overflow-hidden cinema-card group-hover:border-sky-300/50 transition-all duration-200 group-hover:-translate-y-1">
                  {posterUrl ? (
                    <img
                      src={posterUrl}
                      alt={rec.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500"
                    />
                  ) : (
                    <div
                      className={`w-full h-full bg-gradient-to-br ${TAG_GRADIENTS[rec.tag]} p-3 flex flex-col justify-between`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono text-white/45">
                          #{String(rec.rank).padStart(2, '0')}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9px] text-zinc-200">
                          {rec.tag}
                        </span>
                      </div>
                      <div className="my-auto text-center space-y-1.5">
                        <Film className="w-6 h-6 mx-auto text-white/25" />
                        <div className="text-xs font-semibold text-zinc-100 line-clamp-3 leading-snug">
                          {rec.title}
                        </div>
                      </div>
                      <div className="h-4" />
                    </div>
                  )}

                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/20 opacity-75 group-hover:opacity-95 transition-opacity" />

                  {/* 左上角状态角标 */}
                  {libMatch ? (
                    <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-emerald-500/85 text-[9px] font-semibold text-white flex items-center gap-0.5 shadow">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      已入库
                    </span>
                  ) : sheetMatch ? (
                    <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-sky-500/85 text-[9px] font-semibold text-white shadow">
                      可导入
                    </span>
                  ) : (
                    <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/60 border border-white/10 text-[9px] text-zinc-300">
                      #{rec.rank}
                    </span>
                  )}

                  {/* 右上角评分 */}
                  {rating && rating > 0 ? (
                    <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-black/65 text-[10px] font-semibold text-amber-300 flex items-center gap-0.5 tabular-nums">
                      <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                      {rating.toFixed(1)}
                    </span>
                  ) : null}

                  {/* 中央播放/搜索指示 */}
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <div className="w-9 h-9 rounded-full bg-white/90 text-zinc-950 flex items-center justify-center shadow-xl">
                      {libMatch ? (
                        <Play className="w-4 h-4 fill-zinc-950 ml-0.5" />
                      ) : (
                        <Search className="w-4 h-4" />
                      )}
                    </div>
                  </div>

                  {/* 底部操作条：可一键导入的推荐片直接提供一键导入按钮 */}
                  {!libMatch && sheetMatch && (
                    <div className="absolute bottom-2 left-2 right-2">
                      <button
                        onClick={(e) => void handleQuickImportRec(e, rec, sheetMatch)}
                        disabled={Boolean(busy)}
                        className="w-full h-7 rounded-lg bg-sky-500/95 hover:bg-sky-400 disabled:opacity-65 text-[10px] font-semibold text-white flex items-center justify-center gap-1 shadow-lg"
                      >
                        {busy ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            {busy}
                          </>
                        ) : (
                          <>
                            <CloudDownload className="w-3 h-3" />
                            一键导入
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-2 px-0.5">
                  <div className="text-[12px] font-medium text-zinc-100 truncate group-hover:text-amber-300 transition-colors">
                    {rec.title}
                  </div>
                  <div className="text-[10px] text-zinc-500 truncate mt-0.5">
                    {[year, rec.tag, libMatch ? '点播' : sheetMatch ? '免费资源库' : '全站搜']
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
