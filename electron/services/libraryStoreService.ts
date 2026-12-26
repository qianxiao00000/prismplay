import Store from 'electron-store';
import fs from 'fs';
import { storeService } from './storeService';
import { TmdbCastMember, TmdbMetadata } from './tmdbService';

export interface ExternalSubtitleTrack {
  name: string;
  ext: string;
  url: string;
  filePath: string;
  sourceId: string;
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

import type { FilmExtras } from '../shared/types';
export interface LibraryItemRecord extends FilmExtras {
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
}

export interface ScannedFileIndex {
  fileKey: string;
  sourceId: string;
  filePath: string;
  etag?: string;
  lastModified?: string;
  size?: number;
  itemId: string;
  episodeId: string;
  scannedAt: number;
}

interface TmdbCacheEntry {
  key: string;
  data: TmdbMetadata | null;
  cachedAt: number;
}

interface LibraryStoreSchema {
  items: Record<string, LibraryItemRecord>;
  episodes: Record<string, LibraryEpisodeRecord>;
  scannedFiles: Record<string, ScannedFileIndex>;
  tmdbCache: Record<string, TmdbCacheEntry>;
}

const DEFAULT_LIBRARY: LibraryStoreSchema = {
  items: {},
  episodes: {},
  scannedFiles: {},
  tmdbCache: {},
};

class LibraryStoreService {
  private store: Store<LibraryStoreSchema>;
  private activeDir: string;

  constructor() {
    this.activeDir = storeService.getDataDir();
    this.store = this.openStore(this.activeDir);
  }

  private openStore(dir?: string): Store<LibraryStoreSchema> {
    if (dir) {
      try {
        fs.mkdirSync(dir, { recursive: true });
      } catch {
        // fallback to default userData
        return new Store<LibraryStoreSchema>({
          name: 'prismplay-library',
          defaults: DEFAULT_LIBRARY,
        });
      }
    }
    return new Store<LibraryStoreSchema>({
      name: 'prismplay-library',
      cwd: dir,
      defaults: DEFAULT_LIBRARY,
    });
  }

  private ensureSyncedDir() {
    const currentDir = storeService.getDataDir();
    if (currentDir !== this.activeDir) {
      this.activeDir = currentDir;
      this.store = this.openStore(currentDir);
    }
  }

  getAllItemsWithEpisodes(): Array<LibraryItemRecord & { episodes: LibraryEpisodeRecord[] }> {
    this.ensureSyncedDir();
    const items = Object.values(this.store.get('items') || {});
    const episodes = Object.values(this.store.get('episodes') || {});

    const epByItem = new Map<string, LibraryEpisodeRecord[]>();
    for (const ep of episodes) {
      const list = epByItem.get(ep.itemId) || [];
      list.push(ep);
      epByItem.set(ep.itemId, list);
    }

    return items
      .map((item) => {
        const eps = (epByItem.get(item.id) || []).sort((a, b) => {
          if (a.seasonNumber !== b.seasonNumber) return a.seasonNumber - b.seasonNumber;
          if (a.episodeNumber !== b.episodeNumber) return a.episodeNumber - b.episodeNumber;
          return a.title.localeCompare(b.title);
        });
        return { ...item, episodes: eps };
      })
      .filter((item) => item.episodes.length > 0)
      .sort((a, b) => b.addedAt - a.addedAt);
  }

  getItemById(itemId: string): (LibraryItemRecord & { episodes: LibraryEpisodeRecord[] }) | null {
    this.ensureSyncedDir();
    const items = this.store.get('items') || {};
    const item = items[itemId];
    if (!item) return null;
    const episodes = Object.values(this.store.get('episodes') || {})
      .filter((ep) => ep.itemId === itemId)
      .sort((a, b) => {
        if (a.seasonNumber !== b.seasonNumber) return a.seasonNumber - b.seasonNumber;
        return a.episodeNumber - b.episodeNumber;
      });
    return { ...item, episodes };
  }

