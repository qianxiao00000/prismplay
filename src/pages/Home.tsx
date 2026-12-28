import {CollectionWindow} from '@/components/CollectionWindow';
import {FeatureArt,PosterArt} from '@/components/CinemaArt';
import {FilmTitle} from '@/components/FilmTitle';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  Info,
  Loader2,
  Play,
  RefreshCw,
  SearchCheck,
  Sparkles,
  Square,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { libraryItemToMedia, useApp } from '@/context/AppContext';
import { HistoryItem, LibraryItemWithEpisodes } from '@/types/media';
import { EmptyOnboarding } from '@/components/EmptyOnboarding';
import { HomeRecommendations } from '@/components/HomeRecommendations';
import {CinemaShelf,ShelfOptions} from '@/components/CinemaShelf';
import {Pause,Heart,SlidersHorizontal} from 'lucide-react';
import {viewingPlan} from '@shared/viewing';
import { ContinueWatchCard } from '@/components/MediaCard';
import { TmdbMatchModal } from '@/components/TmdbMatchModal';
import { CloudDriveBadge, detectLibraryItemDrive } from '@/utils/cloudDrive';

type MediaTypeFilter = 'all' | 'movie' | 'tv' | 'unmatched';
type SortMode = 'addedAt' | 'rating' | 'year' | 'title';
type WatchFilter = 'all' | 'unwatched' | 'watched';

function getTitleIndexLetter(title: string): string {
  const first = (title || '').trim()[0] || '#';
  if (/[a-zA-Z]/.test(first)) return first.toUpperCase();
  if (/[0-9]/.test(first)) return '#';
  // 使用标准中文拼音边界字定位首字母（零外部库，极速精准）
  const boundaries = 'ABCDEFGHJKLMNOPQRSTWXYZ';
  const anchors = '阿芭擦搭蛾发噶哈击喀垃妈拿哦啪期然撒塌挖昔压匝';
  try {
    for (let i = anchors.length - 1; i >= 0; i -= 1) {
      if (first.localeCompare(anchors[i], 'zh-CN') >= 0) {
        return boundaries[i];
      }
    }
  } catch {
    // ignore
  }
  return '#';
}

import { extractAmbientColor as heroColor } from '@/utils/colorExtract';
import { LayoutGrid, List, Maximize2 } from 'lucide-react';

