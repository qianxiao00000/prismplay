import {
  AggregatedMediaItem,
  AggregatedSearchResult,
  AlistRuntimeStatus,
  AppSettings,
  CachedMediaItem,
  CustomDetailParseResult,
  DetectedProxyItem,
  DlnaDeviceInfo,
  FavoriteItem,
  HistoryItem,
  LibraryItemWithEpisodes,
  LibraryScanProgress,
  MediaPreference,
  MediaProbeResult,
  RouteSpeedResult,
  SourceConfig,
  SourceHealthCheckItem,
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
    onMaximizedChanged: (cb: (isMax: boolean) => void) => () => void;
    onMiniModeChanged: (cb: (isMini: boolean) => void) => () => void;
    onBossKey: (cb: () => void) => () => void;
  };
  power: {
    setBlocker: (active: boolean) => Promise<boolean>;
  };
  app: {
    getVersion: () => Promise<string>;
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
    fetchHome: () => Promise<{ items: AggregatedMediaItem[]; failedCount: number }>;
    search: (keyword: string, filterSourceIds?: string[]) => Promise<AggregatedSearchResult>;
    fetchDetail: (sourceId: string, vodId: string) => Promise<AggregatedMediaItem | null>;
    test: (
      source: SourceConfig
    ) => Promise<{ ok: boolean; latencyMs: number; count: number; message: string }>;
    batchCheck: (sources?: SourceConfig[]) => Promise<SourceHealthCheckItem[]>;
    parseCustomDetail: (
      sourceId: string,
      detailUrl: string
    ) => Promise<CustomDetailParseResult>;
    preloadSegment: (url: string) => Promise<{ ok: boolean }>;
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
    getScanProgress: () => Promise<LibraryScanProgress>;
    rematchTmdb: (
      itemId: string,
      mediaType: 'movie' | 'tv',
      tmdbId: number
    ) => Promise<{ ok: boolean; item?: LibraryItemWithEpisodes | null; message?: string }>;
    rescrapeUnmatched: () => Promise<LibraryScanProgress>;
    renameItem: (itemId: string, newTitle: string) => Promise<unknown>;
    removeItem: (itemId: string) => Promise<boolean>;
    removeSource: (sourceId: string) => Promise<boolean>;
    clear: () => Promise<boolean>;
    onScanProgress: (cb: (progress: LibraryScanProgress) => void) => () => void;
  };
  webdav: {
    listDir: (sourceId: string, dirPathOrUrl?: string) => Promise<WebDavEntry[]>;
    getPlayUrl: (sourceId: string, rawUrl: string) => Promise<string>;
    fetchSubtitle: (
      sourceId: string,
      subtitleUrl: string,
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
  };
  proxy: {
    detect: () => Promise<DetectedProxyItem[]>;
  };
  ffmpeg: {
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

  // Electron <webview> 标签 JSX 类型声明
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          src?: string;
          partition?: string;
          allowpopups?: boolean;
          useragent?: string;
        },
        HTMLElement
      >;
    }
  }
}

export {};
