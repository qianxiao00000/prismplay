export type SourceType = 'json_api' | 'm3u' | 'webdav' | 'custom_web';

export type SourceRole = 'main' | 'search_only';

export interface CustomParseRules {
  mode?: 'auto' | 'css' | 'json';
  listSelector?: string;
  titleSelector?: string;
  coverSelector?: string;
  linkSelector?: string;
  nextPageSelector?: string;
  mediaUrlField?: string;
}

export interface SourceConfig {
  id: string;
  name: string;
  type: SourceType;
  url: string;
  enabled: boolean;
  role?: SourceRole;
  searchUrlTemplate?: string;
  parseRules?: CustomParseRules;
  username?: string;
  password?: string;
  headers?: Record<string, string>;
  createdAt?: number;
}

export interface SourceHealthCheckItem {
  id: string;
  name: string;
  url: string;
  ok: boolean;
  latencyMs: number;
  status?: number;
  message: string;
}

export interface CustomDetailParseResult {
  item: AggregatedMediaItem | null;
  detailUrl: string;
  fallbackToWebView: boolean;
  message?: string;
}

export interface EpisodeItem {
  id: string;
  title: string;
  url: string;
  episodeNumber: number | null;
  index: number;
}

export interface RouteItem {
  id: string;
  sourceId: string;
  sourceName: string;
  routeName: string;
  quality?: string;
  episodes: EpisodeItem[];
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
  sourceId: string;
  sourceName: string;
  vodId: string;
  sourceNames: string[];
  routes: RouteItem[];
}

export interface AggregatedSearchResult {
  items: AggregatedMediaItem[];
  failedSources: Array<{ id: string; name: string; reason: string }>;
  totalSources: number;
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
  aspectRatio: '16:9' | '21:9' | 'default' | 'fill';
  brightness: number;
  contrast: number;
  saturate: number;
  preferredRouteId?: string;
  preferredAudioTrack?: string;
  preferredSubtitleName?: string;
}

export interface AppSettings {
  hardwareAcceleration: boolean;
  tmdbApiKey: string;
  bossKey: string;
  minimizeToTray: boolean;
  customDataDir: string;
  cacheDir: string;
  maxCacheSizeGB: number;
  autoCheckUpdate: boolean;
  defaultPlaybackRate: number;
  autoSkipIntroOutro: boolean;
}

export interface StoreSchema {
  sources: SourceConfig[];
  history: HistoryItem[];
  favorites: FavoriteItem[];
  searchHistory: string[];
  mediaPrefs: Record<string, MediaPreference>;
  settings: AppSettings;
}

export interface TmdbCastMember {
  name: string;
  character: string;
  profilePath?: string;
}

export interface TmdbEpisodeMeta {
  episodeNumber: number;
  name: string;
  overview: string;
  stillPath?: string;
  runtime?: number;
}

export interface TmdbMetadata {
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
  message?: string;
}

export interface ActivePlaybackSession {
  mediaKey: string;
  title: string;
  poster?: string;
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
