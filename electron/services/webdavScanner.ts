import { BrowserWindow } from 'electron';
import { fetchWithTimeout } from './sourceManager';
import { SourceConfig, storeService } from './storeService';
import { parseMediaFilename } from './mediaFilenameParser';
import {
  ExternalSubtitleTrack,
  LibraryEpisodeRecord,
  LibraryItemRecord,
  libraryStoreService,
} from './libraryStoreService';
import { scrapeTmdbMetadata } from './tmdbService';

export const WEBDAV_VIDEO_EXTS = [
  '.mkv',
  '.mp4',
  '.mov',
  '.ts',
  '.avi',
  '.webm',
  '.flv',
  '.m4v',
];

export const WEBDAV_SUBTITLE_EXTS = ['.srt', '.ass', '.ssa', '.vtt'];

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

function makeBasicAuth(source: SourceConfig): string | undefined {
  if (!source.username && !source.password) return undefined;
  return `Basic ${Buffer.from(`${source.username || ''}:${source.password || ''}`, 'utf-8').toString('base64')}`;
}

function joinWebDavUrl(baseUrlStr: string, subPath?: string): string {
  const base = new URL(baseUrlStr.endsWith('/') ? baseUrlStr : `${baseUrlStr}/`);
  if (!subPath || subPath === '/' || subPath.trim() === '') {
    return base.toString();
  }
  const cleanSub = subPath.replace(/^\/+/, '');
  const encoded = cleanSub
    .split('/')
    .map((seg) => encodeURIComponent(decodeURIComponent(seg)))
    .join('/');
  const combined = new URL(encoded, base);
  return combined.toString();
}

function getExtLower(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0) return '';
  return fileName.slice(dot).toLowerCase();
}

function stripExt(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parsePropfindXml(
  xml: string,
  requestUrl: string,
  sourceId: string
): WebDavEntry[] {
  const reqUrlObj = new URL(requestUrl);
  const reqNormPath = decodeURIComponent(reqUrlObj.pathname).replace(/\/+$/, '');

  const responseBlocks = xml.match(/<[^:>]*:?response\b[^>]*>[\s\S]*?<\/[^:>]*:?response>/gi) || [];
  const entries: WebDavEntry[] = [];
  const seen = new Set<string>();

  for (const block of responseBlocks) {
    const hrefMatch = block.match(/<[^:>]*:?href[^>]*>([\s\S]*?)<\/[^:>]*:?href>/i);
    if (!hrefMatch) continue;
    const rawHref = decodeXmlEntities(hrefMatch[1].trim());
    if (!rawHref) continue;

    let resolved: URL;
    try {
      resolved = new URL(rawHref, reqUrlObj);
    } catch {
      continue;
    }

    const decodedPath = decodeURIComponent(resolved.pathname);
    const normPath = decodedPath.replace(/\/+$/, '');
    // 排除目录自身
    if (normPath === reqNormPath) continue;
    if (seen.has(normPath)) continue;
    seen.add(normPath);

    const isCollectionTag = /<[^:>]*:?collection\b/i.test(block);
    const isDir = isCollectionTag || decodedPath.endsWith('/');

    const sizeMatch = block.match(
      /<[^:>]*:?getcontentlength[^>]*>(\d+)<\/[^:>]*:?getcontentlength>/i
    );
    const modMatch = block.match(
      /<[^:>]*:?getlastmodified[^>]*>([\s\S]*?)<\/[^:>]*:?getlastmodified>/i
    );
    const etagMatch = block.match(/<[^:>]*:?getetag[^>]*>([\s\S]*?)<\/[^:>]*:?getetag>/i);

    const parts = normPath.split('/').filter(Boolean);
    const name = parts[parts.length - 1] || normPath;
    const ext = isDir ? '' : getExtLower(name);

    entries.push({
      name,
      filePath: normPath || '/',
      rawUrl: resolved.toString(),
      isDir,
      isVideo: !isDir && WEBDAV_VIDEO_EXTS.includes(ext),
      isSubtitle: !isDir && WEBDAV_SUBTITLE_EXTS.includes(ext),
      ext: ext.replace('.', ''),
      size: sizeMatch ? Number(sizeMatch[1]) : 0,
      lastModified: modMatch ? decodeXmlEntities(modMatch[1].trim()) : undefined,
      etag: etagMatch ? decodeXmlEntities(etagMatch[1].trim()).replace(/"/g, '') : undefined,
    });
  }

  // 自动将同目录同前缀的外挂字幕关联到视频条目
  const subFiles = entries.filter((e) => e.isSubtitle);
  for (const entry of entries) {
    if (!entry.isVideo) continue;
    const videoBase = stripExt(entry.name).toLowerCase();
    const matchedSubs: ExternalSubtitleTrack[] = subFiles
      .filter((sub) => {
        const subBase = stripExt(sub.name).toLowerCase();
        return subBase === videoBase || subBase.startsWith(`${videoBase}.`) || subBase.startsWith(`${videoBase}_`) || subBase.startsWith(`${videoBase}-`);
      })
      .map((sub) => ({
        name: sub.name,
        ext: sub.ext,
        url: sub.rawUrl,
        filePath: sub.filePath,
        sourceId,
      }));
    entry.subtitles = matchedSubs;
  }

  // 排序：文件夹在前，再按名称自然排序
  return entries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true });
  });
}

