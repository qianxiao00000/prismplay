export type SourceType = 'webdav' | 'json_api' | 'm3u';

export type SourceRole = 'main' | 'search_only';

export type CloudProvider = 'quark' | 'baidu';

export interface SourceConfig {
  id: string;
  name: string;
  type: SourceType;
  url: string;
  enabled: boolean;
  role?: SourceRole;
  scanRoots?: string[];
  username?: string;
  password?: string;
  headers?: Record<string, string>;
  createdAt?: number;
}

export interface ExternalSubtitleTrack {
  name: string;
  ext: string;
  url: string;
  filePath: string;
  sourceId: string;
}

export interface EpisodeItem {
  id: string;
  title: string;
  url: string;
  episodeNumber: number | null;
  index: number;
  seasonNumber?: number;
  overview?: string;
  stillUrl?: string;
  specs?: string[];
  isWebDav?: boolean;
  sourceId?: string;
  subtitles?: ExternalSubtitleTrack[];
}

export interface RouteItem {
  id: string;
  sourceId: string;
  sourceName: string;
  routeName: string;
  quality?: string;
  episodes: EpisodeItem[];
}

export interface TmdbCastMember {
  name: string;
  character: string;
  profilePath?: string;
}

export interface TmdbEpisodeMeta {
  seasonNumber?: number;
  episodeNumber: number;
  name: string;
  overview: string;
  stillPath?: string;
  runtime?: number;
}

export interface TmdbSearchCandidate {
  id: number;
  mediaType: 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  year?: string;
  overview?: string;
  rating?: number;
  posterUrl?: string;
}

export interface FilmExtras {
  logoUrl?: string;
  trailerKey?: string;
  directors?: string[];
  collection?: string;
  aliases?: string[];
}
export interface TmdbMetadata extends FilmExtras {
  id: number;
  mediaType: 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  overview?: string;
  rating?: number;
  releaseDate?: string;
  posterUrl?: string;
  backdropUrl?: string;
  genres: string[];
  cast: TmdbCastMember[];
  episodes: TmdbEpisodeMeta[];
}

export interface AggregatedMediaItem {
  mediaKey: string;
  title: string;
  poster?: string;
  year?: string;
  type?: string;
  area?: string;
  remark?: string;
  quality?: string;
  overview?: string;
  actors?: string;
  director?: string;
  detailUrl?: string;
  fallbackToWebView?: boolean;
  libraryItemId?: string;
  mediaType?: 'movie' | 'tv';
  rating?: number;
  backdropUrl?: string;
  genres?: string[];
  specs?: string[];
  cast?: TmdbCastMember[];
  isLibraryItem?: boolean;
  sourceId: string;
  sourceName: string;
  vodId: string;
  sourceNames: string[];
  routes: RouteItem[];
}

export interface RouteSpeedResult {
  routeId: string;
  url: string;
  latencyMs: number | null;
  ok: boolean;
  status?: number;
}

export interface HistoryItem {
  mediaKey: string;
  title: string;
  poster?: string;
  backdropUrl?: string;
  sourceId: string;
  sourceName: string;
  vodId: string;
  routeId: string;
  routeName: string;
  episodeIndex: number;
  episodeNumber: number | null;
  episodeTitle: string;
  streamUrl: string;
  currentTime: number;
  duration: number;
  updatedAt: number;
  watchedEpisodes: number[];
  routes?: RouteItem[];
  type?: string;
  year?: string;
  remark?: string;
}

export interface FavoriteItem {
  mediaKey: string;
  title: string;
  poster?: string;
  sourceId: string;
  sourceName: string;
  vodId: string;
  type?: string;
  year?: string;
  remark?: string;
  addedAt: number;
  routes?: RouteItem[];
}

export interface MediaPreference {
  mediaKey: string;
  skipIntroSec: number;
  skipOutroSec: number;
  subtitleOffsetSec: number;
  subtitleFontSize: number;
  subtitleBottomPx: number;
  subtitleColor?: string;
  subtitleBgOpacity?: number;
  subtitlePreset?: 'cinema' | 'glass' | 'vintage';
  aspectRatio: '16:9' | '21:9' | 'default' | 'fill';
  brightness: number;
  contrast: number;
  saturate: number;
  hdrBoost?: boolean;
  rotationDeg?: 0 | 90 | 180 | 270;
  mirrorX?: boolean;
  preferredRouteId?: string;
  preferredAudioTrack?: string;
  preferredAudioIndex?: number;
  preferredSubtitleName?: string;
}

export interface SheetBookmark {
  id: string;
  name: string;
  url: string;
  addedAt: number;
}

