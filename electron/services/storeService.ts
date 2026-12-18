import { app } from 'electron';
import Store from 'electron-store';
import fs from 'fs';
import path from 'path';

export type SourceType = 'webdav' | 'json_api' | 'm3u';

export type SourceRole = 'main' | 'search_only';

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
  aspectRatio: '16:9' | '21:9' | 'default' | 'fill';
  brightness: number;
  contrast: number;
  saturate: number;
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
  sheetBookmarks: SheetBookmark[];
}

export interface StoreSchema {
  sources: SourceConfig[];
  history: HistoryItem[];
  favorites: FavoriteItem[];
  searchHistory: string[];
  mediaPrefs: Record<string, MediaPreference>;
  settings: AppSettings;
}

interface BootstrapSchema {
  customDataDir: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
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
  sheetBookmarks: [],
};

const DEFAULT_DATA: StoreSchema = {
  // 严格零硬编码片源地址
  sources: [],
  history: [],
  favorites: [],
  searchHistory: [],
  mediaPrefs: {},
  settings: DEFAULT_SETTINGS,
};

class StoreService {
  private bootstrapStore: Store<BootstrapSchema>;
  private dataStore: Store<StoreSchema>;

  constructor() {
    this.bootstrapStore = new Store<BootstrapSchema>({
      name: 'prismplay-bootstrap',
      defaults: {
        customDataDir: '',
      },
    });
    this.dataStore = this.createDataStore(this.bootstrapStore.get('customDataDir'));
  }

  private createDataStore(customDir?: string): Store<StoreSchema> {
    const validDir = customDir && customDir.trim().length > 0 ? customDir.trim() : undefined;
    if (validDir) {
      try {
        fs.mkdirSync(validDir, { recursive: true });
      } catch {
        // 目录创建失败则回退到默认 userData
        return new Store<StoreSchema>({
          name: 'prismplay-data',
          defaults: DEFAULT_DATA,
        });
      }
    }

    return new Store<StoreSchema>({
      name: 'prismplay-data',
      cwd: validDir,
      defaults: DEFAULT_DATA,
    });
  }

  getDataDir(): string {
    const customDir = this.bootstrapStore.get('customDataDir');
    if (customDir && fs.existsSync(customDir)) {
      return customDir;
    }
    return app.getPath('userData');
  }

  getDefaultCacheDir(): string {
    return path.join(app.getPath('userData'), 'offline-cache');
  }

  getAll(): StoreSchema {
    const settings = {
      ...DEFAULT_SETTINGS,
      ...(this.dataStore.get('settings') || {}),
      customDataDir: this.bootstrapStore.get('customDataDir') || '',
    };
    if (!settings.cacheDir) {
      settings.cacheDir = this.getDefaultCacheDir();
    }
    const rawSources = this.dataStore.get('sources') || [];
    const cleanSources = rawSources.filter((s) => String(s.type) !== 'custom_web');
    return {
      sources: cleanSources,
      history: this.dataStore.get('history') || [],
      favorites: this.dataStore.get('favorites') || [],
      searchHistory: (this.dataStore.get('searchHistory') || []).slice(0, 5),
      mediaPrefs: this.dataStore.get('mediaPrefs') || {},
      settings,
    };
  }

  getSettings(): AppSettings {
    const settings = {
      ...DEFAULT_SETTINGS,
      ...(this.dataStore.get('settings') || {}),
      customDataDir: this.bootstrapStore.get('customDataDir') || '',
    };
    if (!settings.cacheDir) {
      settings.cacheDir = this.getDefaultCacheDir();
    }
    return settings;
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.getSettings();
    const next: AppSettings = {
      ...current,
      ...patch,
    };

    // 若自定义数据目录发生变化，迁移数据到目标目录
    if (
      typeof patch.customDataDir === 'string' &&
      patch.customDataDir.trim() !== (this.bootstrapStore.get('customDataDir') || '').trim()
    ) {
      const targetDir = patch.customDataDir.trim();
      const snapshot = this.getAll();
      snapshot.settings = next;
      this.bootstrapStore.set('customDataDir', targetDir);
      this.dataStore = this.createDataStore(targetDir);
      this.dataStore.store = snapshot;
    } else {
      this.dataStore.set('settings', next);
    }

    return this.getSettings();
  }

  // 片源管理（自动过滤已废弃的外部网页源）
  getSources(): SourceConfig[] {
    const raw = this.dataStore.get('sources') || [];
    return raw.filter((s) => String(s.type) !== 'custom_web');
  }

  saveSources(sources: SourceConfig[]): SourceConfig[] {
    const clean = sources.filter((s) => String(s.type) !== 'custom_web');
    this.dataStore.set('sources', clean);
    return clean;
  }

  // 搜索历史（严格保留最近 5 条）
  addSearchHistory(keyword: string): string[] {
    const trimmed = keyword.trim();
    if (!trimmed) return this.dataStore.get('searchHistory') || [];
    const current = this.dataStore.get('searchHistory') || [];
    const next = [trimmed, ...current.filter((item) => item !== trimmed)].slice(0, 5);
    this.dataStore.set('searchHistory', next);
    return next;
  }

