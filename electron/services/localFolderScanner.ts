import { BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { storeService } from './storeService';
import { parseMediaFilename } from './mediaFilenameParser';
import {
  ExternalSubtitleTrack,
  LibraryEpisodeRecord,
  LibraryItemRecord,
  libraryStoreService,
} from './libraryStoreService';
import { scrapeTmdbMetadata } from './tmdbService';
import {
  LibraryScanProgress,
  WEBDAV_SUBTITLE_EXTS,
  WEBDAV_VIDEO_EXTS,
} from './webdavScanner';

const LOCAL_SOURCE_ID = 'local_disk';
const LOCAL_SOURCE_NAME = '本地硬盘';

function getExtLower(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot).toLowerCase();
}

function stripExt(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/**
 * 扫描用户添加的本机硬盘文件夹，自动入库至同一面海报墙并刮削 TMDB 封面（零网络延迟秒播）
 */
export async function scanLocalMediaFolders(
  win: BrowserWindow | null
): Promise<LibraryScanProgress> {
  const dirs = (storeService.getSettings().localMediaDirs || [])
    .map((d) => d.trim())
    .filter((d) => d && fs.existsSync(d));

  const emit = (prog: LibraryScanProgress) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('library:scanProgress', prog);
    }
  };

  if (dirs.length === 0) {
    const done: LibraryScanProgress = {
      running: false,
      phase: 'done',
      scannedDirs: 0,
      discoveredVideos: 0,
      newVideos: 0,
      scrapedCount: 0,
      scrapeTotal: 0,
      message: '尚未添加有效的本地影片目录',
    };
    emit(done);
    return done;
  }

  let scannedDirs = 0;
  let discoveredVideos = 0;
  let newVideos = 0;
  const itemIdsToScrape = new Map<
    string,
    { title: string; year?: string; mediaType: 'movie' | 'tv'; seasons: Set<number> }
  >();

  const queue: string[] = [...dirs];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const currentDir = queue.shift()!;
    const normDir = path.resolve(currentDir);
    if (visited.has(normDir)) continue;
    visited.add(normDir);
    scannedDirs += 1;

    emit({
      running: true,
      phase: 'scanning',
      currentSource: LOCAL_SOURCE_NAME,
      currentDir: normDir,
      scannedDirs,
      discoveredVideos,
      newVideos,
      scrapedCount: 0,
      scrapeTotal: 0,
      message: `正在扫描本地目录：${normDir}`,
    });

    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(normDir, { withFileTypes: true });
    } catch {
      continue;
    }

    const videos: Array<{ name: string; fullPath: string; size: number; mtimeMs: number }> = [];
    const subs: Array<{ name: string; fullPath: string; ext: string }> = [];

    for (const d of dirents) {
      if (d.name.startsWith('.') || d.name === '$RECYCLE.BIN' || d.name === 'System Volume Information') {
        continue;
      }
      const fullPath = path.join(normDir, d.name);
      if (d.isDirectory()) {
        queue.push(fullPath);
        continue;
      }
      if (!d.isFile()) continue;
      const ext = getExtLower(d.name);
      if (WEBDAV_VIDEO_EXTS.includes(ext)) {
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size >= 1024 * 1024) {
            videos.push({ name: d.name, fullPath, size: stat.size, mtimeMs: stat.mtimeMs });
          }
        } catch {
          // ignore
        }
      } else if (WEBDAV_SUBTITLE_EXTS.includes(ext)) {
        subs.push({ name: d.name, fullPath, ext: ext.replace('.', '') });
      }
    }

    for (const v of videos) {
      discoveredVideos += 1;
      const normFilePath = v.fullPath.replace(/\\/g, '/');
      const fileKey = `${LOCAL_SOURCE_ID}::${normFilePath}`;
      const lastModStr = String(Math.round(v.mtimeMs));
      const prev = libraryStoreService.getScannedFile(fileKey);

      if (prev && prev.size === v.size && prev.lastModified === lastModStr) {
        const existingItem = libraryStoreService.getItemById(prev.itemId);
        if (existingItem && !existingItem.matched) {
          const sSet = itemIdsToScrape.get(existingItem.id)?.seasons || new Set<number>([1]);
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
      const parsed = parseMediaFilename(normFilePath);
      const itemId = parsed.groupKey;
      const episodeId = fileKey;
      const fileUrl = pathToFileURL(v.fullPath).toString();

      const videoBase = stripExt(v.name).toLowerCase();
      const matchedSubs: ExternalSubtitleTrack[] = (
        videos.length === 1
          ? subs
          : subs.filter((s) => {
              const sb = stripExt(s.name).toLowerCase();
              return sb === videoBase || sb.startsWith(`${videoBase}.`) || videoBase.includes(sb);
            })
      ).map((s) => ({
        name: s.name,
        ext: s.ext,
        url: s.fullPath,
        filePath: s.fullPath,
        sourceId: LOCAL_SOURCE_ID,
      }));

      const existingItem = libraryStoreService.getItemById(itemId);
      const now = Date.now();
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
        sourceId: LOCAL_SOURCE_ID,
        sourceName: LOCAL_SOURCE_NAME,
        sourceType: 'local',
        addedAt: existingItem?.addedAt || now,
        updatedAt: now,
        matched: Boolean(existingItem?.matched),
      };

      const epRecord: LibraryEpisodeRecord = {
        id: episodeId,
        itemId,
        sourceId: LOCAL_SOURCE_ID,
        sourceName: LOCAL_SOURCE_NAME,
        seasonNumber: parsed.seasonNumber,
        episodeNumber: parsed.episodeNumber ?? 1,
        title: parsed.mediaType === 'tv' ? `第${parsed.episodeNumber ?? 1}集` : parsed.cleanTitle,
        filePath: v.fullPath,
        rawUrl: fileUrl,
        fileSize: v.size,
        specs: parsed.specs,
        subtitles: matchedSubs,
        addedAt: now,
      };

      libraryStoreService.upsertItemAndEpisode(itemRecord, epRecord, {
        fileKey,
        sourceId: LOCAL_SOURCE_ID,
        filePath: normFilePath,
        lastModified: lastModStr,
        size: v.size,
        itemId,
        episodeId,
        scannedAt: now,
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

  const hasTmdbKey = Boolean(storeService.getSettings().tmdbApiKey?.trim());
  const toScrapeList = Array.from(itemIdsToScrape.entries());
  let scrapedCount = 0;

  if (hasTmdbKey && toScrapeList.length > 0) {
    for (const [itemId, info] of toScrapeList) {
      emit({
        running: true,
        phase: 'scraping',
        scannedDirs,
        discoveredVideos,
        newVideos,
        scrapedCount,
        scrapeTotal: toScrapeList.length,
        message: `正在为本地影片刮削 TMDB（${scrapedCount + 1}/${toScrapeList.length}）：${info.title}`,
      });
      const meta = await scrapeTmdbMetadata(
        info.title,
        info.year,
        info.mediaType,
        Array.from(info.seasons)
      );
      if (meta) {
        libraryStoreService.applyTmdbMetadataToItem(itemId, meta);
      }
      scrapedCount += 1;
    }
  }

  const done: LibraryScanProgress = {
    running: false,
    phase: 'done',
    scannedDirs,
    discoveredVideos,
    newVideos,
    scrapedCount,
    scrapeTotal: toScrapeList.length,
    message: `本地目录扫描完成：共发现 ${discoveredVideos} 个视频（新增 ${newVideos}），刮削 ${scrapedCount} 部`,
  };
  emit(done);
  if (win && !win.isDestroyed()) {
    win.webContents.send('library:updated', { updatedAt: Date.now() });
  }
  return done;
}