  getScannedFile(fileKey: string): ScannedFileIndex | undefined {
    this.ensureSyncedDir();
    const map = this.store.get('scannedFiles') || {};
    return map[fileKey];
  }

  upsertItemAndEpisode(
    item: LibraryItemRecord,
    episode: LibraryEpisodeRecord,
    fileIndex: ScannedFileIndex
  ) {
    this.ensureSyncedDir();
    const items = this.store.get('items') || {};
    const existingItem = items[item.id];
    const mergedSpecs = Array.from(
      new Set([...(existingItem?.specs || []), ...item.specs, ...episode.specs])
    );

    items[item.id] = {
      ...existingItem,
      ...item,
      specs: mergedSpecs,
      addedAt: existingItem?.addedAt || item.addedAt,
      updatedAt: Date.now(),
    };
    this.store.set('items', items);

    const episodes = this.store.get('episodes') || {};
    episodes[episode.id] = {
      ...episodes[episode.id],
      ...episode,
    };
    this.store.set('episodes', episodes);

    const scanned = this.store.get('scannedFiles') || {};
    scanned[fileIndex.fileKey] = fileIndex;
    this.store.set('scannedFiles', scanned);
  }

  applyTmdbMetadataToItem(itemId: string, meta: TmdbMetadata): LibraryItemRecord | null {
    this.ensureSyncedDir();
    const items = this.store.get('items') || {};
    const item = items[itemId];
    if (!item) return null;

    const updatedItem: LibraryItemRecord = {
      ...item,
      mediaType: meta.mediaType,
      title: meta.title || item.title,
      originalTitle: meta.originalTitle || item.originalTitle,
      year: meta.releaseDate ? meta.releaseDate.slice(0, 4) : item.year,
      tmdbId: meta.id,
      logoUrl:meta.logoUrl, trailerKey:meta.trailerKey, collection:meta.collection,
      directors:meta.directors, aliases:meta.aliases,
      posterUrl: meta.posterUrl || item.posterUrl,
      backdropUrl: meta.backdropUrl || item.backdropUrl,
      overview: meta.overview || item.overview,
      rating: meta.rating,
      genres: meta.genres || [],
      cast: meta.cast || [],
      matched: true,
      updatedAt: Date.now(),
    };

    items[itemId] = updatedItem;
    this.store.set('items', items);

    // 同步填充剧集分季分集简介与剧照
    if (meta.episodes && meta.episodes.length > 0) {
      const episodes = this.store.get('episodes') || {};
      const epMetaMap = new Map<string, { name: string; overview: string; stillPath?: string }>();
      meta.episodes.forEach((ep) => {
        const sNum = ep.seasonNumber || 1;
        epMetaMap.set(`${sNum}_${ep.episodeNumber}`, ep);
      });

      let changed = false;
      for (const epKey of Object.keys(episodes)) {
        const ep = episodes[epKey];
        if (ep.itemId !== itemId) continue;
        const found = epMetaMap.get(`${ep.seasonNumber}_${ep.episodeNumber}`);
        if (found) {
          episodes[epKey] = {
            ...ep,
            title: found.name ? `第${ep.episodeNumber}集 · ${found.name}` : ep.title,
            overview: found.overview || ep.overview,
            stillUrl: found.stillPath || ep.stillUrl,
          };
          changed = true;
        }
      }
      if (changed) {
        this.store.set('episodes', episodes);
      }
    }

    return updatedItem;
  }

  getCachedTmdb(key: string): TmdbMetadata | null | undefined {
    this.ensureSyncedDir();
    const cache = this.store.get('tmdbCache') || {};
    const entry = cache[key];
    if (!entry) return undefined;
    // 7 天缓存期
    if (Date.now() - entry.cachedAt > 7 * 24 * 3600 * 1000) return undefined;
    return entry.data;
  }

  setCachedTmdb(key: string, data: TmdbMetadata | null) {
    this.ensureSyncedDir();
    const cache = this.store.get('tmdbCache') || {};
    cache[key] = { key, data, cachedAt: Date.now() };
    this.store.set('tmdbCache', cache);
  }