/**
 * 列出指定 WebDAV 目录单层内容（供文件浏览页与递归扫描共用）
 */
export async function listWebDavDirectory(
  source: SourceConfig,
  dirPathOrUrl?: string,
  timeoutMs = 10000
): Promise<WebDavEntry[]> {
  const targetUrl =
    dirPathOrUrl && /^https?:\/\//i.test(dirPathOrUrl)
      ? dirPathOrUrl
      : joinWebDavUrl(source.url, dirPathOrUrl);

  const headers: Record<string, string> = {
    Depth: '1',
    ...(source.headers || {}),
  };
  const auth = makeBasicAuth(source);
  if (auth) headers.Authorization = auth;

  const res = await fetchWithTimeout(
    targetUrl,
    {
      method: 'PROPFIND',
      headers,
    },
    timeoutMs
  );

  if (!res.ok) {
    throw new Error(`WebDAV PROPFIND 失败 (HTTP ${res.status})`);
  }

  const xml = await res.text();
  return parsePropfindXml(xml, targetUrl, source.id);
}

class WebDavScannerService {
  private scanning = false;
  private lastProgress: LibraryScanProgress = {
    running: false,
    phase: 'done',
    scannedDirs: 0,
    discoveredVideos: 0,
    newVideos: 0,
    scrapedCount: 0,
    scrapeTotal: 0,
    message: '空闲',
  };

  getProgress(): LibraryScanProgress {
    return this.lastProgress;
  }

  private emit(win: BrowserWindow | null, progress: LibraryScanProgress) {
    this.lastProgress = progress;
    if (win && !win.isDestroyed()) {
      win.webContents.send('library:scanProgress', progress);
    }
  }