export interface AppSettings {
  hardwareAcceleration: boolean;
  tmdbApiKey: string;
  tmdbApiBaseUrl: string;
  tmdbImageBaseUrl: string;
  proxyUrl: string;
  githubProxyUrl: string;
  alistExePath: string;
  alistAutoStart: boolean;
  externalPlayerPath: string;
  bossKey: string;
  minimizeToTray: boolean;
  customDataDir: string;
  cacheDir: string;
  maxCacheSizeGB: number;
  autoCheckUpdate: boolean;
  defaultPlaybackRate: number;
  autoSkipIntroOutro: boolean;
  quarkStartMode?: 'original' | 'fast';
  cinemaEngine?: 'auto' | 'native' | 'web';
  autoFailover?: boolean;
  cinemaRifeMode?: 'auto' | 'light' | 'parallel';
  cinemaMotion?: 'off' | 'display' | 'motion' | 'rife';
  cinemaStandalone?: boolean;
  cinemaAudio?: 'normal' | 'night' | 'voice';
  theme?: 'ice'|'night'|'graphite'|'oled';
  reduceMotion?: boolean;
  cinemaBuffer?: number;
  cinemaPlan?: 'auto'|'lite'|'balanced'|'smooth'|'uhd'|'custom';
  cinemaAhead?: number;
  cinemaBack?: number;
  cinemaDisk?: boolean;
  cinemaDiskGiB?: number;
  cinemaRtx?: 'off'|'super'|'hdr';
  cinemaBorder?: boolean;
  cinemaNext?: boolean;
  cinemaPreheat?: number;
  cinemaLockOriginal?: boolean;
  cinemaPreset?: 'original'|'cinema'|'bright'|'anime'|'eco';
  cinemaSharpen?: boolean;
  cinemaSdr?: boolean;
  cinemaDeband?: boolean;
  ambientGlowEnabled?: boolean;
  localMediaDirs?: string[];
  sheetBookmarks: SheetBookmark[];
  resourceSheetUrl: string;
  quarkDefaultDirId: string;
  quarkDefaultDirPath: string;
  baiduDefaultDirPath: string;
}

export interface StoreSchema {
  sources: SourceConfig[];
  history: HistoryItem[];
  favorites: FavoriteItem[];
  searchHistory: string[];
  mediaPrefs: Record<string, MediaPreference>;
  settings: AppSettings;
}

export interface LibraryEpisodeRecord {
  id: string;
  itemId: string;
  sourceId: string;
  sourceName: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  overview?: string;
  stillUrl?: string;
  filePath: string;
  rawUrl: string;
  fileSize?: number;
  specs: string[];
  subtitles: ExternalSubtitleTrack[];
  addedAt: number;
}

export interface LibraryItemWithEpisodes extends FilmExtras {
  id: string;
  mediaType: 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  year?: string;
  tmdbId?: number;
  posterUrl?: string;
  backdropUrl?: string;
  overview?: string;
  rating?: number;
  genres: string[];
  cast: TmdbCastMember[];
  specs: string[];
  sourceId: string;
  sourceName: string;
  addedAt: number;
  updatedAt: number;
  matched: boolean;
  watched?: boolean;
  sourceType?: 'webdav' | 'local';
  episodes: LibraryEpisodeRecord[];
}

export interface LibraryScanProgress {
  running: boolean;
  phase: 'scanning' | 'scraping' | 'done' | 'error';
  currentSource?: string;
  currentDir?: string;
  scannedDirs: number;
  discoveredVideos: number;
  newVideos: number;
  scrapedCount: number;
  scrapeTotal: number;
  message: string;
}

export interface WebDavEntry {
  name: string;
  filePath: string;
  rawUrl: string;
  isDir: boolean;
  isVideo: boolean;
  isSubtitle: boolean;
  ext: string;
  size: number;
  lastModified?: string;
  etag?: string;
  subtitles?: ExternalSubtitleTrack[];
}

export interface AlistRuntimeStatus {
  state: 'stopped' | 'starting' | 'running' | 'external' | 'error';
  exePath: string;
  port: number;
  pid?: number;
  message: string;
}

export interface DlnaDeviceInfo {
  id: string;
  name: string;
  host: string;
  type: string;
}

export interface CachedMediaItem {
  id: string;
  title: string;
  episodeTitle: string;
  sourceUrl: string;
  filePath: string;
  sizeBytes: number;
  status: 'downloading' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  createdAt: number;
  error?: string;
}

export interface UpdateStatePayload {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'error';
  version?: string;
  releaseNotes?: string;
  percent?: number;
  speedBps?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  installerPath?: string;
  message?: string;
  downloadUrl?: string;
}

export interface DetectedProxyItem {
  name: string;
  url: string;
  port: number;
}

export interface ProbedAudioTrack {
  audioIndex: number;
  codec: string;
  language: string;
  title: string;
  channels: string;
  browserSupported: boolean;
}

export interface ProbedSubtitleTrack {
  subIndex: number;
  codec: string;
  language: string;
  title: string;
  textBased: boolean;
}

export interface MediaChapter {
  index: number;
  title: string;
  startSec: number;
  endSec: number;
}

export interface MediaProbeResult {
  dynamicRange?: 'Dolby Vision' | 'HDR10/PQ' | 'HLG';
  available: boolean;
  durationSec: number;
  videoCodec: string;
  needsAudioTranscode: boolean;
  audioTracks: ProbedAudioTrack[];
  subtitleTracks: ProbedSubtitleTrack[];
  chapters?: MediaChapter[];
}

export interface OnlineSubtitleCandidate {
  id: string;
  name: string;
  lang: string;
  ext: string;
  downloadUrl: string;
  source: string;
  score?: number;
}