  clearSearchHistory(): string[] {
    this.dataStore.set('searchHistory', []);
    return [];
  }

  // 观看历史
  getHistory(): HistoryItem[] {
    const items = this.dataStore.get('history') || [];
    return [...items].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  upsertHistory(item: HistoryItem): HistoryItem[] {
    const current = this.dataStore.get('history') || [];
    const existing = current.find((h) => h.mediaKey === item.mediaKey);
    const mergedWatched = new Set<number>([
      ...(existing?.watchedEpisodes || []),
      ...(item.watchedEpisodes || []),
    ]);
    if (item.duration > 0 && item.currentTime / item.duration >= 0.85) {
      mergedWatched.add(item.episodeIndex);
    }
    const merged: HistoryItem = {
      ...existing,
      ...item,
      watchedEpisodes: Array.from(mergedWatched).sort((a, b) => a - b),
      updatedAt: item.updatedAt || Date.now(),
    };
    const next = [merged, ...current.filter((h) => h.mediaKey !== item.mediaKey)].slice(0, 200);
    this.dataStore.set('history', next);
    return next;
  }

  removeHistory(mediaKey: string): HistoryItem[] {
    const current = this.dataStore.get('history') || [];
    const next = current.filter((h) => h.mediaKey !== mediaKey);
    this.dataStore.set('history', next);
    return next;
  }

  clearHistory(): HistoryItem[] {
    this.dataStore.set('history', []);
    return [];
  }

  // 收藏夹
  getFavorites(): FavoriteItem[] {
    const items = this.dataStore.get('favorites') || [];
    return [...items].sort((a, b) => b.addedAt - a.addedAt);
  }

  toggleFavorite(item: FavoriteItem): { favorites: FavoriteItem[]; isFavorite: boolean } {
    const current = this.dataStore.get('favorites') || [];
    const exists = current.some((f) => f.mediaKey === item.mediaKey);
    const next = exists
      ? current.filter((f) => f.mediaKey !== item.mediaKey)
      : [{ ...item, addedAt: item.addedAt || Date.now() }, ...current];
    this.dataStore.set('favorites', next);
    return { favorites: next, isFavorite: !exists };
  }

  removeFavorite(mediaKey: string): FavoriteItem[] {
    const current = this.dataStore.get('favorites') || [];
    const next = current.filter((f) => f.mediaKey !== mediaKey);
    this.dataStore.set('favorites', next);
    return next;
  }

  clearFavorites(): FavoriteItem[] {
    this.dataStore.set('favorites', []);
    return [];
  }

  // 剧集独立记忆（跳过片头片尾、字幕偏移、画面比例、滤镜等）
  getMediaPref(mediaKey: string): MediaPreference {
    const map = this.dataStore.get('mediaPrefs') || {};
    return (
      map[mediaKey] || {
        mediaKey,
        skipIntroSec: 0,
        skipOutroSec: 0,
        subtitleOffsetSec: 0,
        subtitleFontSize: 22,
        subtitleBottomPx: 48,
        aspectRatio: 'default',
        brightness: 100,
        contrast: 100,
        saturate: 100,
      }
    );
  }

  saveMediaPref(pref: MediaPreference): MediaPreference {
    const map = this.dataStore.get('mediaPrefs') || {};
    map[pref.mediaKey] = pref;
    this.dataStore.set('mediaPrefs', map);
    return pref;
  }

  // 全量备份导入导出（默认脱敏，不导出明文密码与 TMDB Key）
  exportBackup(options?: { sanitize?: boolean }): StoreSchema {
    const snapshot = this.getAll();
    const sanitize = options?.sanitize !== false;
    if (!sanitize) return snapshot;
    return {
      ...snapshot,
      sources: snapshot.sources.map((s) => ({
        ...s,
        password: s.password ? '' : undefined,
      })),
      settings: {
        ...snapshot.settings,
        tmdbApiKey: '',
      },
    };
  }

  importBackup(data: Partial<StoreSchema>): StoreSchema {
    if (Array.isArray(data.sources)) {
      this.dataStore.set('sources', data.sources);
    }
    if (Array.isArray(data.history)) {
      this.dataStore.set('history', data.history);
    }
    if (Array.isArray(data.favorites)) {
      this.dataStore.set('favorites', data.favorites);
    }
    if (Array.isArray(data.searchHistory)) {
      this.dataStore.set('searchHistory', data.searchHistory.slice(0, 5));
    }
    if (data.mediaPrefs && typeof data.mediaPrefs === 'object') {
      this.dataStore.set('mediaPrefs', data.mediaPrefs);
    }
    if (data.settings && typeof data.settings === 'object') {
      const current = this.getSettings();
      this.dataStore.set('settings', {
        ...current,
        ...data.settings,
        // 导入备份不强制篡改当前机器的本地路径
        customDataDir: current.customDataDir,
        cacheDir: current.cacheDir,
      });
    }
    return this.getAll();
  }
}

export const storeService = new StoreService();