  async scanWebDavSources(
    win: BrowserWindow | null,
    options?: { sourceId?: string; forceFull?: boolean }
  ): Promise<LibraryScanProgress> {
    if (this.scanning) return this.lastProgress;
    this.scanning = true;

    const allWebdav = storeService
      .getSources()
      .filter(
        (s) =>
          s.type === 'webdav' &&
          s.enabled &&
          (!options?.sourceId || s.id === options.sourceId)
      );

    if (allWebdav.length === 0) {
      this.scanning = false;
      const done: LibraryScanProgress = {
        running: false,
        phase: 'done',
        scannedDirs: 0,
        discoveredVideos: 0,
        newVideos: 0,
        scrapedCount: 0,
        scrapeTotal: 0,
        message: '未找到已启用的 WebDAV 数据源',
      };
      this.emit(win, done);
      return done;
    }

    let scannedDirs = 0;
    let discoveredVideos = 0;
    let newVideos = 0;
    const itemIdsToScrape = new Map<
      string,
      { title: string; year?: string; mediaType: 'movie' | 'tv'; seasons: Set<number> }
    >();

    try {
      for (const source of allWebdav) {
        const roots =
          source.scanRoots && source.scanRoots.length > 0
            ? source.scanRoots
            : ['/'];

        const queue: string[] = roots.map((r) => joinWebDavUrl(source.url, r));
        const visited = new Set<string>();

        // 并发限流（最大并发 4）递归遍历目录
        const concurrency = 4;
        const worker = async () => {
          while (queue.length > 0) {
            const dirUrl = queue.shift();
            if (!dirUrl || visited.has(dirUrl)) continue;
            visited.add(dirUrl);

            let displayDir = dirUrl;
            try {
              displayDir = decodeURIComponent(new URL(dirUrl).pathname);
            } catch {
              // ignore
            }

            this.emit(win, {
              running: true,
              phase: 'scanning',
              currentSource: source.name,
              currentDir: displayDir,
              scannedDirs,
              discoveredVideos,
              newVideos,
              scrapedCount: 0,
              scrapeTotal: 0,
              message: `正在扫描 ${source.name}：${displayDir}`,
            });

            let entries: WebDavEntry[] = [];
            try {
              entries = await listWebDavDirectory(source, dirUrl, 12000);
            } catch {
              continue;
            }
            scannedDirs += 1;

            for (const entry of entries) {
              if (entry.isDir) {
                if (!visited.has(entry.rawUrl)) {
                  queue.push(entry.rawUrl);
                }
                continue;
              }

              if (!entry.isVideo) continue;
              discoveredVideos += 1;

              const fileKey = `${source.id}::${entry.filePath}`;
              const prevIndex = libraryStoreService.getScannedFile(fileKey);
              const unchanged =
                !options?.forceFull &&
                prevIndex &&
                prevIndex.size === entry.size &&
                prevIndex.lastModified === entry.lastModified;

              if (unchanged) {
                // 检查对应条目是否尚未刮削且现在配置了 TMDB Key
                const existingItem = libraryStoreService.getItemById(prevIndex.itemId);
                if (existingItem && !existingItem.matched) {
                  const sSet =
                    itemIdsToScrape.get(existingItem.id)?.seasons || new Set<number>([1]);
                  itemIdsToScrape.set(existingItem.id, {
                    title: existingItem.title,
                    year: existingItem.year,
                    mediaType: existingItem.mediaType,
                    seasons: sSet,
                  });
                }
                continue;
              }

              newVideos += 1;
              const parsed = parseMediaFilename(entry.filePath);
              const itemId = parsed.groupKey;
              const episodeId = fileKey;

              const existingItem = libraryStoreService.getItemById(itemId);
              const itemRecord: LibraryItemRecord = {
                id: itemId,
                mediaType: parsed.mediaType,
                title: existingItem?.matched ? existingItem.title : parsed.cleanTitle,
                originalTitle: existingItem?.originalTitle,
                year: existingItem?.year || parsed.year,
                tmdbId: existingItem?.tmdbId,
                posterUrl: existingItem?.posterUrl,
                backdropUrl: existingItem?.backdropUrl,
                overview: existingItem?.overview,
                rating: existingItem?.rating,
                genres: existingItem?.genres || [],
                cast: existingItem?.cast || [],
                specs: parsed.specs,
                sourceId: source.id,
                sourceName: source.name,
                addedAt: existingItem?.addedAt || Date.now(),
                updatedAt: Date.now(),
                matched: Boolean(existingItem?.matched),
              };

              const epRecord: LibraryEpisodeRecord = {
                id: episodeId,
                itemId,
                sourceId: source.id,
                sourceName: source.name,
                seasonNumber: parsed.seasonNumber,
                episodeNumber: parsed.episodeNumber ?? 1,
                title:
                  parsed.mediaType === 'tv'
                    ? `第${parsed.episodeNumber ?? 1}集`
                    : parsed.cleanTitle,
                filePath: entry.filePath,
                rawUrl: entry.rawUrl,
                fileSize: entry.size,
                specs: parsed.specs,
                subtitles: entry.subtitles || [],
                addedAt: Date.now(),
              };

              libraryStoreService.upsertItemAndEpisode(itemRecord, epRecord, {
                fileKey,
                sourceId: source.id,
                filePath: entry.filePath,
                etag: entry.etag,
                lastModified: entry.lastModified,
                size: entry.size,
                itemId,
                episodeId,
                scannedAt: Date.now(),
              });

              if (!itemRecord.matched) {
                const holder = itemIdsToScrape.get(itemId) || {
                  title: parsed.cleanTitle,
                  year: parsed.year,
                  mediaType: parsed.mediaType,
                  seasons: new Set<number>(),
                };
                holder.seasons.add(parsed.seasonNumber);
                itemIdsToScrape.set(itemId, holder);
              }
            }
          }
        };

        await Promise.all(
          Array.from({ length: Math.min(concurrency, Math.max(1, queue.length)) }, () => worker())
        );
      }

      // 第二阶段：后台并发调用 TMDB 中文接口刮削未匹配条目
      const hasTmdbKey = Boolean(storeService.getSettings().tmdbApiKey?.trim());
      const toScrapeList = Array.from(itemIdsToScrape.entries());
      let scrapedCount = 0;

      if (hasTmdbKey && toScrapeList.length > 0) {
        let idxCursor = 0;
        const scrapeWorker = async () => {
          while (idxCursor < toScrapeList.length) {
            const [itemId, info] = toScrapeList[idxCursor++];
            this.emit(win, {
              running: true,
              phase: 'scraping',
              scannedDirs,
              discoveredVideos,
              newVideos,
              scrapedCount,
              scrapeTotal: toScrapeList.length,
              message: `正在 TMDB 刮削（${scrapedCount + 1}/${toScrapeList.length}）：${info.title}`,
            });

            const cacheKey = `${info.mediaType}_${info.title.toLowerCase()}_${info.year || ''}`;
            let meta = libraryStoreService.getCachedTmdb(cacheKey);
            if (meta === undefined) {
              meta = await scrapeTmdbMetadata(
                info.title,
                info.year,
                info.mediaType,
                Array.from(info.seasons)
              );
              libraryStoreService.setCachedTmdb(cacheKey, meta);
            }

            if (meta) {
              libraryStoreService.applyTmdbMetadataToItem(itemId, meta);
            }
            scrapedCount += 1;
          }
        };

        await Promise.all(
          Array.from({ length: Math.min(3, toScrapeList.length) }, () => scrapeWorker())
        );
      }

      const done: LibraryScanProgress = {
        running: false,
        phase: 'done',
        scannedDirs,
        discoveredVideos,
        newVideos,
        scrapedCount,
        scrapeTotal: toScrapeList.length,
        message: `扫描完成：共发现 ${discoveredVideos} 个视频（新增 ${newVideos}），TMDB 刮削 ${scrapedCount} 部`,
      };
      this.emit(win, done);
      return done;
    } catch (err) {
      const errState: LibraryScanProgress = {
        running: false,
        phase: 'error',
        scannedDirs,
        discoveredVideos,
        newVideos,
        scrapedCount: 0,
        scrapeTotal: 0,
        message: err instanceof Error ? `扫描中断：${err.message}` : '扫描异常中断',
      };
      this.emit(win, errState);
      return errState;
    } finally {
      this.scanning = false;
    }
  }
}

export const webdavScanner = new WebDavScannerService();