export const Home: React.FC<{library?:boolean}> = ({library=false}) => {
  const [saved]=useState(()=>{try{return JSON.parse(sessionStorage.getItem('prism-filters')||'{}')||{}}catch{return {}}});
  const [zoom,setZoom]=useState(()=>Number(localStorage.getItem('prism-zoom'))||170);
  const [series,setSeries]=useState(String(saved.series||''));
  const [facet,setFacet]=useState(String(saved.facet||''));
  const [multi,setMulti]=useState(Boolean(saved.multi||false));
  const page=React.useRef<HTMLDivElement>(null);
  const [order,setOrder]=useState<string[]>(()=>{
    const names=['最新入库','电影','剧集','动漫','为你推荐'];
    const saved=localStorage.getItem('prism-shelves')?.split('|')||[];
    return Array.from(new Set([...saved.filter(x=>names.includes(x)),...names]));
  });
  const [layout,setLayout] = useState(()=>localStorage.getItem('prism-layout') || 'grid');
  const [ambient,setAmbient] = useState('32,65,98');
  const {settings:appearance,toggleFavorite,favorites}=useApp();
  const [filterOpen,setFilterOpen]=useState(()=>localStorage.getItem('prism-filter-panel')!=='closed');
  const [hiddenShelves,setHiddenShelves]=useState(()=>localStorage.getItem('prism-hidden-shelves')?.split('|').filter(Boolean)||[]);
  const [fixed,setFixed]=useState(()=>localStorage.getItem('prism-fixed-hero')==='true');
  const banner=React.useRef<HTMLElement>(null);
  const [inView,setInView]=useState(true);
  const [paused,pause] = useState(false);
  const [focused,setFocused]=useState(false);
  const [definition,setDefinition]=useState(String(saved.definition||''));
  const [year,setYear]=useState(String(saved.year||''));
  const [rated,setRated]=useState(Boolean(saved.rated||false));
  const navigate = useNavigate();
  const {
    sources,
    history,
    libraryItems,
    scanProgress,
    startLibraryScan,
    refreshLibrary,
    openLibraryDetail,
    openPlayer,
    showToast,
  } = useApp();

  const [driveFilter, setDriveFilter] = useState<string>(saved.driveFilter||'all');
  const [typeFilter, setTypeFilter] = useState<MediaTypeFilter>(saved.typeFilter||'all');
  const [watchFilter, setWatchFilter] = useState<WatchFilter>(saved.watchFilter||'all');
  const [letterFilter, setLetterFilter] = useState<string>(saved.letterFilter||'ALL');
  const [genreFilter, setGenreFilter] = useState<string>(saved.genreFilter||'全部');
  const [sortMode, setSortMode] = useState<SortMode>(saved.sortMode||'addedAt');
  useEffect(()=>{
    if(!library)return;
    localStorage.setItem('prism-zoom',String(zoom));
    sessionStorage.setItem('prism-filters',JSON.stringify({definition,year,rated,driveFilter,typeFilter,watchFilter,letterFilter,genreFilter,sortMode,facet,multi,series}));
  },[library,zoom,definition,year,rated,driveFilter,typeFilter,watchFilter,letterFilter,genreFilter,sortMode,facet,multi,series]);
  const [heroIdx, setHeroIdx] = useState(0);
  const [rematchTarget, setRematchTarget] = useState<LibraryItemWithEpisodes | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    item: LibraryItemWithEpisodes;
  } | null>(null);
  const [renameTarget, setRenameTarget] = useState<LibraryItemWithEpisodes | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // 海报墙多选批量管理状态（支持点击多选 + Shift 区间连选 + 全选/反选）
  const [manageMode, setManageMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const toggleManageMode = () => {
    setManageMode((prev) => {
      if (prev) {
        setSelectedIds(new Set());
        setLastSelectedIdx(null);
      }
      return !prev;
    });
  };

  useEffect(() => {
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const webdavSources = useMemo(
    () => sources.filter((s) => s.enabled && s.type === 'webdav'),
    [sources]
  );

  // Hero 影院精选轮播列表（优先有横版剧照的高分或最新入库影片）
  const heroItems = useMemo(() => {
    const withArt = libraryItems.filter((i) => i.backdropUrl || i.posterUrl);
    const sorted = [...withArt].sort((a, b) => {
      const aHasBackdrop = a.backdropUrl ? 1 : 0;
      const bHasBackdrop = b.backdropUrl ? 1 : 0;
      if (aHasBackdrop !== bHasBackdrop) return bHasBackdrop - aHasBackdrop;
      return (b.rating || 0) - (a.rating || 0) || (b.addedAt || 0) - (a.addedAt || 0);
    });
    const seen=new Set<string>();
    return sorted.filter(item=>{
      const key=item.tmdbId?item.mediaType+':'+item.tmdbId:item.id;
      if(seen.has(key))return false;
      seen.add(key);return true;
    }).slice(0,5);
  }, [libraryItems]);

  useEffect(() => {
    if (heroIdx >= heroItems.length && heroItems.length > 0) {
      setHeroIdx(0);
    }
  }, [heroIdx, heroItems.length]);

  useEffect(()=>{
    const target=banner.current;
    if(!target)return;
    const observer=new IntersectionObserver(([entry])=>setInView(entry.isIntersecting),{threshold:0});
    observer.observe(target);
    return ()=>observer.disconnect();
  },[library,heroItems.length]);
  useEffect(() => {
    if (!inView || appearance.reduceMotion || library || fixed || paused || focused || heroItems.length <= 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      if(document.hidden)return;
      setHeroIdx((prev) => (prev + 1) % heroItems.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [heroIdx,heroItems.length,library,fixed,paused,focused,appearance.reduceMotion,inView]);

  const unmatchedCount = useMemo(
    () => libraryItems.filter((i) => !i.matched || !i.posterUrl).length,
    [libraryItems]
  );

  const allGenres = useMemo(() => {
    const set = new Set<string>(['全部']);
    libraryItems.forEach((item) => {
      item.genres?.forEach((g) => {
        if (g) set.add(g);
      });
    });
    return Array.from(set).slice(0, 16);
  }, [libraryItems]);

  // 统计各云盘（夸克/百度/其他）影片数量，用于顶部云盘筛选胶囊
  const driveGroups = useMemo(() => {
    const map = new Map<string, { badge: CloudDriveBadge; count: number }>();
    libraryItems.forEach((item) => {
      const badge = detectLibraryItemDrive(item);
      const existing = map.get(badge.key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(badge.key, { badge, count: 1 });
      }
    });
    return Array.from(map.values());
  }, [libraryItems]);

  // 合并同片多版本（相同 tmdbId + mediaType 的多网盘/多清晰度合并为一张海报，点开可自由切换版本）
  const watchedIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of libraryItems) {
      if (item.watched) set.add(item.id);
    }
    for (const h of history) {
      if (h.duration > 60 && h.currentTime / h.duration >= 0.9) {
        set.add(h.mediaKey);
      }
    }
    return set;
  }, [libraryItems, history]);

  const mergedGroups = useMemo(() => {
    const map = new Map<
      string,
      { primary: LibraryItemWithEpisodes; versions: LibraryItemWithEpisodes[] }
    >();
    for (const item of libraryItems) {
      const key =
        item.tmdbId && item.tmdbId > 0
          ? `tmdb_${item.mediaType}_${item.tmdbId}`
          : `single_${item.id}`;
      const existing = map.get(key);
      if (existing) {
        existing.versions.push(item);
        // 优先把有海报、最近入库或 4K 规格的版本作为主展示项
        const curScore =
          (existing.primary.posterUrl ? 10 : 0) +
          (existing.primary.specs.includes('4K') ? 4 : 0);
        const nextScore = (item.posterUrl ? 10 : 0) + (item.specs.includes('4K') ? 4 : 0);
        if (nextScore > curScore) {
          existing.primary = item;
        }
      } else {
        map.set(key, { primary: item, versions: [item] });
      }
    }
    return Array.from(map.values());
  }, [libraryItems]);

  const seriesOptions=useMemo(()=>{
    const counts=new Map<string,number>();
    for(const group of mergedGroups){
      const unique=new Set(group.versions.map(v=>v.collection?.trim()).filter(Boolean));
      for(const name of unique)if(name)counts.set(name,(counts.get(name)||0)+1);
    }
    return [...counts].sort(([a],[b])=>a.localeCompare(b,'zh-CN'));
  },[mergedGroups]);

  const filteredGroups = useMemo(() => {
    const list = mergedGroups.filter(({ primary, versions }) => {
      if(multi && versions.length<2)return false;
      if(series && !versions.some(v=>v.collection?.trim()===series))return false;
      if(facet && !versions.some(v=>[v.title,v.originalTitle,...(v.aliases||[]),v.collection,v.sourceName,...(v.directors||[]),...(v.cast||[]).map(c=>c.name),...v.episodes.map(ep=>ep.filePath)].some(x=>x?.toLowerCase().includes(facet.toLowerCase()))))return false;
      if(year && String(primary.year)!==year)return false;
      if(rated && (primary.rating||0)<8)return false;
      if(definition && !versions.some(v=>v.specs.some(s=>s.toUpperCase().includes(definition))))return false;
      if (
        driveFilter !== 'all' &&
        !versions.some((v) => detectLibraryItemDrive(v).key === driveFilter)
      ) {
        return false;
      }
      if (typeFilter === 'unmatched') {
        if (primary.matched && primary.posterUrl) return false;
      } else if (typeFilter !== 'all' && primary.mediaType !== typeFilter) {
        return false;
      }
      const isWatched = versions.some((v) => watchedIdSet.has(v.id));
      if (watchFilter === 'watched' && !isWatched) return false;
      if (watchFilter === 'unwatched' && isWatched) return false;
      if (genreFilter !== '全部' && !(primary.genres || []).includes(genreFilter)) return false;
      if (letterFilter !== 'ALL' && getTitleIndexLetter(primary.title) !== letterFilter) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'rating') return (b.primary.rating || 0) - (a.primary.rating || 0);
      if (sortMode === 'year') return Number(b.primary.year || 0) - Number(a.primary.year || 0);
      if (sortMode === 'title') return a.primary.title.localeCompare(b.primary.title, 'zh-CN');
      return (b.primary.addedAt || 0) - (a.primary.addedAt || 0);
    });
  }, [
    mergedGroups,year,rated,definition,multi,facet,series,
    driveFilter,
    typeFilter,
    watchFilter,
    genreFilter,
    letterFilter,
    sortMode,
    watchedIdSet,
  ]);

  const loaded=library && libraryItems.length>0;
  React.useLayoutEffect(()=>{
    const root=page.current;
    if(!root||!loaded)return;
    const restore=Number(sessionStorage.getItem('prism-scroll'))||0;
    // The first layout pass only contains the initial cards. Restore after the
    // measured virtual spacers are committed, before listening for user scroll.
    const frame=requestAnimationFrame(()=>{
      root.scrollTop=restore;
      root.dispatchEvent(new Event('scroll'));
      root.addEventListener('scroll',save);
    });
    const save=()=>sessionStorage.setItem('prism-scroll',String(root.scrollTop));
    const wheel=(e:WheelEvent)=>{if(e.ctrlKey){e.preventDefault();setZoom(z=>Math.max(120,Math.min(300,z-Math.sign(e.deltaY)*10)))}};
    root.addEventListener('wheel',wheel,{passive:false});
    return ()=>{cancelAnimationFrame(frame);root.removeEventListener('scroll',save);root.removeEventListener('wheel',wheel)};
  },[loaded]);
  const preferred=new Set(libraryItems.filter(m=>history.slice(0,15).some(h=>h.mediaKey===m.id)).flatMap(m=>m.genres||[]));
  const filteredLibraryItems = useMemo(
    () => filteredGroups.map((g) => g.primary),
    [filteredGroups]
  );

  const availableLetters = useMemo(() => {
    const set = new Set<string>();
    mergedGroups.forEach((g) => set.add(getTitleIndexLetter(g.primary.title)));
    return Array.from(set).sort((a, b) => (a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b)));
  }, [mergedGroups]);

  const handlePlayHero = (item: LibraryItemWithEpisodes) => {
    const media = libraryItemToMedia(item);
    const hist = history.find((h) => h.mediaKey === media.mediaKey);
    const plan=viewingPlan(media.routes[0],hist);
    openPlayer({
      mediaKey: media.mediaKey,
      title: media.title,
      poster: media.poster,
      backdropUrl: media.backdropUrl,
      sourceId: media.sourceId,
      sourceName: media.sourceName,
      vodId: media.vodId,
      routes: media.routes,
      routeIndex: 0,
      episodeIndex: plan.index,
      resumeTime: plan.resume,
      type: media.type,
      year: media.year,
      remark: media.remark,
    });
  };

  const handleResumeHistory = (item: HistoryItem) => {
    const libMatch = libraryItems.find((l) => l.id === item.mediaKey);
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
    const plan=viewingPlan(routes[routeIdx],item);

    openPlayer({
      mediaKey: item.mediaKey,
      title: item.title,
      poster: libMatch?.posterUrl || item.poster,
      backdropUrl: libMatch?.backdropUrl || item.backdropUrl,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      vodId: item.vodId,
      routes,
      routeIndex: routeIdx,
      episodeIndex: plan.index,
      resumeTime: plan.resume,
      currentTime: plan.resume,
      duration: plan.next?0:item.duration,
      type: item.type,
      year: item.year,
      remark: item.remark,
    });
  };

  // 为继续观看卡片补全最新的本地缓存横版剧照
  const enrichedHistory = useMemo(() => {
    const map = new Map(libraryItems.map((i) => [i.id, i]));
    return history.slice(0, 12).map((h) => {
      const lib = map.get(h.mediaKey);
      if (!lib) return h;
      return {
        ...h,
        poster: lib.posterUrl || h.poster,
        backdropUrl: lib.backdropUrl || h.backdropUrl,
      };
    });
  }, [history, libraryItems]);

  const activeHero = heroItems[heroIdx] || null;
  const favorited=activeHero && favorites.some(f=>f.mediaKey===activeHero.id);
  const resume=activeHero && history.find(h=>h.mediaKey===activeHero.id && h.currentTime>0);
  const heroPlan=activeHero && resume ? viewingPlan(libraryItemToMedia(activeHero).routes[0],resume):null;
  const filters:[string,()=>void][]=[];
  if(series)filters.push([series,()=>setSeries('')]);
  if(facet)filters.push([facet,()=>setFacet('')]);
  if(multi)filters.push(['多版本',()=>setMulti(false)]);
  if(year)filters.push([year,()=>setYear('')]);
  if(definition)filters.push([definition,()=>setDefinition('')]);
  if(rated)filters.push(['8 分以上',()=>setRated(false)]);
  if(driveFilter!=='all')filters.push([driveGroups.find(g=>g.badge.key===driveFilter)?.badge.label||'限定来源',()=>setDriveFilter('all')]);
  if(typeFilter!=='all')filters.push([{movie:'电影',tv:'剧集',unmatched:'未匹配'}[typeFilter],()=>setTypeFilter('all')]);
  if(watchFilter!=='all')filters.push([watchFilter==='watched'?'已看':'未看',()=>setWatchFilter('all')]);
  if(letterFilter!=='ALL')filters.push([letterFilter,()=>setLetterFilter('ALL')]);
  if(genreFilter!=='全部')filters.push([genreFilter,()=>setGenreFilter('全部')]);
  useEffect(()=>{
    if(library || !activeHero)return;
    let valid=true;
    void heroColor(activeHero.backdropUrl || activeHero.posterUrl,activeHero.title).then(rgb=>{if(valid)setAmbient(rgb)});
    return ()=>{valid=false};
  },[activeHero,library]);
  const isEmptyApp = libraryItems.length === 0 && !history.length;

  const handleToggleCardSelect = (idx: number, itemId: string, shiftKey: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedIdx !== null) {
        const start = Math.min(lastSelectedIdx, idx);
        const end = Math.max(lastSelectedIdx, idx);
        for (let i = start; i <= end; i += 1) {
          const target = filteredLibraryItems[i];
          if (target) next.add(target.id);
        }
      } else if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
    setLastSelectedIdx(idx);
  };

  const handleSelectAllFiltered = () => {
    if (selectedIds.size === filteredLibraryItems.length && filteredLibraryItems.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredLibraryItems.map((i) => i.id)));
    }
  };

  const handleInvertSelection = () => {
    setSelectedIds((prev) => {
      const next = new Set<string>();
      for (const item of filteredLibraryItems) {
        if (!prev.has(item.id)) next.add(item.id);
      }
      return next;
    });
  };

  const handleBatchRemove = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || !window.prismApi || batchBusy) return;
    setBatchBusy(true);
    try {
      const count = await window.prismApi.library.removeItems(ids);
      await refreshLibrary();
      setSelectedIds(new Set());
      setLastSelectedIdx(null);
      showToast(`已从海报墙批量移除 ${count} 部影片`, 'info');
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchRescrape = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || !window.prismApi || batchBusy) return;
    setBatchBusy(true);
    try {
      const res = await window.prismApi.library.rescrapeItems(ids);
      await refreshLibrary();
      if (res?.message) {
        showToast(res.message, res.phase === 'error' ? 'warning' : 'success');
      }
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchSetWatched = async (watched: boolean) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || !window.prismApi || batchBusy) return;
    setBatchBusy(true);
    try {
      const count = await window.prismApi.library.setWatched(ids, watched);
      await refreshLibrary();
      showToast(`已将 ${count} 部影片标记为${watched ? '已看' : '未看'}`, 'success');
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <div ref={page} className="prism-page flex-1 overflow-y-auto bg-[#0C0D11]">
      {isEmptyApp && !library ? (
        <div>
          <EmptyOnboarding />
          <div className="prism-content"><HomeRecommendations /></div>
        </div>
      ) : (
        <div className="pb-12">
          {/* 1. 影院级 Hero 精选大图横幅 */}
          {!library && activeHero && (
            <section ref={banner} aria-label="媒体库精选" aria-roledescription="轮播" data-still={fixed||!inView} className="feature-screen" onMouseEnter={()=>pause(true)} onMouseLeave={()=>pause(false)}
              onFocus={()=>setFocused(true)} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setFocused(false)}} style={{'--ambient':ambient} as React.CSSProperties}>
              <FeatureArt src={activeHero.backdropUrl} poster={activeHero.posterUrl}/>
              <div className="feature-light" />
              {/* 多层影院暗角渐变，无缝融入深曜石背景 */}
              <div className="absolute inset-0 bg-gradient-to-r from-[#0C0D11] via-[#0C0D11]/72 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0C0D11] via-[#0C0D11]/25 to-transparent" />

              <div className="feature-copy absolute inset-0 flex flex-col justify-end px-7 lg:px-12 pb-9 max-w-3xl">
                <div className="hero-meta flex flex-wrap items-center gap-2 mb-2.5">
                  <span className="px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/35 text-[11px] font-medium text-sky-300">
                    {activeHero.mediaType === 'tv' ? '精选剧集' : '精选电影'}
                  </span>
                  {activeHero.rating && activeHero.rating > 0 ? (
                    <span className="px-2 py-0.5 rounded-md bg-black/55 backdrop-blur-md border border-white/10 text-[11px] font-semibold text-amber-300 flex items-center gap-1 tabular-nums">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      {activeHero.rating.toFixed(1)}
                    </span>
                  ) : null}
                  {activeHero.year && (
                    <span className="text-xs text-zinc-300 tabular-nums">{activeHero.year}</span>
                  )}
                  {activeHero.specs.slice(0, 2).map((sp) => (
                    <span
                      key={sp}
                      className="px-1.5 py-0.5 rounded bg-white/10 backdrop-blur-md text-[10px] font-medium text-zinc-200 border border-white/10"
                    >
                      {sp}
                    </span>
                  ))}
                </div>

                <h1 className="text-3xl lg:text-5xl font-semibold text-white tracking-tight drop-shadow-md line-clamp-2">
                  <FilmTitle title={activeHero.title} url={activeHero.logoUrl}/>
                </h1>

                {!!activeHero.genres?.length && <div className="feature-genres">{activeHero.genres.slice(0,3).join('　·　')}</div>}
                {activeHero.overview && (
                  <p className="text-xs lg:text-[13px] text-zinc-300/90 mt-2 line-clamp-2 leading-relaxed max-w-xl">
                    {activeHero.overview}
                  </p>
                )}

                <div className="flex items-center gap-3 mt-5">
                  <button
                    onClick={() => handlePlayHero(activeHero)}
                    className="h-10 px-5 rounded-full bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold flex items-center gap-2 shadow-xl transition-all active:scale-95"
                  >
                    <Play className="w-4 h-4 fill-zinc-950" />
                    {heroPlan?.next?'播放下一集':heroPlan?.complete?'重新播放':heroPlan?.resume?'继续播放':'立即播放'}
                  </button>
                  <button
                    onClick={() => openLibraryDetail(activeHero,mergedGroups.find(g=>g.versions.some(v=>v.id===activeHero.id))?.versions)}
                    className="h-10 px-4 rounded-full bg-white/[0.1] hover:bg-white/[0.18] backdrop-blur-md border border-white/15 text-zinc-100 text-xs font-medium flex items-center gap-1.5 transition-all"
                  >
                    <Info className="w-4 h-4" />
                    影片详情
                  </button>
                  <button className="hero-save" aria-pressed={!!favorited} title={favorited?'取消收藏':'加入收藏'} aria-label={favorited?'取消收藏':'加入收藏'}
                    onClick={async()=>{
                      const media=libraryItemToMedia(activeHero);
                      const added=await toggleFavorite({mediaKey:media.mediaKey,title:media.title,poster:media.poster,sourceId:media.sourceId,
                        sourceName:media.sourceName,vodId:media.vodId,type:media.type,year:media.year,remark:media.remark,addedAt:Date.now(),routes:media.routes});
                      showToast(added?'已加入收藏夹':'已取消收藏',added?'success':'info');
                    }}><Heart size={18} fill={favorited?'currentColor':'none'}/></button>
                </div>
              </div>

              {heroItems.length>1 && <div className="feature-picker">
                <div className="picker-controls">
                  <button aria-label="上一部" onClick={()=>setHeroIdx((heroIdx+heroItems.length-1)%heroItems.length)}><ChevronLeft size={17}/></button>
                  <span>{String(heroIdx+1).padStart(2,'0')} <i>/ {String(heroItems.length).padStart(2,'0')}</i></span>
                  <button aria-label="下一部" onClick={()=>setHeroIdx((heroIdx+1)%heroItems.length)}><ChevronRight size={17}/></button>
                  {!appearance.reduceMotion && <button aria-label={fixed?'自动轮播':'暂停轮播'} title={fixed?'自动轮播':'暂停轮播'}
                    onClick={()=>{if(fixed)setFocused(false);setFixed(!fixed);localStorage.setItem('prism-fixed-hero',String(!fixed))}}>
                    {fixed?<Play size={14}/>:<Pause size={14}/>}</button>}
                </div>
                <div className="picker-art">{heroItems.map((item,i)=><button key={item.id} title={item.title}
                  aria-label={'展示'+item.title} aria-pressed={heroIdx===i} onClick={()=>setHeroIdx(i)}>
                  <PosterArt src={item.backdropUrl||item.posterUrl||''} title={item.title}/>
                </button>)}</div>
              </div>}
            </section>
          )}

          <div className="prism-content">
            {!library && <ShelfOptions order={order} reorder={setOrder} hidden={hiddenShelves} hide={setHiddenShelves}/>}
            {library && <header className="collection-head"><div className="library-name"><h1>媒体库</h1><p>{filteredGroups.length} 部作品 · {filteredGroups.reduce((n,g)=>n+g.versions.length,0)} 个版本</p><div className="layout-modes" role="group" aria-label="媒体库视图">
                {([['grid','海报',LayoutGrid],['large','大屏',Maximize2],['list','列表',List]] as const).map(([id,name,Icon])=>
                  <button key={id} title={name} aria-label={name} aria-pressed={layout===id} onClick={()=>{setLayout(id);localStorage.setItem('prism-layout',id)}}><Icon size={17}/></button>)}
              </div></div>
              <div className="view-choices">
                <input className="facet" value={facet} aria-label="按片名、文件夹、系列、演员或导演筛选" placeholder="片名、演员、导演、文件夹" onChange={e=>setFacet(e.target.value)}/>
                {layout!=='list' && <input title="海报尺寸 · Ctrl + 滚轮" aria-label="海报尺寸" type="range" className="w-20 accent-sky-400" min={120} max={300} value={zoom} onChange={e=>setZoom(Number(e.target.value))}/>}
                <button className="flex items-center gap-1.5" aria-controls="library-filters" aria-expanded={filterOpen}
                  onClick={()=>{setFilterOpen(!filterOpen);localStorage.setItem('prism-filter-panel',filterOpen?'closed':'open')}}><SlidersHorizontal size={14}/>{filterOpen?'收起筛选':'展开筛选'}</button>
                <button aria-pressed={multi} onClick={()=>setMulti(!multi)}>多版本</button>
                {(seriesOptions.length>0||series) && <select className="max-w-44" aria-label="系列影片" value={series} onChange={e=>setSeries(e.target.value)}>
                  <option value="">全部系列</option>
                  {seriesOptions.map(([name,n])=><option key={name} value={name}>{name} · {n} 部</option>)}
                </select>}
                <select aria-label="画质" value={definition} onChange={e=>setDefinition(e.target.value)}><option value="">全部画质</option>{['4K','1080P','HDR','DV'].map(v=><option key={v}>{v}</option>)}</select>
                <select aria-label="年份" value={year} onChange={e=>setYear(e.target.value)}><option value="">全部年份</option>{[...new Set(libraryItems.map(v=>v.year).filter(Boolean))].sort().reverse().map(v=><option key={v}>{v}</option>)}</select>
                <button aria-pressed={rated} onClick={()=>setRated(!rated)}>★ 8 分以上</button>

              </div>
              {!!filters.length && <div className="filter-summary" aria-label="当前筛选">
                {filters.map(([label,remove],i)=><button key={i} onClick={remove} title={'移除筛选 '+label}><span>{label}</span><X size={13}/></button>)}
                <button onClick={()=>filters.forEach(([,remove])=>remove())}>清除全部</button>
              </div>}
            </header>}
            {/* 2. 继续观看（无记录时自动隐藏，不占空位） */}
            {!library && enrichedHistory.length > 0 && (
              <section>
                <div className="flex items-center justify-between mb-3.5">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-sky-400" />
                    <h2 className="text-sm font-semibold text-zinc-100">继续观看</h2>
                  </div>
                  <button
                    onClick={() => navigate('/history')}
                    className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
                  >
                    全部记录
                  </button>
                </div>

                <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                  {enrichedHistory.map((item) => (
                    <ContinueWatchCard
                      key={item.mediaKey}
                      item={item}
                      onResume={handleResumeHistory}
                    />
                  ))}
                </div>
              </section>
            )}

            {!library && <>
              {order.filter(name=>!hiddenShelves.includes(name)).map(name=>{
                const idx=['最新入库','电影','剧集','动漫','为你推荐'].indexOf(name);
                const rows=mergedGroups.filter(({primary:m})=>idx===4 ? (!history.some(h=>h.mediaKey===m.id) && m.genres?.some(g=>preferred.has(g))) : idx===0 || (idx===3 ? m.genres?.some(g=>/动画|动漫/.test(g)) : m.mediaType===(idx===1?'movie':'tv')))
                  .sort(({primary:a},{primary:b})=>idx===0?b.addedAt-a.addedAt:(b.rating||0)-(a.rating||0)).slice(0,16);
                if(!rows.length || (idx>0 && mergedGroups.length<6 && !hiddenShelves.includes('最新入库')))return null;
                return <section key={name} onDragOver={e=>e.preventDefault()} onDrop={e=>{
                  const from=e.dataTransfer.getData('text/prism-shelf');
                  if(!order.includes(from))return;
                  e.stopPropagation();e.preventDefault();
                  const next=order.filter(x=>x!==from);next.splice(order.indexOf(name),0,from);
                  setOrder(next);localStorage.setItem('prism-shelves',next.join('|'));
                }}><CinemaShelf name={name} heading={<><h2 draggable title="拖动调整栏目位置" onDragStart={e=>e.dataTransfer.setData('text/prism-shelf',name)}>{name}</h2>
                  <button onClick={()=>navigate('/library')}>浏览媒体库 <ChevronRight size={16}/></button></>}>
                  {rows.map(({primary:m,versions})=>
                    <article key={m.id}>
                      <button className="film-art" onClick={()=>openLibraryDetail(m,versions)}>
                        {m.posterUrl?<PosterArt src={m.posterUrl} title={m.title}/>:<span>{m.title}</span>}
                        {!!m.rating && <small>★ {m.rating.toFixed(1)}</small>}
                        {!!m.specs.length && <em>{m.specs.slice(0,2).join(' · ')}</em>}
                      </button>
                      <button className="film-start" aria-label={'播放'+m.title} onClick={()=>handlePlayHero(m)}><Play size={17} fill="currentColor"/></button>
                      <button className="film-label" onClick={()=>openLibraryDetail(m,versions)}>{m.title}</button>
                      <p>{[m.year,m.genres?.[0],versions.length>1?versions.length+' 个版本':''].filter(Boolean).join(' · ')}</p>
                    </article>)}</CinemaShelf></section>
              })}
              <HomeRecommendations />
            </>}
            {library && <section className="space-y-4">
              <div id="library-filters" hidden={!filterOpen && !manageMode} className="sticky top-0 z-20 -mx-7 px-7 py-3 bg-[#0C0D11]/90 backdrop-blur-xl border-b border-white/[0.05] space-y-2.5">
                {/* 云盘切换胶囊行（清晰区分夸克网盘 / 百度网盘等资源） */}
                {(driveGroups.length > 1 || driveFilter!=='all') && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <button
                      onClick={() => setDriveFilter('all')}
                      className={`px-3 py-1 rounded-full text-xs font-medium shrink-0 transition-all border ${
                        driveFilter === 'all'
                          ? 'bg-white text-zinc-950 border-white shadow-sm'
                          : 'bg-white/[0.04] text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
                      }`}
                    >
                      全部来源 ({libraryItems.length})
                    </button>
                    {driveGroups.map(({ badge, count }) => {
                      const active = driveFilter === badge.key;
                      return (
                        <button
                          key={badge.key}
                          onClick={() => setDriveFilter(badge.key)}
                          className={`px-3 py-1 rounded-full text-xs font-medium shrink-0 transition-all border ${
                            active
                              ? `${badge.activeTabClass} border-transparent`
                              : 'bg-white/[0.04] text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
                          }`}
                        >
                          {badge.label} ({count})
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* 左侧：分类胶囊 + 横向滚动题材 */}
                <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1 basis-[310px]">
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.06] shrink-0">
                    {(
                      [
                        { id: 'all', label: `全部 ${libraryItems.length}` },
                        { id: 'movie', label: '电影' },
                        { id: 'tv', label: '剧集' },
                        ...(unmatchedCount > 0
                          ? [{ id: 'unmatched', label: `未匹配 ${unmatchedCount}` }]
                          : []),
                      ] as Array<{ id: MediaTypeFilter; label: string }>
                    ).map((t) => (
                      <button
                        key={t.id}
                        onClick={() => setTypeFilter(t.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                          typeFilter === t.id
                            ? 'bg-sky-500 text-white shadow-sm'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {allGenres.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                      {allGenres.map((g) => (
                        <button
                          key={g}
                          onClick={() => setGenreFilter(g)}
                          className={`px-2.5 py-1 rounded-full text-[11px] shrink-0 transition-colors border ${
                            genreFilter === g
                              ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                              : 'bg-white/[0.03] text-zinc-400 border-white/[0.06] hover:text-zinc-200 hover:bg-white/[0.06]'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* 右侧：排序 + 操作按钮 */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() =>
                      setWatchFilter((prev) =>
                        prev === 'all' ? 'unwatched' : prev === 'unwatched' ? 'watched' : 'all'
                      )
                    }
                    title="循环筛选：全部 / 仅看未看 / 仅看已看"
                    className={`h-8 px-2.5 rounded-lg border text-xs flex items-center gap-1 transition-colors ${
                      watchFilter !== 'all'
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200 font-medium'
                        : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-zinc-300'
                    }`}
                  >
                    {watchFilter === 'unwatched' ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        仅未看
                      </>
                    ) : watchFilter === 'watched' ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        仅已看
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5 opacity-60" />
                        观看态
                      </>
                    )}
                  </button>

                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    className="h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-200 focus:outline-none focus:border-sky-400/50"
                  >
                    <option value="addedAt" className="bg-zinc-900">
                      最近入库
                    </option>
                    <option value="rating" className="bg-zinc-900">
                      评分最高
                    </option>
                    <option value="year" className="bg-zinc-900">
                      上映年份
                    </option>
                    <option value="title" className="bg-zinc-900">
                      按片名 A-Z
                    </option>
                  </select>

                  {unmatchedCount > 0 && (
                    <button
                      onClick={async () => {
                        const res = await window.prismApi?.library.rescrapeUnmatched();
                        await refreshLibrary();
                        if (res?.message) {
                          showToast(
                            res.message,
                            res.phase === 'error' ? 'warning' : 'success'
                          );
                        }
                      }}
                      disabled={scanProgress?.running}
                      className="h-8 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-xs text-amber-200 flex items-center gap-1.5 disabled:opacity-50 transition-colors"
                    >
                      <SearchCheck className="w-3.5 h-3.5" />
                      补刮 ({unmatchedCount})
                    </button>
                  )}

                  {libraryItems.length > 0 && (
                    <button
                      onClick={toggleManageMode}
                      title="开启多选模式，批量移除或重新刮削影片（按住 Shift 支持连选）"
                      className={`h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                        manageMode
                          ? 'bg-sky-500/25 border-sky-400/50 text-sky-200'
                          : 'bg-white/[0.05] hover:bg-white/[0.11] border-white/[0.08] text-zinc-200'
                      }`}
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      {manageMode ? '退出多选' : '批量管理'}
                    </button>
                  )}

                  <button
                    onClick={() => void startLibraryScan()}
                    disabled={scanProgress?.running}
                    className="h-8 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-50 transition-colors shadow-sm"
                  >
                    {scanProgress?.running ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    {scanProgress?.running ? '扫描中…' : '扫描更新'}
                  </button>
                </div>
                </div>
              </div>

              {/* 实时扫描进度条 */}
              {scanProgress?.running && (
                <div className="px-4 py-2.5 rounded-xl bg-sky-500/10 border border-sky-400/25 flex items-center justify-between gap-3 text-xs text-sky-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <Loader2 className="w-4 h-4 animate-spin text-sky-400 shrink-0" />
                    <span className="truncate">{scanProgress.message}</span>
                  </div>
                  <span className="text-[11px] text-sky-300 shrink-0 tabular-nums">
                    已发现 {scanProgress.discoveredVideos} 部 · 已刮削 {scanProgress.scrapedCount}/
                    {scanProgress.scrapeTotal}
                  </span>
                </div>
              )}

              {/* P2：当影片较多时展示 A-Z 首字母快速定位条 */}
              {mergedGroups.length >= 16 && availableLetters.length > 3 && (
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5 text-[11px]">
                  <button
                    onClick={() => setLetterFilter('ALL')}
                    className={`px-2 py-0.5 rounded-md font-medium shrink-0 transition-colors ${
                      letterFilter === 'ALL'
                        ? 'bg-sky-500 text-white'
                        : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    全部字母
                  </button>
                  {availableLetters.map((ch) => (
                    <button
                      key={ch}
                      onClick={() => setLetterFilter((prev) => (prev === ch ? 'ALL' : ch))}
                      className={`w-6 h-6 rounded-md font-mono shrink-0 flex items-center justify-center transition-colors ${
                        letterFilter === ch
                          ? 'bg-sky-500 text-white font-semibold'
                          : 'bg-white/[0.03] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100'
                      }`}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              )}

              {/* 海报网格（同片多版本已自动合并，支持已看角标与多选管理） */}
              {filteredGroups.length > 0 ? (
                <CollectionWindow count={filteredGroups.length} layout={layout} zoom={layout==='large'?zoom+70:zoom}>
                  {(start,end)=>filteredGroups.slice(start,end).map(({ primary: item, versions }, offset) => {
                    const cardIdx=start+offset;
                    const drive = detectLibraryItemDrive(item);
                    const isSelected = manageMode && selectedIds.has(item.id);
                    const isWatched = versions.some((v) => watchedIdSet.has(v.id));
                    return (
                    <button
                      key={item.id}
                      onClick={(e) => {
                        if (manageMode) {
                          handleToggleCardSelect(cardIdx, item.id, e.shiftKey);
                        } else {
                          openLibraryDetail(item, versions);
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({ x: e.clientX, y: e.clientY, item });
                      }}
                      title={
                        manageMode
                          ? '点击勾选 / 取消勾选，按住 Shift 可连续多选'
                          : `[${drive.label}${versions.length > 1 ? ` · 共${versions.length}版本` : ''}] 点击查看详情，右键可重匹配/标记已看/改名`
                      }
                      className="group flex flex-col text-left focus:outline-none"
                    >
                      <div
                        className={`relative aspect-[2/3] w-full rounded-2xl overflow-hidden cinema-card transition-all duration-200 ${
                          isSelected
                            ? 'ring-2 ring-sky-400 border-sky-400 scale-[0.98]'
                            : 'group-hover:border-sky-400/45 group-hover:-translate-y-1'
                        }`}
                      >
                        {item.posterUrl ? (
                          <PosterArt
                            src={item.posterUrl}
                            title={item.title}
                            className={`w-full h-full object-cover transition-transform duration-500 ${
                              isSelected ? 'brightness-75' : 'group-hover:scale-[1.04]'
                            }`}
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-2.5 bg-gradient-to-br from-zinc-800/75 to-zinc-950 p-4 text-center">
                            <Film className="w-8 h-8 text-zinc-600" />
                            <span className="text-xs font-medium text-zinc-300 line-clamp-2">
                              {item.title}
                            </span>
                            <span className="text-[10px] text-amber-300/80 px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-400/20">
                              右键匹配 TMDB
                            </span>
                          </div>
                        )}

                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-60 group-hover:opacity-95 transition-opacity" />

                        {/* 悬停中央柔和播放指示（多选模式下隐藏播放图标） */}
                        {!manageMode && (
                          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                            <div className="w-11 h-11 rounded-full bg-white/90 text-zinc-950 flex items-center justify-center shadow-2xl scale-90 group-hover:scale-100 transition-transform">
                              <Play className="w-5 h-5 fill-zinc-950 ml-0.5" />
                            </div>
                          </div>
                        )}

                        {/* 左上角：多选复选框 或 所属网盘/多版本微标 */}
                        {manageMode ? (
                          <span
                            className={`absolute top-2.5 left-2.5 w-6 h-6 rounded-lg flex items-center justify-center border shadow-md transition-colors ${
                              isSelected
                                ? 'bg-sky-500 border-sky-300 text-white'
                                : 'bg-black/65 border-white/30 text-transparent'
                            }`}
                          >
                            <Check className="w-4 h-4 stroke-[2.8]" />
                          </span>
                        ) : (
                          <div className="absolute top-2.5 left-2.5 flex items-center gap-1">
                            <span
                              className={`px-1.5 py-0.5 rounded-md backdrop-blur-md text-[10px] font-medium border ${drive.badgeClass}`}
                            >
                              {drive.shortLabel}
                            </span>
                            {versions.length > 1 && (
                              <span className="px-1.5 py-0.5 rounded-md bg-black/70 backdrop-blur-md text-[10px] font-semibold text-sky-200 border border-sky-400/35">
                                {versions.length}版
                              </span>
                            )}
                            {isWatched && (
                              <span
                                title="已观看"
                                className="w-5 h-5 rounded-md bg-emerald-500/85 text-white flex items-center justify-center shadow"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                              </span>
                            )}
                          </div>
                        )}

                        {/* 右上角：精致评分徽章 */}
                        {item.rating && item.rating > 0 ? (
                          <span className="absolute top-2.5 right-2.5 px-1.5 py-0.5 rounded-md bg-black/65 backdrop-blur-md text-[10px] font-semibold text-amber-300 border border-white/10 flex items-center gap-0.5 tabular-nums">
                            <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                            {item.rating.toFixed(1)}
                          </span>
                        ) : null}

                        {/* 左下角：清晰度/剧集数胶囊 */}
                        <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1">
                          {item.specs[0] && (
                            <span className="px-1.5 py-0.5 rounded-md bg-black/65 backdrop-blur-md text-[10px] font-medium text-sky-200 border border-white/10">
                              {item.specs[0]}
                            </span>
                          )}
                          {item.mediaType === 'tv' && (
                            <span className="px-1.5 py-0.5 rounded-md bg-black/65 backdrop-blur-md text-[10px] text-zinc-200 border border-white/10 ml-auto">
                              {item.episodes.length} 集
                            </span>
                          )}
                        </div>
                      </div>

                      {layout==='list' && <span className="list-info">{[item.specs.join(' · '),drive.label,versions.length+' 个版本',item.rating ? '★ '+item.rating.toFixed(1) : ''].filter(Boolean).join('　')}</span>}
                      <div className="mt-2.5 px-0.5">
                        <div className="text-[13px] font-medium text-zinc-100 truncate group-hover:text-sky-300 transition-colors">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate mt-0.5 tabular-nums">
                          {[item.year, item.genres?.[0] || (item.mediaType === 'tv' ? '剧集' : '电影')]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                    </button>
                    );
                  })}
                </CollectionWindow>
              ) : (
                <div className="py-16 rounded-2xl cinema-card flex flex-col items-center justify-center gap-3 text-zinc-400">
                  <Sparkles className="w-8 h-8 text-sky-400/70" />
                  <div className="text-sm text-zinc-200">
                    {libraryItems.length === 0
                      ? '云盘已连接，点击右上角「扫描更新」生成影院海报墙'
                      : '当前筛选条件下暂无影片'}
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    {libraryItems.length === 0 ? (
                      <button
                        onClick={() => void startLibraryScan()}
                        className="h-8 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs text-white font-medium"
                      >
                        立即扫描入库
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setFacet('');setMulti(false);setDefinition('');setRated(false);setYear('');
                          setDriveFilter('all');
                          setTypeFilter('all');
                          setWatchFilter('all');
                          setLetterFilter('ALL');
                          setGenreFilter('全部');
                        }}
                        className="h-8 px-4 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs text-zinc-200"
                      >
                        重置筛选
                      </button>
                    )}
                    <button
                      onClick={() => navigate('/files')}
                      className="h-8 px-4 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-300 flex items-center gap-1.5"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      浏览原始文件
                    </button>
                  </div>
                </div>
              )}
            </section>}
          </div>
        </div>
      )}

      {/* 右键海报快捷菜单 */}
      {contextMenu && (
        <div
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 200),
            top: Math.min(contextMenu.y, window.innerHeight - 160),
          }}
          className="fixed z-50 w-48 py-1.5 rounded-xl glass-panel shadow-2xl border border-white/10 text-xs"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              setRematchTarget(contextMenu.item);
              setContextMenu(null);
            }}
            className="w-full px-3 py-2 text-left text-zinc-200 hover:bg-sky-500/20 hover:text-sky-200 flex items-center gap-2"
          >
            <SearchCheck className="w-3.5 h-3.5 text-sky-400" />
            手动搜索重匹配 TMDB
          </button>
          <button
            onClick={() => {
              setRenameTarget(contextMenu.item);
              setRenameDraft(contextMenu.item.title);
              setContextMenu(null);
            }}
            className="w-full px-3 py-2 text-left text-zinc-200 hover:bg-white/10 flex items-center gap-2"
          >
            <Edit3 className="w-3.5 h-3.5 text-amber-400" />
            自定义修改显示片名
          </button>
          <button
            onClick={async () => {
              const target = contextMenu.item;
              const nextWatched = !watchedIdSet.has(target.id);
              setContextMenu(null);
              await window.prismApi?.library.setWatched([target.id], nextWatched);
              await refreshLibrary();
              showToast(`已将《${target.title}》标为${nextWatched ? '已看' : '未看'}`, 'success');
            }}
            className="w-full px-3 py-2 text-left text-zinc-200 hover:bg-emerald-500/20 hover:text-emerald-200 flex items-center gap-2"
          >
            {watchedIdSet.has(contextMenu.item.id) ? (
              <>
                <EyeOff className="w-3.5 h-3.5 text-zinc-400" />
                标记为未看
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 text-emerald-400" />
                标记为已看
              </>
            )}
          </button>
          <button
            onClick={() => {
              const targetId = contextMenu.item.id;
              setContextMenu(null);
              setManageMode(true);
              setSelectedIds(new Set([targetId]));
            }}
            className="w-full px-3 py-2 text-left text-zinc-200 hover:bg-white/10 flex items-center gap-2"
          >
            <CheckSquare className="w-3.5 h-3.5 text-sky-400" />
            多选批量管理
          </button>
          <div className="my-1 border-t border-white/[0.07]" />
          <button
            onClick={async () => {
              const target = contextMenu.item;
              setContextMenu(null);
              await window.prismApi?.library.removeItem(target.id);
              await refreshLibrary();
              showToast(`已从海报墙移除《${target.title}》`, 'info');
            }}
            className="w-full px-3 py-2 text-left text-rose-300 hover:bg-rose-500/20 flex items-center gap-2"
          >
            <Trash2 className="w-3.5 h-3.5" />
            从海报墙移除
          </button>
        </div>
      )}

      {/* 自定义片名弹窗 */}
      {renameTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setRenameTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl glass-panel p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-white">修改海报显示片名</h3>
            <input
              type="text"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              autoFocus
              onKeyDown={async (e) => {
                if (e.key === 'Enter' && renameDraft.trim()) {
                  await window.prismApi?.library.renameItem(renameTarget.id, renameDraft.trim());
                  await refreshLibrary();
                  setRenameTarget(null);
                  showToast('已更新影片名称', 'success');
                }
              }}
              className="w-full h-9 px-3 rounded-lg bg-white/[0.06] border border-white/[0.1] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/60"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setRenameTarget(null)}
                className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-300"
              >
                取消
              </button>
              <button
                onClick={async () => {
                  if (!renameDraft.trim()) return;
                  await window.prismApi?.library.renameItem(renameTarget.id, renameDraft.trim());
                  await refreshLibrary();
                  setRenameTarget(null);
                  showToast('已更新影片名称', 'success');
                }}
                className="h-8 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs text-white font-medium"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 底部多选批量操作悬浮条 */}
      {manageMode && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-2xl glass-panel border border-sky-400/35 shadow-2xl flex flex-wrap items-center gap-2.5 text-xs">
          <span className="text-zinc-200 font-medium tabular-nums">
            已选 <strong className="text-sky-300">{selectedIds.size}</strong> /{' '}
            {filteredLibraryItems.length} 部
          </span>
          <span className="text-[10px] text-zinc-500 hidden sm:inline">（按住 Shift 可连选）</span>

          <div className="w-px h-4 bg-white/10 mx-0.5" />

          <button
            onClick={handleSelectAllFiltered}
            className="h-7 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-zinc-200 flex items-center gap-1"
          >
            {selectedIds.size === filteredLibraryItems.length && filteredLibraryItems.length > 0 ? (
              <Square className="w-3 h-3" />
            ) : (
              <CheckSquare className="w-3 h-3" />
            )}
            {selectedIds.size === filteredLibraryItems.length && filteredLibraryItems.length > 0
              ? '取消全选'
              : '全选当前'}
          </button>

          <button
            onClick={handleInvertSelection}
            className="h-7 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-zinc-200"
          >
            反选
          </button>

          <button
            onClick={() => void handleBatchSetWatched(true)}
            disabled={selectedIds.size === 0 || batchBusy}
            className="h-7 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 disabled:opacity-45 text-emerald-200 flex items-center gap-1"
          >
            <Eye className="w-3 h-3" />
            标为已看
          </button>

          <button
            onClick={() => void handleBatchRescrape()}
            disabled={selectedIds.size === 0 || batchBusy || scanProgress?.running}
            className="h-7 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 disabled:opacity-45 text-amber-200 flex items-center gap-1"
          >
            {batchBusy ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <SearchCheck className="w-3 h-3" />
            )}
            批量重刮 TMDB
          </button>

          <button
            onClick={() => void handleBatchRemove()}
            disabled={selectedIds.size === 0 || batchBusy}
            className="h-7 px-3 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/40 disabled:opacity-45 text-rose-200 flex items-center gap-1 font-medium"
          >
            <Trash2 className="w-3 h-3" />
            批量移除 ({selectedIds.size})
          </button>

          <button
            onClick={toggleManageMode}
            title="退出批量管理"
            className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300 flex items-center justify-center"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 右键海报手动重新匹配 TMDB */}
      {rematchTarget && (
        <TmdbMatchModal
          open={true}
          itemId={rematchTarget.id}
          initialTitle={rematchTarget.title}
          initialType={rematchTarget.mediaType}
          onClose={() => setRematchTarget(null)}
          onMatched={async () => {
            setRematchTarget(null);
            await refreshLibrary();
            showToast('已重新匹配 TMDB 元数据与高清海报', 'success');
          }}
        />
      )}
    </div>
  );
};
