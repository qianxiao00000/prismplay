import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Film,
  Globe,
  Heart,
  Play,
  RefreshCw,
  SearchCheck,
  Signal,
  Star,
  Subtitles,
  Users,
} from 'lucide-react';
import { libraryItemToMedia, useApp } from '@/context/AppContext';
import { RouteSpeedResult, TmdbMetadata } from '@/types/media';
import { extractAmbientColor } from '@/utils/colorExtract';
import { getLatencyBadgeInfo } from '@/utils/format';
import { TmdbMatchModal } from '@/components/TmdbMatchModal';

export const Detail: React.FC = () => {
  const navigate = useNavigate();
  const {
    selectedDetailMedia,
    setSelectedDetailMedia,
    history,
    favorites,
    toggleFavorite,
    openPlayer,
    showToast,
  } = useApp();

  const [ambientRgb, setAmbientRgb] = useState('56, 130, 185');
  const [tmdb, setTmdb] = useState<TmdbMetadata | null>(null);
  const [selectedRouteIdx, setSelectedRouteIdx] = useState(0);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [speedMap, setSpeedMap] = useState<Record<string, RouteSpeedResult>>({});
  const [testingSpeed, setTestingSpeed] = useState(false);
  const [webFallbackHint, setWebFallbackHint] = useState<string | null>(null);
  const [showRematchModal, setShowRematchModal] = useState(false);

  useEffect(() => {
    if (!selectedDetailMedia) {
      navigate('/');
      return;
    }

    setSelectedRouteIdx(0);
    setTmdb(null);
    setSpeedMap({});
    setWebFallbackHint(null);

    const firstRouteEps = selectedDetailMedia.routes[0]?.episodes || [];
    const firstSeason = firstRouteEps[0]?.seasonNumber || 1;
    setSelectedSeason(firstSeason);

    if (selectedDetailMedia.routes.length === 0 && window.prismApi) {
      if (selectedDetailMedia.detailUrl) {
        void window.prismApi.sources
          .parseCustomDetail(selectedDetailMedia.sourceId, selectedDetailMedia.detailUrl)
          .then((res) => {
            if (res?.item && res.item.routes.length > 0) {
              setSelectedDetailMedia({
                ...selectedDetailMedia,
                ...res.item,
                routes: res.item.routes,
                fallbackToWebView: false,
              });
            } else if (res?.fallbackToWebView) {
              setWebFallbackHint(
                res.message || '未检测到标准 HTML5 媒体标签，建议切换至内置浏览器查看'
              );
            }
          });
      } else {
        void window.prismApi.sources
          .fetchDetail(selectedDetailMedia.sourceId, selectedDetailMedia.vodId)
          .then((detail) => {
            if (detail && detail.routes.length > 0) {
              setSelectedDetailMedia({
                ...selectedDetailMedia,
                ...detail,
                routes: detail.routes,
              });
            }
          });
      }
    }

    void extractAmbientColor(selectedDetailMedia.poster, selectedDetailMedia.title).then(
      (rgb) => setAmbientRgb(rgb)
    );

    // 若非已本地缓存的媒体库条目，仍可选实时刮削 TMDB
    if (!selectedDetailMedia.isLibraryItem) {
      void window.prismApi?.tmdb
        .scrape(selectedDetailMedia.title, selectedDetailMedia.year)
        .then((meta) => {
          if (meta) {
            setTmdb(meta);
            if (meta.posterUrl) {
              void extractAmbientColor(meta.posterUrl, selectedDetailMedia.title).then((rgb) =>
                setAmbientRgb(rgb)
              );
            }
          }
        });
    }
  }, [selectedDetailMedia?.mediaKey]);

  const routes = selectedDetailMedia?.routes || [];
  const currentRoute = routes[selectedRouteIdx] || routes[0];
  const allEpisodes = currentRoute?.episodes || [];

  // 剧集分季列表
  const seasons = useMemo(() => {
    const set = new Set<number>();
    allEpisodes.forEach((ep) => {
      if (ep.seasonNumber && ep.seasonNumber > 0) {
        set.add(ep.seasonNumber);
      }
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [allEpisodes]);

  const displayedEpisodes = useMemo(() => {
    if (seasons.length <= 1) {
      return allEpisodes.map((ep, idx) => ({ ep, realIdx: idx }));
    }
    return allEpisodes
      .map((ep, idx) => ({ ep, realIdx: idx }))
      .filter(({ ep }) => (ep.seasonNumber || 1) === selectedSeason);
  }, [allEpisodes, seasons, selectedSeason]);

  const runSpeedTest = async () => {
    if (!routes.length || !window.prismApi || selectedDetailMedia?.isLibraryItem) return;
    setTestingSpeed(true);
    try {
      const targets = routes
        .map((r) => ({ routeId: r.id, url: r.episodes[0]?.url || '' }))
        .filter((t) => Boolean(t.url));
      const res = await window.prismApi.speed.testRoutes(targets);
      const map: Record<string, RouteSpeedResult> = {};
      res.forEach((item) => {
        map[item.routeId] = item;
      });
      setSpeedMap(map);
    } finally {
      setTestingSpeed(false);
    }
  };

  useEffect(() => {
    if (routes.length > 0 && !selectedDetailMedia?.isLibraryItem) {
      void runSpeedTest();
    }
  }, [selectedDetailMedia?.mediaKey, routes.length]);

  const historyRecord = useMemo(
    () =>
      selectedDetailMedia
        ? history.find((h) => h.mediaKey === selectedDetailMedia.mediaKey)
        : undefined,
    [history, selectedDetailMedia]
  );

  const isFavorited = useMemo(
    () =>
      Boolean(
        selectedDetailMedia &&
          favorites.some((f) => f.mediaKey === selectedDetailMedia.mediaKey)
      ),
    [favorites, selectedDetailMedia]
  );

  if (!selectedDetailMedia) return null;

  const displayPoster = tmdb?.posterUrl || selectedDetailMedia.poster;
  const displayBackdrop = tmdb?.backdropUrl || selectedDetailMedia.backdropUrl || displayPoster;
  const displayRating = tmdb?.rating ?? selectedDetailMedia.rating;
  const displayGenres = tmdb?.genres?.length
    ? tmdb.genres
    : selectedDetailMedia.genres || [];
  const displayCast = tmdb?.cast?.length ? tmdb.cast : selectedDetailMedia.cast || [];
  const displaySpecs = selectedDetailMedia.specs || [];
  const displayOverview = tmdb?.overview || selectedDetailMedia.overview || '暂无简介信息。';
  const watchedSet = new Set(historyRecord?.watchedEpisodes || []);

  const launchPlay = (routeIdx: number, episodeIdx: number, resumeSec = 0) => {
    if (!routes.length) {
      showToast('当前条目暂无可播放视频流', 'warning');
      return;
    }
    openPlayer({
      mediaKey: selectedDetailMedia.mediaKey,
      title: selectedDetailMedia.title,
      poster: displayPoster,
      sourceId: routes[routeIdx]?.sourceId || selectedDetailMedia.sourceId,
      sourceName: routes[routeIdx]?.sourceName || selectedDetailMedia.sourceName,
      vodId: selectedDetailMedia.vodId,
      routes,
      routeIndex: routeIdx,
      episodeIndex: episodeIdx,
      resumeTime: resumeSec,
      type: selectedDetailMedia.type,
      year: selectedDetailMedia.year,
      remark: selectedDetailMedia.remark,
    });
  };

  return (
    <div className="flex-1 overflow-y-auto relative">
      {/* 全屏高斯模糊背景剧照 + 径向氛围光晕（Infuse / Apple TV 影院质感） */}
      {displayBackdrop && (
        <div
          className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center scale-110 blur-2xl opacity-[0.22]"
          style={{
            backgroundImage: `url(${displayBackdrop})`,
            maskImage: 'linear-gradient(to bottom, black 0%, rgba(0,0,0,0.45) 55%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to bottom, black 0%, rgba(0,0,0,0.45) 55%, transparent 100%)',
          }}
        />
      )}
      <div
        className="pointer-events-none absolute top-0 left-0 right-0 h-[460px] z-0 transition-all duration-700"
        style={{
          background: `radial-gradient(ellipse 85% 75% at 50% -10%, rgba(${ambientRgb}, 0.36) 0%, rgba(${ambientRgb}, 0.14) 45%, rgba(18, 18, 20, 0) 82%)`,
        }}
      />

      <div className="relative z-10 max-w-6xl mx-auto px-6 py-5 space-y-6">
        <div className="flex items-center justify-between">
          <button
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] backdrop-blur-md text-xs text-zinc-200 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回
          </button>

          {selectedDetailMedia.isLibraryItem && selectedDetailMedia.libraryItemId && (
            <button
              onClick={() => setShowRematchModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-sky-500/25 border border-white/[0.09] text-xs text-zinc-200 hover:text-sky-100 transition-colors"
            >
              <SearchCheck className="w-3.5 h-3.5 text-sky-400" />
              重新匹配 TMDB
            </button>
          )}
        </div>

        {/* 顶部海报与元信息 */}
        <div className="flex flex-col md:flex-row gap-6">
          <div className="w-48 shrink-0 aspect-[2/3] rounded-2xl overflow-hidden bg-zinc-900 border border-white/15 shadow-glass">
            {displayPoster ? (
              <img
                src={displayPoster}
                alt={selectedDetailMedia.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-zinc-600">
                <Film className="w-10 h-10" />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0 flex flex-col justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                  {selectedDetailMedia.title}
                </h1>
                {displayRating ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-semibold">
                    <Star className="w-3 h-3 fill-current" />
                    {displayRating}
                  </span>
                ) : null}
                {displaySpecs.length > 0 ? (
                  displaySpecs.map((spec) => (
                    <span
                      key={spec}
                      className="px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/35 text-sky-200 text-[11px] font-semibold"
                    >
                      {spec}
                    </span>
                  ))
                ) : selectedDetailMedia.quality ? (
                  <span className="px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/35 text-sky-300 text-xs">
                    {selectedDetailMedia.quality}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300/80 mt-2.5">
                {selectedDetailMedia.year && <span>{selectedDetailMedia.year}</span>}
                {selectedDetailMedia.area && <span>· {selectedDetailMedia.area}</span>}
                {selectedDetailMedia.type && <span>· {selectedDetailMedia.type}</span>}
                {displayGenres.length > 0 && <span>· {displayGenres.join(' / ')}</span>}
                {selectedDetailMedia.sourceName && (
                  <span className="text-zinc-400">· 来源：{selectedDetailMedia.sourceName}</span>
                )}
              </div>

              <p className="mt-4 text-xs sm:text-sm text-zinc-200/90 leading-relaxed max-w-3xl">
                {displayOverview}
              </p>

              {(selectedDetailMedia.director || selectedDetailMedia.actors) && (
                <div className="mt-3 space-y-1 text-xs text-zinc-400">
                  {selectedDetailMedia.director && (
                    <div>导演：{selectedDetailMedia.director}</div>
                  )}
                  {selectedDetailMedia.actors && (
                    <div className="line-clamp-2">主演：{selectedDetailMedia.actors}</div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {routes.length > 0 && (
                <button
                  onClick={() => {
                    if (historyRecord) {
                      const rIdx = Math.max(
                        0,
                        routes.findIndex((r) => r.id === historyRecord.routeId)
                      );
                      launchPlay(rIdx, historyRecord.episodeIndex, historyRecord.currentTime);
                    } else {
                      launchPlay(selectedRouteIdx, 0, 0);
                    }
                  }}
                  className="h-10 px-6 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-sm font-semibold flex items-center gap-2 shadow-glow transition-all"
                >
                  <Play className="w-4 h-4 fill-white" />
                  {historyRecord
                    ? `继续播放 · ${historyRecord.episodeTitle}`
                    : '立即播放'}
                </button>
              )}

              {selectedDetailMedia.detailUrl && (
                <button
                  onClick={() =>
                    navigate(
                      `/web?url=${encodeURIComponent(
                        selectedDetailMedia.detailUrl!
                      )}&title=${encodeURIComponent(selectedDetailMedia.title)}`
                    )
                  }
                  className={`h-10 px-5 rounded-xl text-sm font-medium flex items-center gap-2 transition-all ${
                    routes.length === 0
                      ? 'bg-sky-500 hover:bg-sky-400 text-white shadow-glow'
                      : 'bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] text-zinc-100'
                  }`}
                >
                  <Globe className="w-4 h-4" />
                  在内置浏览器（WebView）中打开
                </button>
              )}

              <button
                onClick={async () => {
                  const added = await toggleFavorite({
                    mediaKey: selectedDetailMedia.mediaKey,
                    title: selectedDetailMedia.title,
                    poster: displayPoster,
                    sourceId: selectedDetailMedia.sourceId,
                    sourceName: selectedDetailMedia.sourceName,
                    vodId: selectedDetailMedia.vodId,
                    type: selectedDetailMedia.type,
                    year: selectedDetailMedia.year,
                    remark: selectedDetailMedia.remark,
                    addedAt: Date.now(),
                    routes,
                  });
                  showToast(added ? '已加入收藏夹' : '已取消收藏', 'info');
                }}
                className={`h-10 px-4 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  isFavorited
                    ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                    : 'bg-white/[0.07] hover:bg-white/[0.13] border-white/[0.1] text-zinc-200'
                }`}
              >
                <Heart className={`w-4 h-4 ${isFavorited ? 'fill-current' : ''}`} />
                {isFavorited ? '已收藏' : '收藏影片'}
              </button>
            </div>
          </div>
        </div>

        {/* 无法识别标准媒体标签时的 WebView 兜底 */}
        {routes.length === 0 && selectedDetailMedia.detailUrl && (
          <section className="p-5 rounded-2xl glass-panel flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-zinc-100">未检测到标准 HTML5 媒体直链</div>
              <p className="text-xs text-zinc-400">
                {webFallbackHint ||
                  '当前页面可能采用网页内置播放器或需要正常页面交互，请直接切换内置浏览器浏览与观看。'}
              </p>
            </div>
            <button
              onClick={() =>
                navigate(
                  `/web?url=${encodeURIComponent(
                    selectedDetailMedia.detailUrl!
                  )}&title=${encodeURIComponent(selectedDetailMedia.title)}`
                )
              }
              className="h-9 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-medium flex items-center gap-1.5 shrink-0"
            >
              <Globe className="w-3.5 h-3.5" />
              切换内置浏览器查看
            </button>
          </section>
        )}

        {/* 线路、分季 Tab 与选集网格 */}
        {routes.length > 0 && (
          <section className="p-5 rounded-2xl glass-panel space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Signal className="w-4 h-4 text-sky-400" />
                <h2 className="text-sm font-semibold text-zinc-100">
                  {selectedDetailMedia.isLibraryItem
                    ? `选集与播放文件（共 ${allEpisodes.length} 集）`
                    : `多源线路与选集（共 ${routes.length} 条线路）`}
                </h2>
              </div>

              {!selectedDetailMedia.isLibraryItem && (
                <button
                  onClick={() => void runSpeedTest()}
                  disabled={testingSpeed}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-300 flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testingSpeed ? 'animate-spin' : ''}`} />
                  并发测速
                </button>
              )}
            </div>

            {routes.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {routes.map((route, idx) => {
                  const active = idx === selectedRouteIdx;
                  const speed = speedMap[route.id];
                  const badge = getLatencyBadgeInfo(speed?.latencyMs, speed?.ok);
                  return (
                    <button
                      key={route.id}
                      onClick={() => setSelectedRouteIdx(idx)}
                      className={`px-3 py-1.5 rounded-xl text-xs border flex items-center gap-2 transition-all ${
                        active
                          ? 'bg-sky-500/20 border-sky-400/60 text-sky-100'
                          : 'bg-white/[0.04] border-white/[0.07] text-zinc-300 hover:bg-white/[0.09]'
                      }`}
                    >
                      <span>
                        {route.sourceName} · {route.routeName}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono">
                        <span className={`w-1.5 h-1.5 rounded-full ${badge.dotClass}`} />
                        <span className={badge.textClass}>{badge.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* 剧集分季 Tab（当存在多季时显示） */}
            {seasons.length > 1 && (
              <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] pb-3">
                {seasons.map((sNum) => (
                  <button
                    key={sNum}
                    onClick={() => setSelectedSeason(sNum)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      selectedSeason === sNum
                        ? 'bg-sky-500 text-white'
                        : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]'
                    }`}
                  >
                    第 {sNum} 季
                  </button>
                ))}
              </div>
            )}

            {/* 选集列表（兼容剧照卡片模式 & 紧凑分集格子） */}
            {selectedDetailMedia.isLibraryItem && displayedEpisodes.some((d) => d.ep.overview || d.ep.stillUrl) ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {displayedEpisodes.map(({ ep, realIdx }) => {
                  const isCurrent = historyRecord?.episodeIndex === realIdx;
                  const isWatched = !isCurrent && watchedSet.has(realIdx);
                  return (
                    <button
                      key={ep.id}
                      onClick={() =>
                        launchPlay(
                          selectedRouteIdx,
                          realIdx,
                          isCurrent ? historyRecord?.currentTime || 0 : 0
                        )
                      }
                      className={`p-3 rounded-xl border text-left flex gap-3 transition-all ${
                        isCurrent
                          ? 'bg-sky-500/15 border-sky-400/60'
                          : isWatched
                          ? 'bg-white/[0.02] border-white/[0.05] opacity-70 hover:opacity-100'
                          : 'bg-white/[0.04] border-white/[0.07] hover:bg-white/[0.08] hover:border-sky-400/35'
                      }`}
                    >
                      {ep.stillUrl && (
                        <img
                          src={ep.stillUrl}
                          alt={ep.title}
                          className="w-28 h-16 rounded-lg object-cover shrink-0 bg-zinc-900"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-zinc-100 truncate">
                            {ep.title}
                          </span>
                          {ep.subtitles && ep.subtitles.length > 0 && (
                            <span className="text-[10px] text-emerald-400 flex items-center gap-0.5 shrink-0">
                              <Subtitles className="w-3 h-3" />
                              {ep.subtitles.length}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 line-clamp-2 mt-1">
                          {ep.overview || (ep.specs?.join(' · ') || '点击原画直链播放')}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-2 pt-1">
                {displayedEpisodes.map(({ ep, realIdx }) => {
                  const isCurrent = historyRecord?.episodeIndex === realIdx;
                  const isWatched = !isCurrent && watchedSet.has(realIdx);
                  let cls =
                    'bg-white/[0.05] border-white/[0.07] text-zinc-200 hover:bg-sky-500/20 hover:border-sky-400/40';
                  if (isCurrent) {
                    cls = 'bg-sky-500/20 border-sky-400 text-sky-200 font-semibold';
                  } else if (isWatched) {
                    cls = 'bg-white/[0.02] border-white/[0.04] text-zinc-500/60 hover:text-zinc-300';
                  }
                  return (
                    <button
                      key={ep.id}
                      onClick={() =>
                        launchPlay(
                          selectedRouteIdx,
                          realIdx,
                          isCurrent ? historyRecord?.currentTime || 0 : 0
                        )
                      }
                      className={`px-2.5 py-2 rounded-lg border text-xs truncate transition-all ${cls}`}
                      title={ep.title}
                    >
                      {ep.title}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* 主演横滑列表 */}
        {displayCast.length > 0 && (
          <section className="space-y-3 pb-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Users className="w-4 h-4 text-sky-400" />
              演职员表（TMDB）
            </div>
            <div className="flex gap-3 overflow-x-auto pb-2">
              {displayCast.map((actor) => (
                <div
                  key={`${actor.name}_${actor.character}`}
                  className="w-28 shrink-0 rounded-xl glass-surface p-2 text-center"
                >
                  <div className="w-16 h-16 mx-auto rounded-full overflow-hidden bg-zinc-800 mb-2">
                    {actor.profilePath ? (
                      <img
                        src={actor.profilePath}
                        alt={actor.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-zinc-600 text-xs">
                        {actor.name.slice(0, 1)}
                      </div>
                    )}
                  </div>
                  <div className="text-xs font-medium text-zinc-200 truncate">{actor.name}</div>
                  <div className="text-[10px] text-zinc-500 truncate mt-0.5">{actor.character}</div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* 手动搜索重新匹配 TMDB 弹窗 */}
      {selectedDetailMedia.isLibraryItem && selectedDetailMedia.libraryItemId && (
        <TmdbMatchModal
          open={showRematchModal}
          onClose={() => setShowRematchModal(false)}
          itemId={selectedDetailMedia.libraryItemId}
          initialTitle={selectedDetailMedia.title}
          initialType={selectedDetailMedia.mediaType}
          onMatched={async () => {
            const refreshed = await window.prismApi?.library.getItem(
              selectedDetailMedia.libraryItemId!
            );
            if (refreshed) {
              setSelectedDetailMedia(libraryItemToMedia(refreshed));
            }
          }}
        />
      )}
    </div>
  );
};
