import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ExternalLink,
  Film,
  Heart,
  Play,
  SearchCheck,
  Star,
  Subtitles,
  Users, X,
} from 'lucide-react';
import { libraryItemToMedia, useApp } from '@/context/AppContext';
import { TmdbMetadata } from '@/types/media';
import { extractAmbientColor } from '@/utils/colorExtract';
import { detectCloudDrive } from '@/utils/cloudDrive';
import {viewingPlan} from '@shared/viewing';
import {CinemaShelf} from '@/components/CinemaShelf';
import { TmdbMatchModal } from '@/components/TmdbMatchModal';

export const Detail: React.FC = () => {
  const navigate = useNavigate();
  const {libraryItems,openLibraryDetail}=useApp();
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
  const [actor,setActor]=useState<{name:string;profilePath?:string;character?:string}|null>(null);
  const actorDialog=React.useRef<HTMLDialogElement>(null);
  const page=React.useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(actor && actorDialog.current){
      actorDialog.current.showModal();
      actorDialog.current.scrollTop=0;
      actorDialog.current.querySelector<HTMLButtonElement>('header>button')?.focus();
    }
  },[actor]);
  const [episodeQuery,setEpisodeQuery]=useState('');
  const [unwatched,setUnwatched]=useState(false);
  const [showFull,setShowFull]=useState(false);
  const [showRematchModal, setShowRematchModal] = useState(false);

  useEffect(() => {
    if (!selectedDetailMedia) {
      navigate('/');
      return;
    }

    let active=true;
    page.current?.scrollTo(0,0);
    setActor(null);
    actorDialog.current?.close();
    setShowFull(false);
    setEpisodeQuery('');
    setUnwatched(false);
    const prior=history.find(h=>h.mediaKey===selectedDetailMedia.mediaKey);
    const routeIdx=Math.max(0,selectedDetailMedia.routes.findIndex(r=>r.id===prior?.routeId));
    const route=selectedDetailMedia.routes[routeIdx];
    const plan=viewingPlan(route,prior);
    setSelectedRouteIdx(routeIdx);
    setSelectedSeason(plan.season);
    setTmdb(null);
    let recolored=false;
    void extractAmbientColor(selectedDetailMedia.poster,selectedDetailMedia.title)
      .then(rgb=>{if(active&&!recolored)setAmbientRgb(rgb)});
    const target=route?.episodes[plan.index];
    if(target?.isWebDav && target.sourceId && /^https?:/i.test(target.url)){
      void window.prismApi?.webdav.warmUp(target.sourceId,target.url).catch(()=>{});
    }

    if (!selectedDetailMedia.isLibraryItem) {
      void window.prismApi?.tmdb
        .scrape(selectedDetailMedia.title, selectedDetailMedia.year)
        .then((meta) => {
          if (active && meta) {
            setTmdb(meta);
            if (meta.posterUrl) {
              recolored=true;
              void extractAmbientColor(meta.posterUrl, selectedDetailMedia.title).then((rgb) =>
                active && setAmbientRgb(rgb)
              );
            }
          }
        }).catch(()=>{});
    }
    return ()=>{active=false};
  }, [selectedDetailMedia?.mediaKey]);

  const routes = selectedDetailMedia?.routes || [];
  const currentRoute = routes[selectedRouteIdx] || routes[0];
  const allEpisodes = currentRoute?.episodes || [];

  const seasons = useMemo(() => {
    const set = new Set<number>();
    allEpisodes.forEach((ep) => {
      set.add(ep.seasonNumber??1);
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [allEpisodes]);

  const displayedEpisodes = useMemo(() => {
    if (seasons.length <= 1) {
      return allEpisodes.map((ep, idx) => ({ ep, realIdx: idx }));
    }
    return allEpisodes
      .map((ep, idx) => ({ ep, realIdx: idx }))
      .filter(({ ep }) => (ep.seasonNumber ?? 1) === selectedSeason);
  }, [allEpisodes, seasons, selectedSeason]);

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

  const plan=viewingPlan(currentRoute,historyRecord);
  const watchedSet=plan.watched;
  const search=episodeQuery.trim().toLowerCase();
  const visibleEpisodes=displayedEpisodes.filter(({ep,realIdx})=>
    (!unwatched||!watchedSet.has(realIdx)) && (!search ||
      (/^\d+$/.test(search)?(ep.episodeNumber??realIdx+1)===Number(search):ep.title.toLowerCase().includes(search))));
  const displayPoster = tmdb?.posterUrl || selectedDetailMedia.poster;
  const displayBackdrop = tmdb?.backdropUrl || selectedDetailMedia.backdropUrl || displayPoster;
  const displayOverview =
    tmdb?.overview || selectedDetailMedia.overview || '暂无影片剧情简介，可点击重匹配 TMDB 补全。';
  const record=libraryItems.find(x=>x.id===selectedDetailMedia.mediaKey);
  const series=tmdb?.collection||record?.collection;
  const directors=tmdb?.directors||record?.directors||[];
  const trailer=tmdb?.trailerKey||record?.trailerKey;
  const actorFilms=actor?libraryItems.filter(x=>x.cast?.some(person=>person.name===actor.name))
    .sort((a,b)=>Number(b.year||0)-Number(a.year||0)):[];
  const related=libraryItems.filter(x=>x.id!==record?.id && x.title!==selectedDetailMedia.title &&
    (series?x.collection===series:x.genres?.some(g=>record?.genres.includes(g)))).sort((a,b)=>series
      ? Number(a.year||9999)-Number(b.year||9999)
      : (b.rating||0)-(a.rating||0)).slice(0,series?undefined:12);
  const displayCast = tmdb?.cast?.length ? tmdb.cast : selectedDetailMedia.cast || [];
  const displayRating = tmdb?.rating || selectedDetailMedia.rating;
  const displayGenres = tmdb?.genres?.length ? tmdb.genres : selectedDetailMedia.genres || [];
  const displaySpecs = selectedDetailMedia.specs || [];
  const driveBadge = detectCloudDrive(
    selectedDetailMedia.sourceName,
    allEpisodes[0]?.url || ''
  );

  const handlePlayEpisode = (episodeIndex: number, resumeSec = 0) => {
    if (!currentRoute || !currentRoute.episodes[episodeIndex]) return;
    openPlayer({
      mediaKey: selectedDetailMedia.mediaKey,
      title: selectedDetailMedia.title,
      poster: displayPoster,
      backdropUrl: displayBackdrop,
      sourceId: currentRoute.sourceId,
      sourceName: currentRoute.sourceName,
      vodId: selectedDetailMedia.vodId,
      routes,
      routeIndex: selectedRouteIdx,
      episodeIndex,
      resumeTime: resumeSec,
      type: selectedDetailMedia.type,
      year: selectedDetailMedia.year,
      remark: selectedDetailMedia.remark,
    });
  };

  const handleLaunchExternal = async () => {
    const epIdx = plan.index;
    const ep = currentRoute?.episodes[epIdx];
    if (!ep || !window.prismApi) return;
    const playUrl =
      ep.isWebDav && ep.sourceId
        ? await window.prismApi.webdav.getPlayUrl(ep.sourceId, ep.url)
        : ep.url;
    let subtitlePath: string | undefined;
    if (ep.subtitles && ep.subtitles.length > 0 && ep.sourceId) {
      const subRes = await window.prismApi.webdav.fetchSubtitle(
        ep.sourceId,
        ep.subtitles[0].url,
        ep.subtitles[0].name,
        ep.subtitles[0].ext
      );
      if (subRes.ok && subRes.cachedPath) subtitlePath = subRes.cachedPath;
    }
    const res = await window.prismApi.externalPlayer.launch({
      streamUrl: playUrl,
      title: `${selectedDetailMedia.title} - ${ep.title}`,
      subtitlePath,
    });
    showToast(res.message, res.ok ? 'success' : 'warning');
  };

  const handleToggleFav = async () => {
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
    showToast(added ? '已加入收藏夹' : '已取消收藏', added ? 'success' : 'info');
  };


  const resumePct =
    historyRecord && historyRecord.duration > 0
      ? Math.min(100, Math.round((historyRecord.currentTime / historyRecord.duration) * 100))
      : 0;

  return (
    <div ref={page} className="detail-screen flex-1 overflow-y-auto relative bg-[#0C0D11]">
      {/* 全出血宽幅剧照头图 + 氛围光晕 */}
      <div className="detail-stage w-full">
        {displayBackdrop ? (
          <img
            src={displayBackdrop}
            alt=""
            className="absolute inset-0 w-full h-full object-cover object-center opacity-50"
          />
        ) : (
          <div
            className="absolute inset-0"
            style={{
              background: `radial-gradient(ellipse 75% 65% at 50% 0%, rgba(${ambientRgb}, 0.32), transparent 72%)`,
            }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0C0D11] via-[#0C0D11]/75 to-[#0C0D11]/25" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0C0D11]/90 via-[#0C0D11]/45 to-transparent" />

        <div className="relative z-10 px-[var(--edge)] pt-6 pb-12 max-w-[1550px] mx-auto">
          <button
            onClick={() => navigate(-1)}
            className="h-8 px-3 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-1.5 mb-6 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回
          </button>

          <div className="flex gap-6 lg:gap-10 items-center mt-5">
            {/* 左侧高清海报 */}
            <div className="w-[clamp(142px,18vw,285px)] shrink-0 aspect-[2/3] rounded-2xl overflow-hidden cinema-card shadow-2xl">
              {displayPoster ? (
                <img
                  src={displayPoster}
                  alt={selectedDetailMedia.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-zinc-900 text-zinc-600">
                  <Film className="w-10 h-10" />
                </div>
              )}
            </div>

            {/* 右侧影片元数据与主操作 */}
            <div className="detail-copy flex-1 min-w-0 pt-1">
              <div className="flex flex-wrap items-center gap-2 mb-2.5">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${driveBadge.badgeClass}`}
                >
                  {driveBadge.label}
                </span>
                {displayRating && displayRating > 0 ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-xs font-semibold text-amber-300 flex items-center gap-1 tabular-nums">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    TMDB {displayRating.toFixed(1)}
                  </span>
                ) : null}
                {selectedDetailMedia.year && (
                  <span className="px-2.5 py-0.5 rounded-full bg-white/[0.08] text-xs text-zinc-200 tabular-nums">
                    {selectedDetailMedia.year}
                  </span>
                )}
                {displaySpecs.map((sp) => (
                  <span
                    key={sp}
                    className="px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/30 text-[11px] font-medium text-sky-200"
                  >
                    {sp}
                  </span>
                ))}
                {displayGenres.slice(0, 4).map((g) => (
                  <button
                    key={g}
                    onClick={() => navigate(`/search?q=${encodeURIComponent(g)}`)}
                    title={`搜索「${g}」相关影片`}
                    className="px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-sky-500/25 hover:text-sky-200 text-[11px] text-zinc-300 transition-colors"
                  >
                    {g}
                  </button>
                ))}
              </div>

              <h1 className="text-2xl md:text-3xl font-bold text-white tracking-tight">
                <FilmTitle title={selectedDetailMedia.title} url={tmdb?.logoUrl||record?.logoUrl}/>
              </h1>
              <div className="mt-3 flex gap-4 flex-wrap text-sm text-sky-100">
                {directors.map(name=><button key={name} onClick={()=>navigate('/search?q='+encodeURIComponent(name))}>导演 · {name}</button>)}
                {record && <span>{record.sourceName} {record.episodes[0]?.fileSize?' · '+(record.episodes[0].fileSize/1073741824).toFixed(2)+' GB':''}</span>}
                {trailer && /^[\w-]{11}$/.test(trailer) && <button onClick={()=>void window.prismApi?.updater.openReleases('https://www.youtube.com/watch?v='+trailer)}>官方预告 ↗</button>}
              </div>

              <p id="overview" className="synopsis text-xs md:text-[13px] text-zinc-300/90 leading-relaxed mt-3.5 max-w-3xl">
                {showFull||displayOverview.length<=130?displayOverview:displayOverview.slice(0,130)+'…'}
              </p>
              {displayOverview.length>130 && <button aria-controls="overview" aria-expanded={showFull}
                className="self-start text-sky-200 text-xs py-2" onClick={()=>setShowFull(!showFull)}>{showFull?'收起简介':'完整简介'}</button>}

              {plan.current>=0 && allEpisodes.length>1 && <div className="watch-line">
                <span>{plan.next?'接下来':plan.complete?'已看完':'上次看到'}</span>
                <strong>{seasons.length>1 && (plan.season?'第 '+plan.season+' 季 · ':'特别篇 · ')}{allEpisodes[plan.index]?.title}</strong>
                {!plan.complete && resumePct>0 && <><progress aria-label="本集进度" max={100} value={resumePct}/><span>{resumePct}%</span></>}
              </div>}
              {/* 主次分明的操作按钮组 */}
              <div className="detail-actions flex flex-wrap items-center gap-2.5 mt-6">
                <button
                  onClick={() =>
                    handlePlayEpisode(
                      plan.index, plan.resume
                    )
                  }
                  disabled={!allEpisodes.length}
                  className="h-10 px-6 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 text-xs font-semibold flex items-center gap-2 shadow-xl transition-all active:scale-95"
                >
                  <Play className="w-4 h-4 fill-zinc-950" />
                  {plan.next?'播放下一集':plan.complete?'重新播放':plan.resume > 10
                    ? `继续观看 · ${formatDuration(plan.resume)}`
                    : '立即播放'}
                </button>

                <button
                  onClick={() => void handleToggleFav()}
                  className={`h-10 px-4 rounded-full border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                    isFavorited
                      ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                      : 'bg-white/[0.07] hover:bg-white/[0.13] border-white/12 text-zinc-200'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isFavorited ? 'fill-rose-400 text-rose-400' : ''}`} />
                  {isFavorited ? '已收藏' : '收藏'}
                </button>

                {(routes.length>1||allEpisodes.length>1) && <button className="jump-files"
                  onClick={()=>document.getElementById('play-files')?.scrollIntoView({block:'start'})}>
                  {routes.length>1?routes.length+' 条线路':allEpisodes.length+' 集'} ↓</button>}
                {selectedDetailMedia.isLibraryItem && selectedDetailMedia.libraryItemId && (
                  <button
                    onClick={() => setShowRematchModal(true)}
                    className="h-10 px-4 rounded-full bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-xs text-zinc-200 flex items-center gap-1.5 transition-colors"
                  >
                    <SearchCheck className="w-4 h-4 text-sky-400" />
                    重匹配 TMDB
                  </button>
                )}

                <button
                  onClick={() => void handleLaunchExternal()}
                  disabled={!allEpisodes.length}
                  title="调用本机 PotPlayer / MPV / VLC 播放"
                  className="h-10 px-4 rounded-full bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-xs text-zinc-300 flex items-center gap-1.5 transition-colors disabled:opacity-40"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  外置播放器
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 下半区：分季选集网格 + 演职员横滑列表 */}
      <div className="px-[var(--edge)] pb-14 max-w-[1550px] mx-auto space-y-10">
        {/* 分季与选集 */}
        {allEpisodes.length > 0 && (
          <section id="play-files" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-wrap">
                <h2 className="text-sm font-semibold text-zinc-100">
                  {selectedDetailMedia.mediaType === 'tv' ? '分季选集' : '播放文件'}
                  <span className="text-zinc-500 font-normal ml-1.5">
                    ({displayedEpisodes.length})
                  </span>
                </h2>
                {routes.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.06]">
                    {routes.map((r, rIdx) => (
                      <button
                        key={r.id}
                        aria-pressed={selectedRouteIdx===rIdx}
                        onClick={() => {
                          setSelectedRouteIdx(rIdx);
                          setSelectedSeason(viewingPlan(r,historyRecord).season);
                          setEpisodeQuery('');setUnwatched(false);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                          selectedRouteIdx === rIdx
                            ? 'bg-sky-500 text-white'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {r.routeName} {r.episodes[0]?.specs?.slice(0,2).join(' · ')}
                      </button>
                    ))}
                  </div>
                )}
                {seasons.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.06]">
                    {seasons.map((s) => (
                      <button
                        key={s}
                        aria-pressed={selectedSeason===s} onClick={() => {setSelectedSeason(s);setEpisodeQuery('')}}
                        className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                          selectedSeason === s
                            ? 'bg-sky-500 text-white'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {s===0?'特别篇':'第 '+s+' 季'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <span className="text-[11px] text-zinc-500">
                来源：{currentRoute?.sourceName}
              </span>
            </div>

            {allEpisodes.length>1 && <div className="episode-tools">
              <span aria-live="polite">已看 {displayedEpisodes.filter(x=>watchedSet.has(x.realIdx)).length} / {displayedEpisodes.length} 集</span>
              <button aria-pressed={unwatched} onClick={()=>setUnwatched(!unwatched)}>隐藏已看</button>
              {allEpisodes.length>8 && <input type="search" aria-label="查找本季剧集" placeholder="输入集数或标题" value={episodeQuery} onChange={e=>setEpisodeQuery(e.target.value)}/>}
            </div>}
            {!visibleEpisodes.length && <p className="text-sm text-zinc-400">当前条件下没有剧集。<button className="text-sky-300" onClick={()=>{setUnwatched(false);setEpisodeQuery('')}}>显示全部</button></p>}
            <div className="episode-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4">
              {visibleEpisodes.map(({ ep, realIdx }) => {
                const isCurrent = plan.current === realIdx;
                const isWatched = watchedSet.has(realIdx);
                return (
                  <button
                    key={ep.id}
                    onClick={() =>
                      handlePlayEpisode(realIdx, isCurrent ? plan.resume : 0)
                    }
                    className={`group relative rounded-2xl p-3.5 text-left transition-all border overflow-hidden ${
                      isCurrent
                        ? 'bg-sky-500/12 border-sky-400/50'
                        : 'cinema-card hover:border-white/20'
                    }`}
                  >
                    {ep.stillUrl && <img alt="" src={ep.stillUrl} loading="lazy" onError={e=>e.currentTarget.style.display='none'}/>}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-zinc-100 truncate group-hover:text-sky-300 transition-colors">
                            {ep.title}
                          </span>
                          {isWatched && (
                            <span className="w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                              <Check className="w-2.5 h-2.5" />
                            </span>
                          )}
                        </div>
                        {ep.overview && (
                          <p className="text-[11px] text-zinc-400 line-clamp-2 mt-1 leading-relaxed">
                            {ep.overview}
                          </p>
                        )}
                      </div>

                      <div className="w-8 h-8 rounded-full bg-white/[0.06] group-hover:bg-sky-500 text-zinc-300 group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                      {ep.specs?.slice(0, 3).map((sp) => (
                        <span
                          key={sp}
                          className="px-1.5 py-0.5 rounded bg-white/[0.05] text-[10px] text-zinc-400"
                        >
                          {sp}
                        </span>
                      ))}
                      {ep.subtitles && ep.subtitles.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-[10px] text-emerald-300 flex items-center gap-1">
                          <Subtitles className="w-2.5 h-2.5" />
                          {ep.subtitles.length} 外挂字幕
                        </span>
                      )}
                    </div>

                    {isCurrent && plan.resume > 0 && resumePct > 0 && (
                      <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-white/10">
                        <div className="h-full bg-sky-400" style={{ width: `${resumePct}%` }} />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 演职员列表 */}
        {related.length>0 && <section className="mt-8"><CinemaShelf name={series||'相似影片'} heading={<h2>{series||'相似影片'}</h2>}>
          {related.map(x=><button key={x.id} onClick={()=>openLibraryDetail(x)} className="text-left truncate text-sm">
            <img loading="lazy" alt="" className="w-full object-cover aspect-[2/3] rounded-xl mb-2 bg-white/5" src={x.posterUrl}/>{x.title}<small className="block text-zinc-400 mt-1">{x.year}</small></button>)}
        </CinemaShelf></section>}
        {displayCast.length > 0 && (
          <section className="space-y-3.5">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-zinc-100">主要演员</h2>
            </div>
            <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar">
              {displayCast.map((actor, idx) => (
                <button
                  key={`${actor.name}_${idx}`}
                  onClick={() => setActor(actor)}
                  title={`查看「${actor.name}」参演的全部影片`}
                  className="w-28 shrink-0 rounded-2xl cinema-card hover:border-sky-400/45 hover:-translate-y-0.5 p-2.5 text-center transition-all focus:outline-none group"
                >
                  <div className="w-16 h-16 mx-auto rounded-full overflow-hidden bg-zinc-800 mb-2 border border-white/10">
                    {actor.profilePath ? (
                      <img
                        src={actor.profilePath}
                        alt={actor.name}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-zinc-500">
                        {actor.name.slice(0, 1)}
                      </div>
                    )}
                  </div>
                  <div className="text-xs font-medium text-zinc-100 group-hover:text-sky-300 truncate">
                    {actor.name}
                  </div>
                  {actor.character && (
                    <div className="text-[10px] text-zinc-500 truncate mt-0.5">
                      {actor.character}
                    </div>
                  )}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      <dialog ref={actorDialog} className="performer" aria-labelledby="actor-name" onClose={()=>setActor(null)}>
        {actor && <>
          <header>
            {actor.profilePath?<img src={actor.profilePath} alt=""/>:<span>{actor.name.slice(0,1)}</span>}
            <div><h2 id="actor-name">{actor.name}</h2>
              {actor.character && <p>饰演 {actor.character}</p>}
              <button onClick={()=>{actorDialog.current?.close();navigate('/search?q='+encodeURIComponent(actor.name))}}>搜索更多作品 →</button>
            </div>
            <button aria-label="关闭演员详情" onClick={()=>actorDialog.current?.close()}><X size={19}/></button>
          </header>
          <h3>媒体库作品 · {actorFilms.length}</h3>
          {!actorFilms.length && <p>媒体库暂未收录标记这位演员的影片。</p>}
          <div className="performer-films">{actorFilms.map(x=>
            <button key={x.id} onClick={()=>{actorDialog.current?.close();if(x.id!==record?.id)openLibraryDetail(x)}}>
              {x.posterUrl?<img loading="lazy" src={x.posterUrl} alt=""/>:<span><Film/></span>}
              <strong>{x.title}</strong><small>{[x.year,x.id===record?.id?'当前影片':x.cast?.find(p=>p.name===actor.name)?.character].filter(Boolean).join(' · ')}</small>
            </button>)}
          </div>
        </>}
      </dialog>
      {/* 手动重新匹配 TMDB 弹窗 */}
      {showRematchModal && selectedDetailMedia.libraryItemId && (
        <TmdbMatchModal
          open={true}
          itemId={selectedDetailMedia.libraryItemId}
          initialTitle={selectedDetailMedia.title}
          initialType={selectedDetailMedia.mediaType || 'movie'}
          onClose={() => setShowRematchModal(false)}
          onMatched={async () => {
            setShowRematchModal(false);
            if (selectedDetailMedia.libraryItemId && window.prismApi) {
              const latest = await window.prismApi.library.getItem(
                selectedDetailMedia.libraryItemId
              );
              if (latest) {
                setSelectedDetailMedia(libraryItemToMedia(latest));
              }
            }
            showToast('已更新 TMDB 影片元数据', 'success');
          }}
        />
      )}
    </div>
  );
};

import {FilmTitle} from '@/components/FilmTitle';
import {formatDuration} from '@/utils/format';
