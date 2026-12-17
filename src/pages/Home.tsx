import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Clock,
  Compass,
  Edit3,
  Film,
  FolderOpen,
  Globe,
  HardDrive,
  Loader2,
  RefreshCw,
  SearchCheck,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  AggregatedMediaItem,
  HistoryItem,
  LibraryItemWithEpisodes,
} from '@/types/media';
import { EmptyOnboarding } from '@/components/EmptyOnboarding';
import { ContinueWatchCard, MediaPosterCard } from '@/components/MediaCard';
import { SkeletonGrid } from '@/components/SkeletonGrid';
import { TmdbMatchModal } from '@/components/TmdbMatchModal';

type MediaTypeFilter = 'all' | 'movie' | 'tv';
type SortMode = 'addedAt' | 'rating' | 'year';

export const Home: React.FC = () => {
  const navigate = useNavigate();
  const {
    sources,
    history,
    libraryItems,
    scanProgress,
    startLibraryScan,
    refreshLibrary,
    openDetail,
    openLibraryDetail,
    openPlayer,
    showToast,
  } = useApp();

  // 影院海报墙筛选与排序
  const [typeFilter, setTypeFilter] = useState<MediaTypeFilter>('all');
  const [genreFilter, setGenreFilter] = useState<string>('全部');
  const [sortMode, setSortMode] = useState<SortMode>('addedAt');
  const [rematchTarget, setRematchTarget] = useState<LibraryItemWithEpisodes | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    item: LibraryItemWithEpisodes;
  } | null>(null);
  const [renameTarget, setRenameTarget] = useState<LibraryItemWithEpisodes | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  useEffect(() => {
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  // 原有标准 JSON/M3U 聚合片库
  const [catalog, setCatalog] = useState<AggregatedMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [failedCount, setFailedCount] = useState(0);

  const enabledSources = sources.filter((s) => s.enabled);
  const webdavSources = enabledSources.filter((s) => s.type === 'webdav');
  const nonWebdavCatalogSources = enabledSources.filter(
    (s) => s.type !== 'webdav' && s.role !== 'search_only' && s.role !== 'webview_only'
  );
  const customMainSources = enabledSources.filter(
    (s) => s.type === 'custom_web' && s.role !== 'search_only'
  );

  const loadCatalog = async () => {
    if (nonWebdavCatalogSources.length === 0 || !window.prismApi) {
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
  }, [nonWebdavCatalogSources.length]);

  const allGenres = useMemo(() => {
    const set = new Set<string>(['全部']);
    libraryItems.forEach((item) => {
      item.genres?.forEach((g) => {
        if (g) set.add(g);
      });
    });
    return Array.from(set).slice(0, 14);
  }, [libraryItems]);

  const filteredLibraryItems = useMemo(() => {
    const list = libraryItems.filter((item) => {
      if (typeFilter !== 'all' && item.mediaType !== typeFilter) return false;
      if (genreFilter !== '全部' && !(item.genres || []).includes(genreFilter)) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'rating') {
        return (b.rating || 0) - (a.rating || 0);
      }
      if (sortMode === 'year') {
        return Number(b.year || 0) - Number(a.year || 0);
      }
      return (b.addedAt || 0) - (a.addedAt || 0);
    });
  }, [libraryItems, typeFilter, genreFilter, sortMode]);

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
      {/* 1. 顶部固定：「继续观看」横向续播进度墙 */}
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

      {/* 未添加任何片源时展示空状态引导 */}
      {enabledSources.length === 0 && libraryItems.length === 0 ? (
        <EmptyOnboarding />
      ) : (
        <div className="space-y-8">
          {/* 2. 个人云盘 / Alist (WebDAV) + TMDB 影院海报墙 */}
          {(webdavSources.length > 0 || libraryItems.length > 0) && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="w-4 h-4 text-sky-400" />
                  <h2 className="text-base font-semibold text-zinc-100">
                    影院海报墙（{filteredLibraryItems.length}）
                  </h2>
                  <span className="text-[11px] text-zinc-500 hidden sm:inline">
                    右键任意海报可手动重匹配 TMDB
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => navigate('/files')}
                    className="h-8 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs text-zinc-200 flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                    原始文件浏览
                  </button>
                  {libraryItems.some((i) => !i.matched || !i.posterUrl) && (
                    <button
                      onClick={async () => {
                        const res = await window.prismApi?.library.rescrapeUnmatched();
                        await refreshLibrary();
                        if (res?.message) {
                          showToast(res.message, res.phase === 'error' ? 'warning' : 'success');
                        }
                      }}
                      disabled={scanProgress?.running}
                      className="h-8 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-xs text-amber-200 flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <SearchCheck className="w-3.5 h-3.5" />
                      补刮未匹配
                    </button>
                  )}
                  <button
                    onClick={() => void startLibraryScan()}
                    disabled={scanProgress?.running}
                    className="h-8 px-3.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs text-sky-200 flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${scanProgress?.running ? 'animate-spin' : ''}`}
                    />
                    {scanProgress?.running ? '扫描刮削中…' : '增量扫描入库'}
                  </button>
                </div>
              </div>

              {/* 实时后台扫描与 TMDB 刮削进度条 */}
              {scanProgress?.running && (
                <div className="px-4 py-3 rounded-xl glass-panel border border-sky-400/30 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
                    <span className="text-zinc-200 truncate">{scanProgress.message}</span>
                  </div>
                  <span className="text-sky-300 font-mono shrink-0">
                    目录 {scanProgress.scannedDirs} · 视频 {scanProgress.discoveredVideos}
                    {scanProgress.scrapeTotal > 0
                      ? ` · 刮削 ${scanProgress.scrapedCount}/${scanProgress.scrapeTotal}`
                      : ''}
                  </span>
                </div>
              )}

              {/* 顶部分类过滤（全部 / 电影 / 剧集 / 题材标签）+ 排序（最近入库 / 评分最高 / 上映年份） */}
              {libraryItems.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl glass-surface text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { id: 'all', label: '全部' },
                      { id: 'movie', label: '电影' },
                      { id: 'tv', label: '剧集' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => setTypeFilter(opt.id as MediaTypeFilter)}
                        className={`px-3 py-1 rounded-full transition-colors ${
                          typeFilter === opt.id
                            ? 'bg-sky-500 text-white font-medium'
                            : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}

                    {allGenres.length > 1 && (
                      <>
                        <div className="w-px h-4 bg-white/10 mx-1" />
                        {allGenres.map((genre) => (
                          <button
                            key={genre}
                            onClick={() => setGenreFilter(genre)}
                            className={`px-2.5 py-1 rounded-full transition-colors ${
                              genreFilter === genre
                                ? 'bg-sky-500/25 border border-sky-400/50 text-sky-200'
                                : 'bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {genre}
                          </button>
                        ))}
                      </>
                    )}
                  </div>

                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    className="h-7 px-2.5 rounded-lg bg-[#1c1c22] border border-white/[0.08] text-xs text-zinc-200"
                  >
                    <option value="addedAt">排序：最近入库</option>
                    <option value="rating">排序：评分最高</option>
                    <option value="year">排序：上映年份</option>
                  </select>
                </div>
              )}

              {filteredLibraryItems.length === 0 ? (
                <div className="py-14 px-4 rounded-2xl glass-surface text-center space-y-3">
                  <HardDrive className="w-8 h-8 text-zinc-600 mx-auto" />
                  <div className="text-xs text-zinc-400">
                    {libraryItems.length === 0
                      ? '已配置 WebDAV 源，点击右上角「增量扫描入库」即可自动解析文件名并生成 TMDB 海报墙'
                      : '当前筛选条件下没有匹配的影片'}
                  </div>
                  {libraryItems.length === 0 && (
                    <button
                      onClick={() => void startLibraryScan()}
                      disabled={scanProgress?.running}
                      className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-medium"
                    >
                      立即扫描云盘生成海报墙
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                  {filteredLibraryItems.map((item) => (
                    <div
                      key={item.id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({ x: e.clientX, y: e.clientY, item });
                      }}
                      className="group relative flex flex-col"
                    >
                      <button
                        onClick={() => openLibraryDetail(item)}
                        className="text-left focus:outline-none"
                      >
                        <div className="relative aspect-[2/3] w-full rounded-xl overflow-hidden bg-zinc-900 border border-white/[0.08] group-hover:border-sky-400/55 transition-all group-hover:-translate-y-1 shadow-glass">
                          {item.posterUrl ? (
                            <img
                              src={item.posterUrl}
                              alt={item.title}
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-800/80 to-zinc-950 p-3 text-center">
                              <Film className="w-8 h-8 text-zinc-600" />
                              <span className="text-xs text-zinc-400 line-clamp-2">
                                {item.title}
                              </span>
                            </div>
                          )}

                          {/* 左上角规格徽章（4K / HDR / DV / REMUX） */}
                          <div className="absolute top-2 left-2 flex flex-wrap gap-1 max-w-[72%]">
                            {item.specs.slice(0, 2).map((spec) => (
                              <span
                                key={spec}
                                className="px-1.5 py-0.5 rounded bg-black/70 backdrop-blur-md text-[10px] font-semibold text-sky-300 border border-white/10"
                              >
                                {spec}
                              </span>
                            ))}
                          </div>

                          {/* 右上角 TMDB 评分 */}
                          {item.rating ? (
                            <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/75 backdrop-blur-md text-[10px] font-semibold text-amber-300 flex items-center gap-0.5 border border-amber-400/25">
                              <Star className="w-2.5 h-2.5 fill-current" />
                              {item.rating}
                            </span>
                          ) : null}

                          {/* 底部剧集/电影信息条 */}
                          <div className="absolute bottom-0 left-0 right-0 px-2.5 py-1.5 bg-gradient-to-t from-black/95 via-black/60 to-transparent flex items-center justify-between text-[10px] text-zinc-200">
                            <span>
                              {item.mediaType === 'tv'
                                ? `剧集 · ${item.episodes.length} 集`
                                : '电影'}
                            </span>
                            {item.year && <span className="text-zinc-400">{item.year}</span>}
                          </div>
                        </div>

                        <div className="mt-2 px-0.5">
                          <div className="text-xs font-medium text-zinc-100 truncate group-hover:text-sky-300 transition-colors">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                            {item.genres?.slice(0, 2).join(' / ') || item.sourceName}
                          </div>
                        </div>
                      </button>

                      {/* 悬浮重匹配小按钮 */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setRematchTarget(item);
                        }}
                        title="手动搜索重新匹配 TMDB"
                        className="absolute bottom-11 right-2 px-2 py-1 rounded-md bg-black/80 hover:bg-sky-500 text-[10px] text-zinc-200 hover:text-white opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        重匹配
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 3. 自定义网页源直达栏（若有） */}
          {customMainSources.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-2.5">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-sky-400" />
                  <h2 className="text-sm font-semibold text-zinc-100">自定义网页源直达</h2>
                </div>
                <span className="text-[11px] text-zinc-500">点击直接以内置 WebView 浏览</span>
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

          {/* 4. 标准 JSON / M3U 聚合片库（若有） */}
          {nonWebdavCatalogSources.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  <Compass className="w-4 h-4 text-sky-400" />
                  <h2 className="text-sm font-semibold text-zinc-100">在线片源聚合</h2>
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
                <div className="py-10 text-center text-xs text-zinc-500 rounded-2xl glass-surface">
                  当前在线片源暂未返回列表，可在顶部搜索框直接检索。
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
      )}

      {/* 右键海报快捷菜单：重匹配 TMDB / 手动重命名 / 从海报墙移除 */}
      {contextMenu && (
        <div
          className="fixed z-[90] w-44 py-1.5 rounded-xl glass-panel shadow-glass border border-white/10 text-xs"
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 190),
            top: Math.min(contextMenu.y, window.innerHeight - 140),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              setRematchTarget(contextMenu.item);
              setContextMenu(null);
            }}
            className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-sky-500/20 hover:text-sky-200 flex items-center gap-2"
          >
            <SearchCheck className="w-3.5 h-3.5 text-sky-400" />
            重新匹配 TMDB
          </button>
          <button
            onClick={() => {
              setRenameTarget(contextMenu.item);
              setRenameDraft(contextMenu.item.title);
              setContextMenu(null);
            }}
            className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/[0.08] flex items-center gap-2"
          >
            <Edit3 className="w-3.5 h-3.5 text-zinc-400" />
            手动修改片名
          </button>
          <div className="my-1 border-t border-white/[0.07]" />
          <button
            onClick={async () => {
              const target = contextMenu.item;
              setContextMenu(null);
              await window.prismApi?.library.removeItem(target.id);
              await refreshLibrary();
              showToast(`已从海报墙移除：${target.title}`, 'info');
            }}
            className="w-full px-3.5 py-2 text-left text-rose-300 hover:bg-rose-500/20 flex items-center gap-2"
          >
            <Trash2 className="w-3.5 h-3.5" />
            从海报墙移除
          </button>
        </div>
      )}

      {/* 手动修改片名弹窗 */}
      {renameTarget && (
        <div
          className="fixed inset-0 z-[85] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setRenameTarget(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!renameDraft.trim()) return;
              await window.prismApi?.library.renameItem(renameTarget.id, renameDraft.trim());
              await refreshLibrary();
              showToast(`已改名为：${renameDraft.trim()}`, 'success');
              setRenameTarget(null);
            }}
            className="w-full max-w-sm rounded-2xl glass-panel p-5 space-y-4"
          >
            <div className="text-sm font-semibold text-zinc-100">修改显示片名</div>
            <input
              type="text"
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              placeholder="输入电影或剧集名称"
              className="w-full h-9 px-3 rounded-lg bg-white/[0.06] border border-white/[0.1] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/60"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="h-8 px-3 rounded-lg bg-white/[0.06] text-xs text-zinc-300"
              >
                取消
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-white text-xs font-medium"
              >
                保存片名
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 长按 / 右键手动重新匹配 TMDB 弹窗 */}
      {rematchTarget && (
        <TmdbMatchModal
          open={Boolean(rematchTarget)}
          onClose={() => setRematchTarget(null)}
          itemId={rematchTarget.id}
          initialTitle={rematchTarget.title}
          initialType={rematchTarget.mediaType}
        />
      )}
    </div>
  );
};
