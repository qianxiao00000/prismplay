import {
  AlistRuntimeStatus,
  AppSettings,
  CachedMediaItem,
  CloudAccountStatus,
  CloudFolderItem,
  CloudProvider,
  CloudShareInspectResult,
  CloudTransferRequest,
  CloudTransferResult,
  DetectedProxyItem,
  DlnaDeviceInfo,
  ExternalSubtitleTrack,
  FavoriteItem,
  HistoryItem,
  LibraryItemWithEpisodes,
  LibraryScanProgress,
  MediaPreference,
  MediaProbeResult,
  OnlinePanSearchResult,
  OnlineSubtitleCandidate,
  ProxyStreamStats,
  QuarkFastStreamResult,
  ResourceCatalogData,
  ResourceSyncProgress,
  RouteSpeedResult,
  SourceConfig,
  StoreSchema,
  TmdbMetadata,
  TmdbSearchCandidate,
  UpdateStatePayload,
  WebDavEntry,
} from './media';

export interface PrismApi {
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    isMaximized: () => Promise<boolean>;
    close: () => Promise<void>;
    toggleMiniMode: (enable?: boolean) => Promise<boolean>;
    getMiniMode: () => Promise<boolean>;
    setFullScreen: (flag: boolean) => Promise<boolean>;
    toggleFullScreen: () => Promise<boolean>;
    isFullScreen: () => Promise<boolean>;
    fitVideoAspect: (aspectRatio: number) => Promise<boolean>;
    onFullScreenChanged: (cb: (isFull: boolean) => void) => () => void;
    onMaximizedChanged: (cb: (isMax: boolean) => void) => () => void;
    onMiniModeChanged: (cb: (isMini: boolean) => void) => () => void;
    onBossKey: (cb: () => void) => () => void;
  };
  power: {
    setBlocker: (active: boolean) => Promise<boolean>;
  };
  app: {
    diagnose: () => Promise<Array<{name:string;route:string;ms:number;status:string}>>;
    getVersion: () => Promise<string>;
    openSite: (target: string) => Promise<boolean>;
    runtimeReport:()=>Promise<string[][]>;
    servers:()=>Promise<{id:string;name:string;base:string}[]>;
    connectServer:(kind:string,address:string,token:string)=>Promise<string>;
    disconnectServer:(id:string)=>Promise<void>;
    searchSite:(host:string,term:string,refresh:boolean)=>Promise<import('@shared/sites').SiteResult>;
    vidHubTitles: () => Promise<Array<{ id: string; title: string; poster:string; category:string }>>;
    directory: (refresh: boolean) => Promise<import('../../electron/shared/sites').DirectoryResult>;
    getDataDir: () => Promise<string>;
  };
  store: {
    getAll: () => Promise<StoreSchema>;
    getSettings: () => Promise<AppSettings>;
    updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
    saveSources: (sources: SourceConfig[]) => Promise<SourceConfig[]>;
    addSearchHistory: (keyword: string) => Promise<string[]>;
    clearSearchHistory: () => Promise<string[]>;
    upsertHistory: (item: HistoryItem) => Promise<HistoryItem[]>;
    removeHistory: (mediaKey: string) => Promise<HistoryItem[]>;
    clearHistory: () => Promise<HistoryItem[]>;
    toggleFavorite: (
      item: FavoriteItem
    ) => Promise<{ favorites: FavoriteItem[]; isFavorite: boolean }>;
    removeFavorite: (mediaKey: string) => Promise<FavoriteItem[]>;
    clearFavorites: () => Promise<FavoriteItem[]>;
    getMediaPref: (mediaKey: string) => Promise<MediaPreference>;
    saveMediaPref: (pref: MediaPreference) => Promise<MediaPreference>;
    exportBackup: (options?: { sanitize?: boolean }) =>
      Promise<{ ok: boolean; filePath?: string }>;
    importBackup: () => Promise<{ ok: boolean; data?: StoreSchema; message?: string }>;
    exportSources: () => Promise<{ ok: boolean; filePath?: string }>;
    importSources: () => Promise<{
      ok: boolean;
      sources?: SourceConfig[];
      addedCount?: number;
      message?: string;
    }>;
  };
  sources: {
    feeds: (q: string, id?: string) => Promise<import('../../electron/services/subscriptions').SubscriptionResult[]>;
    test: (
      source: SourceConfig
    ) => Promise<{ ok: boolean; latencyMs: number; count: number; message: string }>;
    preloadSegment: (url: string) => Promise<{ ok: boolean }>;
  };
  resources: {
    getCatalog: () => Promise<ResourceCatalogData | null>;
    getSyncProgress: () => Promise<ResourceSyncProgress>;
    sync: (customUrl?: string) => Promise<ResourceCatalogData>;
    searchOnline: (
      keyword: string,
      options?: { providers?: string[]; videoOnly?: boolean; refresh?: boolean }
    ) => Promise<OnlinePanSearchResult>;
    onSyncProgress: (cb: (progress: ResourceSyncProgress) => void) => () => void;
  };
  cloud: {
    getAccountStatuses: () => Promise<{ quark: CloudAccountStatus; baidu: CloudAccountStatus }>;
    login: (provider: CloudProvider) => Promise<CloudAccountStatus>;
    logout: (provider: CloudProvider) => Promise<CloudAccountStatus>;
    listFolders: (
      provider: CloudProvider,
      parentIdOrPath?: string
    ) => Promise<{ ok: boolean; folders: CloudFolderItem[]; currentPath: string; message?: string }>;
    inspectShare: (
      provider: CloudProvider,
      shareUrl: string,
      passcode?: string
    ) => Promise<CloudShareInspectResult>;
    transfer: (req: CloudTransferRequest) => Promise<CloudTransferResult>;
    getQuarkFastStream: (rawUrlOrFilePath: string) => Promise<QuarkFastStreamResult>;
  };
  speed: {
    testRoutes: (
      targets: Array<{ routeId: string; url: string }>
    ) => Promise<RouteSpeedResult[]>;
  };
  tmdb: {
    test: () => Promise<{ ok: boolean; latencyMs: number; message: string }>;
    scrape: (title: string, year?: string) => Promise<TmdbMetadata | null>;
    search: (query: string, preferredType?: 'movie' | 'tv') => Promise<TmdbSearchCandidate[]>;
    getDetail: (
      mediaType: 'movie' | 'tv',
      tmdbId: number,
      seasons?: number[]
    ) => Promise<TmdbMetadata | null>;
  };
  library: {
    getItems: () => Promise<LibraryItemWithEpisodes[]>;
    getItem: (itemId: string) => Promise<LibraryItemWithEpisodes | null>;
    scan: (options?: { sourceId?: string; forceFull?: boolean }) => Promise<LibraryScanProgress>;
    scanTargeted: (options: {
      provider?: 'quark' | 'baidu';
      targetDirPath?: string;
      expectedTitle?: string;
    }) => Promise<LibraryScanProgress>;
    getScanProgress: () => Promise<LibraryScanProgress>;
    rematchTmdb: (
      itemId: string,
      mediaType: 'movie' | 'tv',
      tmdbId: number
    ) => Promise<{ ok: boolean; item?: LibraryItemWithEpisodes | null; message?: string }>;
    rescrapeUnmatched: () => Promise<LibraryScanProgress>;
    rescrapeItems: (itemIds: string[]) => Promise<LibraryScanProgress>;
    renameItem: (itemId: string, newTitle: string) => Promise<unknown>;
    removeItem: (itemId: string) => Promise<boolean>;
    removeItems: (itemIds: string[]) => Promise<number>;
    setWatched: (itemIds: string[], watched: boolean) => Promise<number>;
    scanLocalFolders: () => Promise<LibraryScanProgress>;
    removeSource: (sourceId: string) => Promise<boolean>;
    clear: () => Promise<boolean>;
    onScanProgress: (cb: (progress: LibraryScanProgress) => void) => () => void;
    onLibraryUpdated: (cb: () => void) => () => void;
  };
  webdav: {
    listDir: (sourceId: string, dirPathOrUrl?: string) => Promise<WebDavEntry[]>;
    getPlayUrl: (sourceId: string, rawUrl: string) => Promise<string>;
    warmUp: (sourceId: string, rawUrl: string) => Promise<{ ok: boolean }>;
    fetchSubtitle: (
      sourceId: string,
      subtitleUrl: string,
      name: string,
      ext: string,
      forceRefresh?: boolean
    ) => Promise<{
      ok: boolean;
      name: string;
      ext: string;
      content?: string;
      encoding?: string;
      cachedPath?: string;
      message?: string;
    }>;
    discoverSubtitles: (
      sourceId: string,
      videoRawUrl: string
    ) => Promise<ExternalSubtitleTrack[]>;
    getProxyStats: () => Promise<ProxyStreamStats>;
  };
  cinema: {
    bounds:(rect:number[])=>void;
    onStatus: (cb:(status:import('@shared/types').CinemaStatus)=>void)=>()=>void;
    control: (action:string) => Promise<void>;
    play: (url:string,title:string,start:number,volume?:number,style?:string) => Promise<{ready:boolean;time:number;duration:number;ended:boolean;retryable?:boolean;error?:string}>;
    close: () => Promise<void>;
  };
  externalPlayer: {
    detect: () => Promise<Array<{ name: string; exePath: string }>>;
    pick: () => Promise<string | null>;
    launch: (payload: {
      streamUrl: string;
      title?: string;
      subtitlePath?: string;
      exePath?: string;
    }) => Promise<{ ok: boolean; message: string }>;
  };
  media: {
    saveScreenshot: (
      title: string,
      dataUrl: string
    ) => Promise<{ ok: boolean; filePath?: string; message?: string }>;
    pickLocalVideo: () => Promise<string | null>;
    pickLocalSubtitle: () => Promise<{ name: string; content: string; ext: string } | null>;
    readSubtitleFile: (
      filePath: string
    ) => Promise<{ name: string; content: string; ext: string } | null>;
    pickDirectory: (title: string) => Promise<string | null>;
    openPath: (targetPath: string) => Promise<void>;
  };
  dlna: {
    discover: () => Promise<DlnaDeviceInfo[]>;
    cast: (
      deviceId: string,
      url: string,
      title: string
    ) => Promise<{ ok: boolean; message: string }>;
    stop: (deviceId: string) => Promise<{ ok: boolean }>;
  };
  cache: {
    list: () => Promise<{
      items: CachedMediaItem[];
      totalBytes: number;
      maxBytes: number;
      cacheDir: string;
    }>;
    start: (payload: {
      title: string;
      episodeTitle: string;
      url: string;
    }) => Promise<CachedMediaItem>;
    cancel: (id: string) => Promise<boolean>;
    remove: (id: string) => Promise<boolean>;
    clear: () => Promise<boolean>;
    onProgress: (cb: (item: CachedMediaItem) => void) => () => void;
  };
  alist: {
    getStatus: () => Promise<AlistRuntimeStatus>;
    start: (exePath?: string) => Promise<AlistRuntimeStatus>;
    stop: () => Promise<AlistRuntimeStatus>;
    pickExe: () => Promise<string | null>;
    onStatus: (cb: (status: AlistRuntimeStatus) => void) => () => void;
  };
  proxy: {
    detect: () => Promise<DetectedProxyItem[]>;
  };
  subtitles: {
    searchOnline: (query: string) => Promise<{
      ok: boolean;
      items: OnlineSubtitleCandidate[];
      message?: string;
    }>;
    downloadOnline: (
      downloadUrl: string,
      name: string,
      ext: string
    ) => Promise<{
      ok: boolean;
      name: string;
      ext: string;
      content?: string;
      encoding?: string;
      cachedPath?: string;
      message?: string;
    }>;
  };
  ffmpeg: {
    getCachedProbe: (sourceId: string, rawUrl: string) => Promise<MediaProbeResult | null>;
    probe: (sourceId: string, rawUrl: string) => Promise<MediaProbeResult>;
    getTranscodeUrl: (
      sourceId: string,
      rawUrl: string,
      startSec?: number,
      audioIndex?: number
    ) => Promise<string>;
    extractSubtitle: (
      sourceId: string,
      rawUrl: string,
      subIndex: number
    ) => Promise<{ ok: boolean; content?: string; cachedPath?: string; message?: string }>;
  };
  updater: {
    check: () => Promise<UpdateStatePayload>;
    download: () => Promise<UpdateStatePayload>;
    getState: () => Promise<UpdateStatePayload>;
    openReleases: (url?: string) => Promise<void>;
    quitAndInstall: () => Promise<void>;
    onStatus: (cb: (state: UpdateStatePayload) => void) => () => void;
  };
}

declare global {
  interface Window {
    prismApi?: PrismApi;
  }
}

export {};
