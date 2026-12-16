import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Film,
  Globe,
  Heart,
  Play,
  RefreshCw,
  Signal,
  Star,
  Users,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { RouteSpeedResult, TmdbMetadata } from '@/types/media';
import { extractAmbientColor } from '@/utils/colorExtract';
import { getLatencyBadgeInfo } from '@/utils/format';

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
  const [speedMap, setSpeedMap] = useState<Record<string, RouteSpeedResult>>({});
  const [testingSpeed, setTestingSpeed] = useState(false);
  const [webFallbackHint, setWebFallbackHint] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedDetailMedia) {
      navigate('/');
      return;
    }

    setSelectedRouteIdx(0);
    setTmdb(null);
    setSpeedMap({});
    setWebFallbackHint(null);

    // 如果线路尚未带剧集详情，主动补拉主源详情或尝试标准 HTML5 <video>/<source> 识别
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

    // 异步提取海报主色调渲染详情页顶部低饱和度径向渐变光晕
    void extractAmbientColor(selectedDetailMedia.poster, selectedDetailMedia.title).then(
      (rgb) => setAmbientRgb(rgb)
    );

    // 可选 TMDB 元数据刮削（仅当设置页填写了 API Key 时有返回）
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
  }, [selectedDetailMedia?.mediaKey]);

  const routes = selectedDetailMedia?.routes || [];
  const currentRoute = routes[selectedRouteIdx] || routes[0];

  const runSpeedTest = async () => {
    if (!routes.length || !window.prismApi) return;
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
    if (routes.length > 0) {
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
      {/* 动态氛围背景：基于海报主色调的顶部低饱和度径向渐变光晕 */}
      <div
        className="pointer-events-none absolute top-0 left-0 right-0 h-[440px] transition-all duration-700"
        style={{
          background: `radial-gradient(ellipse 85% 75% at 50% -10%, rgba(${ambientRgb}, 0.34) 0%, rgba(${ambientRgb}, 0.12) 45%, rgba(18, 18, 20, 0) 80%)`,
        }}
      />

      {tmdb?.backdropUrl && (
        <div
          className="pointer-events-none absolute top-0 left-0 right-0 h-[360px] opacity-[0.14] bg-cover bg-center"
          style={{
            backgroundImage: `url(${tmdb.backdropUrl})`,
            maskImage: 'linear-gradient(to bottom, black 20%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, black 20%, transparent 100%)',
          }}
        />
      )}

      <div className="relative z-10 max-w-6xl mx-auto px-6 py-5 space-y-6">
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          返回
        </button>

        {/* 顶部海报与元信息 */}
        <div className="flex flex-col md:flex-row gap-6">
          <div className="w-48 shrink-0 aspect-[2/3] rounded-2xl overflow-hidden bg-zinc-900 border border-white/10 shadow-glass">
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
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold text-white tracking-tight">
                  {selectedDetailMedia.title}
                </h1>
                {tmdb?.rating && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-semibold">
                    <Star className="w-3 h-3 fill-current" />
                    {tmdb.rating}
                  </span>
                )}
                {selectedDetailMedia.quality && (
                  <span className="px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/35 text-sky-300 text-xs">
                    {selectedDetailMedia.quality}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 mt-2">
                {selectedDetailMedia.year && <span>{selectedDetailMedia.year}</span>}
                {selectedDetailMedia.area && <span>· {selectedDetailMedia.area}</span>}
                {selectedDetailMedia.type && <span>· {selectedDetailMedia.type}</span>}
                {selectedDetailMedia.remark && <span>· {selectedDetailMedia.remark}</span>}
                {tmdb?.genres && tmdb.genres.length > 0 && (
                  <span>· {tmdb.genres.join(' / ')}</span>
                )}
              </div>

              <p className="mt-4 text-xs sm:text-sm text-zinc-300/90 leading-relaxed max-w-3xl">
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
              {routes.length > 0 ? (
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
              ) : null}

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
                    : 'bg-white/[0.06] hover:bg-white/[0.11] border-white/[0.09] text-zinc-200'
                }`}
              >
                <Heart className={`w-4 h-4 ${isFavorited ? 'fill-current' : ''}`} />
                {isFavorited ? '已收藏' : '收藏影片'}
              </button>
            </div>
          </div>
        </div>

        {/* 无法识别标准媒体标签时的柔和提示与 WebView 兜底 */}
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

        {/* 线路选择与实时测速 */}
        {routes.length > 0 && (
        <section className="p-5 rounded-2xl glass-panel space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Signal className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                多源线路与选集（共 {routes.length} 条线路）
              </h2>
            </div>
            <button
              onClick={() => void runSpeedTest()}
              disabled={testingSpeed}
              className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-300 flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testingSpeed ? 'animate-spin' : ''}`} />
              并发测速
            </button>
          </div>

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

          {/* 选集列表（三态区分：未看 / 正在看 / 已看完） */}
          <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-2 pt-1">
            {(currentRoute?.episodes || []).map((ep, idx) => {
              const isCurrent = historyRecord?.episodeIndex === idx;
              const isWatched = !isCurrent && watchedSet.has(idx);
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
                  onClick={() => launchPlay(selectedRouteIdx, idx, isCurrent ? historyRecord?.currentTime || 0 : 0)}
                  className={`px-2.5 py-2 rounded-lg border text-xs truncate transition-all ${cls}`}
                  title={ep.title}
                >
                  {ep.title}
                </button>
              );
            })}
          </div>
        </section>
        )}

        {/* TMDB 演员表（若已配置 TMDB Key 并刮削成功） */}
        {tmdb && tmdb.cast.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Users className="w-4 h-4 text-sky-400" />
              演职员表（TMDB）
            </div>
            <div className="flex gap-3 overflow-x-auto pb-2">
              {tmdb.cast.map((actor) => (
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

        {/* TMDB 分集简介 */}
        {tmdb && tmdb.episodes.length > 0 && (
          <section className="space-y-3 pb-6">
            <h3 className="text-sm font-semibold text-zinc-100">分集简介（TMDB）</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {tmdb.episodes.slice(0, 12).map((ep) => (
                <div key={ep.episodeNumber} className="p-3 rounded-xl glass-surface flex gap-3">
                  {ep.stillPath && (
                    <img
                      src={ep.stillPath}
                      alt={ep.name}
                      className="w-28 h-16 rounded-lg object-cover shrink-0 bg-zinc-900"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-100 truncate">
                      第 {ep.episodeNumber} 集 · {ep.name}
                    </div>
                    <p className="text-[11px] text-zinc-400 line-clamp-2 mt-1">
                      {ep.overview || '暂无分集简介'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