export interface ActivePlaybackSession {
  mediaKey: string;
  title: string;
  poster?: string;
  backdropUrl?: string;
  sourceId: string;
  sourceName: string;
  vodId: string;
  routes: RouteItem[];
  routeIndex: number;
  episodeIndex: number;
  resumeTime?: number;
  currentTime?: number;
  duration?: number;
  isPlaying?: boolean;
  type?: string;
  year?: string;
  remark?: string;
  isLocal?: boolean;
}

// ---- 本地化腾讯文档资源库与网盘直存 ----

export interface SheetTabSummary {
  id: string;
  name: string;
  count: number;
}

export interface SheetResourceItem {
  id: string;
  sheetId: string;
  sheetName: string;
  rowIndex: number;
  rawTitle: string;
  title: string;
  year?: string;
  tags: string[];
  note?: string;
  provider: CloudProvider;
  shareUrl: string;
  passcode?: string;
}

export interface ResourceCatalogData {
  sourceUrl: string;
  title: string;
  updatedAt: number;
  tabs: SheetTabSummary[];
  items: SheetResourceItem[];
}

export interface ResourceSyncProgress {
  running: boolean;
  currentTab?: string;
  completedTabs: number;
  totalTabs: number;
  discoveredItems: number;
  message: string;
}

export interface CloudAccountStatus {
  provider: CloudProvider;
  loggedIn: boolean;
  nickname?: string;
  defaultDirId: string;
  defaultDirPath: string;
  message?: string;
}

export interface CloudShareFileItem {
  fid: string;
  name: string;
  size: number;
  isDir: boolean;
  shareFidToken?: string;
  ext?: string;
}

export interface CloudShareInspectResult {
  ok: boolean;
  provider: CloudProvider;
  shareTitle?: string;
  pwdId?: string;
  stoken?: string;
  shareId?: string;
  uk?: string;
  files: CloudShareFileItem[];
  message?: string;
  needLogin?: boolean;
}

export interface CloudFolderItem {
  id: string;
  name: string;
  path: string;
}

export interface CloudTransferRequest {
  provider: CloudProvider;
  shareUrl: string;
  passcode?: string;
  title?: string;
  selectedFids?: string[];
  targetDirId?: string;
  targetDirPath?: string;
}

export interface CloudTransferResult {
  ok: boolean;
  provider: CloudProvider;
  savedCount: number;
  targetDirPath: string;
  savedNames?: string[];
  message: string;
  needLogin?: boolean;
}

// ---- 全盘搜索（quanpan.xyz）在线聚合搜索 ----

export type OnlinePanProvider =
  | 'quark'
  | 'baidu'
  | 'aliyun'
  | '115'
  | '123'
  | 'uc'
  | 'xunlei'
  | 'tianyi'
  | 'mobile'
  | 'magnet'
  | 'other';

export interface OnlinePanSearchItem {
  id: string;
  title: string;
  rawNote: string;
  year?: string;
  tags: string[];
  provider: OnlinePanProvider;
  providerLabel: string;
  shareUrl: string;
  passcode?: string;
  updatedAt?: string;
  canDirectTransfer: boolean;
  isVideoLikely: boolean;
}

export interface OnlinePanSearchResult {
  ok: boolean;
  keyword: string;
  total: number;
  items: OnlinePanSearchItem[];
  countsByProvider: Record<string, number>;
  message?: string;
}

// ---- 夸克极速播放流（m3u8）与实时代理网速诊断 ----

export interface QuarkPlayVariant {
  resolution: string;
  label: string;
  proxyUrl: string;
  width?: number;
  height?: number;
  bitrate?: number;
}

export interface QuarkFastStreamResult {
  ok: boolean;
  fid?: string;
  fileName?: string;
  variants: QuarkPlayVariant[];
  message?: string;
  needLogin?: boolean;
}

export interface ProxyStreamStats {
  bytesPerSec: number;
  totalBytesTransferred: number;
  mode: 'alist-ring' | 'parallel' | 'direct' | 'quark-hls' | 'idle';
  bufferedAheadBytes: number;
  activeConnections: number;
  updatedAt: number;
}

export interface CinemaStatus {
  pointerActivity?:number;
  subtitleStyle?:string;
  preview?:{bucket:number;url:string};
  ranges:{start:number;end:number}[];
  sdr:boolean; software:boolean; recovered:boolean; memoryLimit:number; compat:boolean;
  primarySub:number; secondarySub:number; subDelay:number; audioDelay:number;
  subScale:number; subPos:number; deband:boolean;
  enhancement:string; enhancementActive:boolean; rate:number; muted:boolean;
  audioMode:'normal'|'night'|'voice';
  embedded:boolean; outputFps:number; rife:boolean;
  time:number; duration:number; paused:boolean; buffering:boolean; ahead:number;
  disk:boolean; target:number; speed:number; video:string; decoder:string; fps:number; drops:number;
  brightness:number; contrast:number; saturation:number; sharpen:number; volume:number;
  tracks:{id:number;type:'sub'|'audio';label:string;selected:boolean}[];
}