  removeSourceItems(sourceId: string) {
    this.ensureSyncedDir();
    const episodes = this.store.get('episodes') || {};
    const keptEpisodes: Record<string, LibraryEpisodeRecord> = {};
    const activeItemIds = new Set<string>();
    for (const [k, ep] of Object.entries(episodes)) {
      if (ep.sourceId !== sourceId) {
        keptEpisodes[k] = ep;
        activeItemIds.add(ep.itemId);
      }
    }
    this.store.set('episodes', keptEpisodes);

    const items = this.store.get('items') || {};
    const keptItems: Record<string, LibraryItemRecord> = {};
    for (const [k, item] of Object.entries(items)) {
      if (activeItemIds.has(k)) {
        keptItems[k] = item;
      }
    }
    this.store.set('items', keptItems);

    const scanned = this.store.get('scannedFiles') || {};
    const keptScanned: Record<string, ScannedFileIndex> = {};
    for (const [k, idx] of Object.entries(scanned)) {
      if (idx.sourceId !== sourceId) {
        keptScanned[k] = idx;
      }
    }
    this.store.set('scannedFiles', keptScanned);
  }

  getUnmatchedItems(): Array<LibraryItemRecord & { episodes: LibraryEpisodeRecord[] }> {
    return this.getAllItemsWithEpisodes().filter((item) => !item.matched || !item.posterUrl);
  }

  renameItem(itemId: string, newTitle: string): LibraryItemRecord | null {
    this.ensureSyncedDir();
    const trimmed = newTitle.trim();
    if (!trimmed) return null;
    const items = this.store.get('items') || {};
    const target = items[itemId];
    if (!target) return null;
    const updated: LibraryItemRecord = {
      ...target,
      title: trimmed,
      updatedAt: Date.now(),
    };
    items[itemId] = updated;
    this.store.set('items', items);
    return updated;
  }

  setWatched(itemIds: string[], watched: boolean): number {
    this.ensureSyncedDir();
    const idSet = new Set(itemIds.filter(Boolean));
    if (idSet.size === 0) return 0;
    const items = this.store.get('items') || {};
    let updatedCount = 0;
    for (const id of idSet) {
      if (items[id]) {
        items[id] = {
          ...items[id],
          watched,
          updatedAt: Date.now(),
        };
        updatedCount += 1;
      }
    }
    if (updatedCount > 0) {
      this.store.set('items', items);
    }
    return updatedCount;
  }

  removeItem(itemId: string): boolean {
    return this.removeItems([itemId]) > 0;
  }

  removeItems(itemIds: string[]): number {
    this.ensureSyncedDir();
    const idSet = new Set(itemIds.filter(Boolean));
    if (idSet.size === 0) return 0;

    const items = this.store.get('items') || {};
    let removed = 0;
    for (const id of idSet) {
      if (items[id]) {
        delete items[id];
        removed += 1;
      }
    }
    if (removed === 0) return 0;
    this.store.set('items', items);

    const episodes = this.store.get('episodes') || {};
    const keptEpisodes: Record<string, LibraryEpisodeRecord> = {};
    for (const [k, ep] of Object.entries(episodes)) {
      if (!idSet.has(ep.itemId)) keptEpisodes[k] = ep;
    }
    this.store.set('episodes', keptEpisodes);

    const scanned = this.store.get('scannedFiles') || {};
    const keptScanned: Record<string, ScannedFileIndex> = {};
    for (const [k, idx] of Object.entries(scanned)) {
      if (!idSet.has(idx.itemId)) keptScanned[k] = idx;
    }
    this.store.set('scannedFiles', keptScanned);
    return removed;
  }

  clearLibrary() {
    this.ensureSyncedDir();
    this.store.store = { ...DEFAULT_LIBRARY };
  }
}

export const libraryStoreService = new LibraryStoreService();
