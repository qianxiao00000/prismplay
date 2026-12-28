import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ActivePlaybackSession,
  AggregatedMediaItem,
  AlistRuntimeStatus,
  AppSettings,
  FavoriteItem,
  HistoryItem,
  LibraryItemWithEpisodes,
  LibraryScanProgress,
  RouteItem,
  SourceConfig,
  UpdateStatePayload,
} from '@/types/media';
import { toLocalFileUrl } from '@/utils/format';

interface ToastMessage {
  id: number;
  text: string;
  type?: 'info' | 'success' | 'warning';
}

interface AppContextValue {
  ready: boolean;
  startupError:boolean;
  retryStartup:()=>void;
  appVersion: string;
  dataDir: string;
  sources: SourceConfig[];
  history: HistoryItem[];
  favorites: FavoriteItem[];
  searchHistory: string[];
  settings: AppSettings;
  libraryItems: LibraryItemWithEpisodes[];
  scanProgress: LibraryScanProgress | null;
  alistStatus: AlistRuntimeStatus | null;
  refreshAlistStatus: () => Promise<void>;
  selectedSourceIds: string[];
  setSelectedSourceIds: React.Dispatch<React.SetStateAction<string[]>>;
  isMaximized: boolean;
  isFullScreen: boolean;
  isMiniMode: boolean;
  showShortcuts: boolean;
  setShowShortcuts: React.Dispatch<React.SetStateAction<boolean>>;
  updateState: UpdateStatePayload;
  dismissUpdateBanner: boolean;
  setDismissUpdateBanner: React.Dispatch<React.SetStateAction<boolean>>;
  activePlayback: ActivePlaybackSession | null;
  setActivePlayback: React.Dispatch<React.SetStateAction<ActivePlaybackSession | null>>;
  selectedDetailMedia: AggregatedMediaItem | null;
  setSelectedDetailMedia: React.Dispatch<React.SetStateAction<AggregatedMediaItem | null>>;
  toast: ToastMessage | null;
  showToast: (text: string, type?: ToastMessage['type']) => void;
  refreshStore: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
  startLibraryScan: (options?: { sourceId?: string; forceFull?: boolean }) => Promise<void>;
  scanTargetedImport: (options: {
    provider?: 'quark' | 'baidu';
    targetDirPath?: string;
    expectedTitle?: string;
  }) => Promise<void>;
  saveSources: (next: SourceConfig[]) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  addSearchHistory: (keyword: string) => Promise<void>;
  clearSearchHistory: () => Promise<void>;
  upsertHistory: (item: HistoryItem) => Promise<void>;
  removeHistory: (mediaKey: string) => Promise<void>;
  clearHistory: () => Promise<void>;
  toggleFavorite: (item: FavoriteItem) => Promise<boolean>;
  removeFavorite: (mediaKey: string) => Promise<void>;
  clearFavorites: () => Promise<void>;
  openDetail: (media: AggregatedMediaItem) => void;
  openLibraryDetail: (item: LibraryItemWithEpisodes, mergedVersions?: LibraryItemWithEpisodes[]) => void;
  openPlayer: (session: ActivePlaybackSession) => void;
  playLocalOrUrl: (target: string, displayName?: string) => void;
}

const DEFAULT_SETTINGS: AppSettings = {
  hardwareAcceleration: true,
  tmdbApiKey: '',
  tmdbApiBaseUrl: 'https://api.themoviedb.org/3',
  tmdbImageBaseUrl: 'https://image.tmdb.org/t/p',
  proxyUrl: '',
  githubProxyUrl: '',
  alistExePath: '',
  alistAutoStart: true,
  externalPlayerPath: '',
  bossKey: 'Alt+B',
  minimizeToTray: true,
  customDataDir: '',
  cacheDir: '',
  maxCacheSizeGB: 10,
  autoCheckUpdate: true,
  defaultPlaybackRate: 1,
  autoSkipIntroOutro: false,
  quarkStartMode: 'original',
  ambientGlowEnabled: true,
  localMediaDirs: [],
  sheetBookmarks: [],
  resourceSheetUrl: 'https://docs.qq.com/sheet/DYmRQcGJxeUVEZkVL?tab=000001',
  quarkDefaultDirId: '',
  quarkDefaultDirPath: '/PrismPlay',
  baiduDefaultDirPath: '/PrismPlay',
};

export function libraryItemToMedia(
  item: LibraryItemWithEpisodes,
  mergedVersions?: LibraryItemWithEpisodes[]
): AggregatedMediaItem {
  const versionList =
    mergedVersions && mergedVersions.length > 1
      ? mergedVersions
      : [item];

  // 将同片多版本（例如 夸克 4K + 百度 1080P + 本地硬盘）合并为同一部详情页的多条版本线路
  const routes: RouteItem[] = versionList.map((ver) => {
    const isLocal =
      ver.sourceType === 'local' ||
      ver.sourceId === 'local_disk' ||
      ver.episodes[0]?.rawUrl?.startsWith('file://');
    const qualityTag = ver.specs[0] || (isLocal ? '本地原画' : '原画');
    return {
      id: `${ver.sourceId}__lib__${ver.id}`,
      sourceId: ver.sourceId,
      sourceName: ver.sourceName,
      routeName: isLocal
        ? `本地硬盘 · ${qualityTag}`
        : `${ver.sourceName} · ${qualityTag}`,
      quality: qualityTag,
      episodes: ver.episodes.map((ep, idx) => ({
        id: ep.id,
        title: ep.title,
        url: ep.rawUrl,
        episodeNumber: ep.episodeNumber,
        seasonNumber: ep.seasonNumber,
        overview: ep.overview,
        stillUrl: ep.stillUrl,
        specs: ep.specs,
        isWebDav: !isLocal,
        sourceId: ep.sourceId,
        subtitles: ep.subtitles || [],
        index: idx,
      })),
    };
  });

  const mergedSpecs = Array.from(new Set(versionList.flatMap((v) => v.specs || [])));
  const sourceNames = Array.from(new Set(versionList.map((v) => v.sourceName)));

  return {
    mediaKey: item.id,
    libraryItemId: item.id,
    isLibraryItem: true,
    mediaType: item.mediaType,
    title: item.title,
    poster: item.posterUrl,
    backdropUrl: item.backdropUrl,
    year: item.year,
    rating: item.rating,
    genres: item.genres,
    specs: mergedSpecs,
    cast: item.cast,
    type: item.mediaType === 'tv' ? '剧集' : '电影',
    remark:
      item.mediaType === 'tv'
        ? `共 ${item.episodes.length} 集`
        : mergedSpecs.slice(0, 2).join(' · ') || '原画',
    quality: mergedSpecs[0] || '原画',
    overview: item.overview,
    sourceId: item.sourceId,
    sourceName: sourceNames.join(' / '),
    vodId: item.id,
    sourceNames,
    routes,
  };
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();

  const [startupError,setStartupError]=useState(false);
  const [ready, setReady] = useState(false);
  const [appVersion, setAppVersion] = useState('2.3.0');
  const [dataDir, setDataDir] = useState('');
  const [sources, setSources] = useState<SourceConfig[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [libraryItems, setLibraryItems] = useState<LibraryItemWithEpisodes[]>([]);
  const [scanProgress, setScanProgress] = useState<LibraryScanProgress | null>(null);
  const [alistStatus, setAlistStatus] = useState<AlistRuntimeStatus | null>(null);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isMiniMode, setIsMiniMode] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [updateState, setUpdateState] = useState<UpdateStatePayload>({ status: 'idle' });
  const [dismissUpdateBanner, setDismissUpdateBanner] = useState(false);
  const [activePlayback, setActivePlayback] = useState<ActivePlaybackSession | null>(null);
  const [selectedDetailMedia, setSelectedDetailMedia] = useState<AggregatedMediaItem | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((text: string, type: ToastMessage['type'] = 'info') => {
    const id = Date.now();
    setToast({ id, text, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3400);
  }, []);

  const refreshLibrary = useCallback(async () => {
    if (!window.prismApi) return;
    const items = await window.prismApi.library.getItems();
    setLibraryItems(items || []);
  }, []);

  const refreshAlistStatus = useCallback(async () => {
    if (!window.prismApi) return;
    const st = await window.prismApi.alist.getStatus();
    setAlistStatus(st);
  }, []);

  const refreshStore = useCallback(async () => {
    const api = window.prismApi;
    if (!api) {
      setReady(true);
      return;
    }
    let timer=0;
    const limit=new Promise<never>((_,reject)=>{
      timer=window.setTimeout(()=>reject(new Error('媒体库加载超时')),15000);
    });
    const [all, ver, dir, isMax, isFull, mini, upd, libItems, alistSt] = await Promise.race([limit,Promise.all([
      api.store.getAll(),
      api.app.getVersion(),
      api.app.getDataDir(),
      api.window.isMaximized(),
      api.window.isFullScreen(),
      api.window.getMiniMode(),
      api.updater.getState().catch(()=>null),
      api.library.getItems(),
      api.alist.getStatus().catch(()=>null),
    ])]).finally(()=>window.clearTimeout(timer));
    setSources(all.sources || []);
    setHistory(all.history || []);
    setFavorites(all.favorites || []);
    setSearchHistory(all.searchHistory || []);
    setSettings({ ...DEFAULT_SETTINGS, ...(all.settings || {}) });
    setAppVersion(ver);
    setDataDir(dir);
    setIsMaximized(isMax);
    setIsFullScreen(isFull);
    setIsMiniMode(mini);
    if(upd)setUpdateState(upd);
    setLibraryItems(libItems || []);
    setAlistStatus(alistSt);
    setReady(true);
  }, []);

  const retryStartup=useCallback(()=>{
    setStartupError(false);
    void refreshStore().catch(()=>setStartupError(true));
  },[refreshStore]);
  useEffect(() => {
    retryStartup();
    const api = window.prismApi;
    if (!api) return;

    const unsubMax = api.window.onMaximizedChanged((val) => setIsMaximized(val));
    const unsubFull = api.window.onFullScreenChanged((val) => setIsFullScreen(val));
    const unsubMini = api.window.onMiniModeChanged((val) => setIsMiniMode(val));
    const unsubUpdater = api.updater.onStatus((state) => {
      setUpdateState(state);
      if (state.status === 'available' || state.status === 'downloaded') {
        setDismissUpdateBanner(false);
      }
    });
    const unsubScan = api.library.onScanProgress((prog) => {
      setScanProgress(prog);
      if (!prog.running) {
        void refreshLibrary();
      }
    });
    const unsubLibUpdated = api.library.onLibraryUpdated(() => {
      void refreshLibrary();
    });
    const unsubAlist = api.alist.onStatus((st) => setAlistStatus(st));

    return () => {
      unsubMax();
      unsubFull();
      unsubMini();
      unsubUpdater();
      unsubScan();
      unsubLibUpdated();
      unsubAlist();
    };
  }, [retryStartup, refreshLibrary]);

  const startLibraryScan = useCallback(
    async (options?: { sourceId?: string; forceFull?: boolean }) => {
      if (!window.prismApi) return;
      const res = await window.prismApi.library.scan(options);
      setScanProgress(res);
      await refreshLibrary();
      if (res.message) {
        showToast(res.message, res.phase === 'error' ? 'warning' : 'success');
      }
    },
    [refreshLibrary, showToast]
  );

  const scanTargetedImport = useCallback(
    async (options: {
      provider?: 'quark' | 'baidu';
      targetDirPath?: string;
      expectedTitle?: string;
    }) => {
      if (!window.prismApi) return;
      const res = await window.prismApi.library.scanTargeted(options);
      setScanProgress(res);
      await refreshLibrary();
    },
    [refreshLibrary]
  );

  const saveSources = useCallback(async (next: SourceConfig[]) => {
    setSources(next);
    if (window.prismApi) {
      await window.prismApi.store.saveSources(next);
    }
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      if (window.prismApi) {
        const updated = await window.prismApi.store.updateSettings(patch);
        setSettings({ ...DEFAULT_SETTINGS, ...updated });
        const dir = await window.prismApi.app.getDataDir();
        setDataDir(dir);
        return updated;
      }
      const merged = { ...settings, ...patch };
      setSettings(merged);
      return merged;
    },
    [settings]
  );

  const addSearchHistory = useCallback(async (keyword: string) => {
    const trimmed = keyword.trim();
    if (!trimmed) return;
    if (window.prismApi) {
      const next = await window.prismApi.store.addSearchHistory(trimmed);
      setSearchHistory(next);
    } else {
      setSearchHistory((prev) => [trimmed, ...prev.filter((k) => k !== trimmed)].slice(0, 5));
    }
  }, []);

  const clearSearchHistory = useCallback(async () => {
    if (window.prismApi) {
      const next = await window.prismApi.store.clearSearchHistory();
      setSearchHistory(next);
    } else {
      setSearchHistory([]);
    }
  }, []);

  const upsertHistory = useCallback(async (item: HistoryItem) => {
    if (window.prismApi) {
      const next = await window.prismApi.store.upsertHistory(item);
      setHistory(next);
    } else {
      setHistory((prev) => [item, ...prev.filter((h) => h.mediaKey !== item.mediaKey)]);
    }
  }, []);

  const removeHistory = useCallback(async (mediaKey: string) => {
    if (window.prismApi) {
      const next = await window.prismApi.store.removeHistory(mediaKey);
      setHistory(next);
    } else {
      setHistory((prev) => prev.filter((h) => h.mediaKey !== mediaKey));
    }
  }, []);

  const clearHistory = useCallback(async () => {
    if (window.prismApi) {
      const next = await window.prismApi.store.clearHistory();
      setHistory(next);
    } else {
      setHistory([]);
    }
  }, []);

  const toggleFavorite = useCallback(async (item: FavoriteItem) => {
    if (window.prismApi) {
      const res = await window.prismApi.store.toggleFavorite(item);
      setFavorites(res.favorites);
      return res.isFavorite;
    }
    let added = false;
    setFavorites((prev) => {
      const exists = prev.some((f) => f.mediaKey === item.mediaKey);
      added = !exists;
      return exists ? prev.filter((f) => f.mediaKey !== item.mediaKey) : [item, ...prev];
    });
    return added;
  }, []);

  const removeFavorite = useCallback(async (mediaKey: string) => {
    if (window.prismApi) {
      const next = await window.prismApi.store.removeFavorite(mediaKey);
      setFavorites(next);
    } else {
      setFavorites((prev) => prev.filter((f) => f.mediaKey !== mediaKey));
    }
  }, []);

  const clearFavorites = useCallback(async () => {
    if (window.prismApi) {
      const next = await window.prismApi.store.clearFavorites();
      setFavorites(next);
    } else {
      setFavorites([]);
    }
  }, []);

  const openDetail = useCallback(
    (media: AggregatedMediaItem) => {
      setSelectedDetailMedia(media);
      navigate('/detail');
    },
    [navigate]
  );

  const openLibraryDetail = useCallback(
    (item: LibraryItemWithEpisodes, mergedVersions?: LibraryItemWithEpisodes[]) => {
      setSelectedDetailMedia(libraryItemToMedia(item, mergedVersions));
      navigate('/detail');
    },
    [navigate]
  );

  const openPlayer = useCallback(
    (session: ActivePlaybackSession) => {
      setActivePlayback(session);
      navigate('/player');
    },
    [navigate]
  );

  const playLocalOrUrl = useCallback(
    (target: string, displayName?: string) => {
      const trimmed = target.trim();
      if (!trimmed) return;
      const isRemote = /^https?:\/\//i.test(trimmed);
      const streamUrl = isRemote ? trimmed : toLocalFileUrl(trimmed);
      const rawName =
        displayName ||
        trimmed
          .split(/[\\/]/)
          .pop()
          ?.replace(/\?.*$/, '')
          .replace(/\.[^.]+$/, '') ||
        '本地直播视频';

      const mediaKey = `direct_${rawName}_${trimmed.length}`;
      const session: ActivePlaybackSession = {
        mediaKey,
        title: rawName,
        sourceId: isRemote ? 'direct-url' : 'local-file',
        sourceName: isRemote ? '直链流媒体' : '本地文件',
        vodId: mediaKey,
        routes: [
          {
            id: `${mediaKey}__route0`,
            sourceId: isRemote ? 'direct-url' : 'local-file',
            sourceName: isRemote ? '直链流媒体' : '本地文件',
            routeName: isRemote ? '网络直链' : '本地磁盘',
            episodes: [
              {
                id: `${mediaKey}_ep0`,
                title: rawName,
                url: streamUrl,
                episodeNumber: 1,
                index: 0,
              },
            ],
          },
        ],
        routeIndex: 0,
        episodeIndex: 0,
        resumeTime: 0,
        isLocal: !isRemote,
      };
      openPlayer(session);
    },
    [openPlayer]
  );

  return (
    <AppContext.Provider
      value={{
        ready,startupError,retryStartup,
        appVersion,
        dataDir,
        sources,
        history,
        favorites,
        searchHistory,
        settings,
        libraryItems,
        scanProgress,
        alistStatus,
        refreshAlistStatus,
        selectedSourceIds,
        setSelectedSourceIds,
        isMaximized,
        isFullScreen,
        isMiniMode,
        showShortcuts,
        setShowShortcuts,
        updateState,
        dismissUpdateBanner,
        setDismissUpdateBanner,
        activePlayback,
        setActivePlayback,
        selectedDetailMedia,
        setSelectedDetailMedia,
        toast,
        showToast,
        refreshStore,
        refreshLibrary,
        startLibraryScan,
        scanTargetedImport,
        saveSources,
        updateSettings,
        addSearchHistory,
        clearSearchHistory,
        upsertHistory,
        removeHistory,
        clearHistory,
        toggleFavorite,
        removeFavorite,
        clearFavorites,
        openDetail,
        openLibraryDetail,
        openPlayer,
        playLocalOrUrl,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内部使用');
  return ctx;
}
