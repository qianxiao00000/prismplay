import { BrowserWindow } from 'electron';
import http from 'http';
import https from 'https';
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

  // 自动将同目录外挂字幕关联到视频条目：
  // 1. 若同目录仅 1 个视频（典型「一电影一文件夹」），挂载同目录全部字幕
  // 2. 多视频目录优先匹配同前缀/同集号，其余字幕也保留为兜底候选（防止命名不一致导致字幕丢失）
  const videoFiles = entries.filter((e) => e.isVideo);
  const subFiles = entries.filter((e) => e.isSubtitle);
  const extractEpTag = (name: string): string | null => {
    const m =
      name.match(/S\d{1,2}E(\d{1,3})/i) ||
      name.match(/\bE[Pp]?\.?(\d{1,3})\b/i) ||
      name.match(/第\s*0*(\d{1,3})\s*[集话]/);
    return m ? String(parseInt(m[1], 10)) : null;
  };

  for (const entry of entries) {
    if (!entry.isVideo) continue;
    const videoBase = stripExt(entry.name).toLowerCase();
    const videoEp = extractEpTag(videoBase);
    let orderedSubs: WebDavEntry[];
    if (videoFiles.length === 1) {
      orderedSubs = subFiles;
    } else {
      const exact: WebDavEntry[] = [];
      const fallback: WebDavEntry[] = [];
      for (const sub of subFiles) {
        const subBase = stripExt(sub.name).toLowerCase();
        const subEp = extractEpTag(subBase);
        const isMatch =
          subBase === videoBase ||
          subBase.startsWith(`${videoBase}.`) ||
          subBase.startsWith(`${videoBase}_`) ||
          subBase.startsWith(`${videoBase}-`) ||
          videoBase.includes(subBase) ||
          (videoEp !== null && subEp !== null && videoEp === subEp);
        if (isMatch) exact.push(sub);
        else fallback.push(sub);
      }
      orderedSubs = [...exact, ...fallback];
    }

    entry.subtitles = orderedSubs.map((sub) => ({
      name: sub.name,
      ext: sub.ext,
      url: sub.rawUrl,
      filePath: sub.filePath,
      sourceId,
    }));
  }

  // 排序：文件夹在前，再按名称自然排序
  return entries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true });
  });
}

/**
 * 使用 Node 原生 http/https 发送标准 WebDAV PROPFIND 请求：
 * - 天然绕过系统代理对 127.0.0.1 / 局域网 NAS 的拦截
 * - 100% 兼容 PROPFIND 方法与 207 Multi-Status 响应
 * - 返回清晰可读的中文网络错误原因（ECONNREFUSED / 超时 / 401 等）
 */
export function sendWebDavPropfind(
  targetUrl: string,
  headers: Record<string, string>,
  timeoutMs = 15000,
  redirectsLeft = 3
): Promise<{ status: number; body: string; finalUrl: string }> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch {
      reject(new Error('WebDAV 地址格式无效'));
      return;
    }

    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;
    const reqHeaders: Record<string, string> = {
      'User-Agent': 'PrismPlay/1.2',
      Depth: '1',
      'Content-Length': '0',
      ...headers,
    };

    const req = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'PROPFIND',
        headers: reqHeaders,
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode || 0;
        const location = res.headers.location;

        if (status >= 300 && status < 400 && location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(location, parsed).toString();
          sendWebDavPropfind(nextUrl, headers, timeoutMs, redirectsLeft - 1)
            .then(resolve)
            .catch(reject);
          return;
        }

        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status,
            body: Buffer.concat(chunks).toString('utf-8'),
            finalUrl: targetUrl,
          });
        });
        res.on('error', (err) => reject(err));
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`连接超时（>${Math.round(timeoutMs / 1000)}秒），请检查 Alist/网盘响应速度`));
    });

    req.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ECONNREFUSED') {
        reject(new Error(`连接被拒绝 (${parsed.host})：请确认 Alist 终端窗口正在运行且端口正确`));
      } else if (err.code === 'ENOTFOUND') {
        reject(new Error(`无法解析域名：${parsed.hostname}`));
      } else {
        reject(new Error(err.message || 'WebDAV 网络请求失败'));
      }
    });

    req.end();
  });
}

/**
 * 列出指定 WebDAV 目录单层内容（供文件浏览页与递归扫描共用）
 */
export async function listWebDavDirectory(
  source: SourceConfig,
  dirPathOrUrl?: string,
  timeoutMs = 15000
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

  const res = await sendWebDavPropfind(targetUrl, headers, timeoutMs);

  if (res.status === 401) {
    throw new Error('WebDAV 认证失败 (401)：请检查用户名和密码是否正确，以及 Alist 用户是否勾选了 WebDAV 读取权限');
  }
  if (res.status === 403) {
    throw new Error('WebDAV 无权访问 (403)：请在 Alist 用户管理中勾选 WebDAV 读取权限');
  }
  if (res.status === 404) {
    throw new Error(`WebDAV 目录不存在 (404)：请检查地址或扫描路径（${targetUrl}）`);
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`WebDAV PROPFIND 失败 (HTTP ${res.status})`);
  }

  return parsePropfindXml(res.body, res.finalUrl, source.id);
}

const SUBTITLE_DIR_PATTERN = /^(subs?|subtitles?|字幕|外挂字幕|chs|cht)$/i;

const alistTokenCache = new Map<string, { token: string; expiresAt: number }>();

function postJsonRaw(
  targetUrl: string,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
  timeoutMs = 5000
): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(targetUrl);
      const isHttps = parsed.protocol === 'https:';
      const lib = isHttps ? https : http;
      const payload = Buffer.from(JSON.stringify(body), 'utf-8');
      const req = lib.request(
        {
          protocol: parsed.protocol,
          hostname: parsed.hostname,
          port: parsed.port || (isHttps ? 443 : 80),
          path: `${parsed.pathname}${parsed.search}`,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': String(payload.length),
            ...extraHeaders,
          },
          timeout: timeoutMs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')) as Record<string, unknown>);
            } catch {
              resolve(null);
            }
          });
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve(null);
      });
      req.on('error', () => resolve(null));
      req.write(payload);
      req.end();
    } catch {
      resolve(null);
    }
  });
}

/**
 * 若 WebDAV 源来自本机/远端 Alist（路径包含 /dav），调用 Alist /api/fs/list?refresh=true
 * 强制刷新该目录缓存，解决刚存进网盘的外挂字幕在 30 分钟内列不出来的缓存延迟问题
 */
async function tryRefreshAlistDirCache(source: SourceConfig, parentDirUrl: string): Promise<void> {
  try {
    const parsed = new URL(parentDirUrl);
    const decodedPath = decodeURIComponent(parsed.pathname);
    const davMatch = decodedPath.match(/^\/dav(\/.*)$/i);
    if (!davMatch) return;

    const alistFsPath = davMatch[1].replace(/\/+$/, '') || '/';
    const origin = parsed.origin;
    const cacheKey = `${origin}::${source.username || ''}`;
    let token = '';

    const cached = alistTokenCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      token = cached.token;
    } else if (source.username && source.password) {
      const loginRes = await postJsonRaw(`${origin}/api/auth/login`, {
        username: source.username,
        password: source.password,
      });
      const data = loginRes?.data as { token?: string } | undefined;
      if (data?.token) {
        token = data.token;
        alistTokenCache.set(cacheKey, {
          token,
          expiresAt: Date.now() + 20 * 60 * 1000,
        });
      }
    }

    await postJsonRaw(
      `${origin}/api/fs/list`,
      { path: alistFsPath, page: 1, per_page: 0, refresh: true },
      token ? { Authorization: token } : {},
      6000
    );
  } catch {
    // 静默容错，非 Alist 或无权刷新时直接走常规 PROPFIND
  }
}

/**
 * 播放视频时实时探测该视频所在目录（以及同级 Subs/Subtitles/字幕 子目录）下的全部外挂字幕，
 * 确保后保存进网盘的字幕无需重新全盘扫描也能立即显示与切换
 */
export async function discoverWebDavSubtitlesForVideo(
  source: SourceConfig,
  videoRawUrl: string
): Promise<ExternalSubtitleTrack[]> {
  if (!videoRawUrl || !/^https?:\/\//i.test(videoRawUrl)) return [];
  let parentDirUrl: string;
  let videoName = '';
  try {
    const parsed = new URL(videoRawUrl);
    const segments = parsed.pathname.split('/');
    videoName = decodeURIComponent(segments.pop() || '');
    parsed.pathname = `${segments.join('/')}/`;
    parsed.search = '';
    parsed.hash = '';
    parentDirUrl = parsed.toString();
  } catch {
    return [];
  }

  // 先尝试强制刷新 Alist 目录缓存，再 PROPFIND 扫描
  await tryRefreshAlistDirCache(source, parentDirUrl);

  try {
    const entries = await listWebDavDirectory(source, parentDirUrl, 10000);
    const matchedVideo = entries.find(
      (e) => e.isVideo && (e.rawUrl === videoRawUrl || e.name === videoName)
    );
    const tracks: ExternalSubtitleTrack[] = [];
    const seen = new Set<string>();

    const pushTrack = (t: ExternalSubtitleTrack) => {
      if (seen.has(t.url)) return;
      seen.add(t.url);
      tracks.push(t);
    };

    (matchedVideo?.subtitles || []).forEach(pushTrack);
    entries
      .filter((e) => e.isSubtitle)
      .forEach((sub) =>
        pushTrack({
          name: sub.name,
          ext: sub.ext,
          url: sub.rawUrl,
          filePath: sub.filePath,
          sourceId: source.id,
        })
      );

    // 顺手探测同级 Subs / Subtitles / 字幕 子目录
    const subDirs = entries.filter((e) => e.isDir && SUBTITLE_DIR_PATTERN.test(e.name.trim()));
    for (const dir of subDirs.slice(0, 2)) {
      try {
        const subEntries = await listWebDavDirectory(source, dir.rawUrl, 8000);
        subEntries
          .filter((e) => e.isSubtitle)
          .forEach((sub) =>
            pushTrack({
              name: `${dir.name}/${sub.name}`,
              ext: sub.ext,
              url: sub.rawUrl,
              filePath: sub.filePath,
              sourceId: source.id,
            })
          );
      } catch {
        // ignore single subdir error
      }
    }

    return tracks;
  } catch {
    return [];
  }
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

  private notifyLibraryUpdated(win: BrowserWindow | null) {
    if (win && !win.isDestroyed()) {
      win.webContents.send('library:updated', { updatedAt: Date.now() });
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
            // 绝不信任历史 null 失败缓存，未命中或之前失败则重新请求 TMDB
            if (!meta) {
              meta = await scrapeTmdbMetadata(
                info.title,
                info.year,
                info.mediaType,
                Array.from(info.seasons)
              );
              if (meta) {
                libraryStoreService.setCachedTmdb(cacheKey, meta);
              }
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
      this.notifyLibraryUpdated(win);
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

  /**
   * 专门对海报墙中尚未匹配到封面/简介的条目重新清洗片名并批量补刮 TMDB（无需重扫网盘）
   */
  async rescrapeUnmatched(win: BrowserWindow | null): Promise<LibraryScanProgress> {
    if (this.scanning) return this.lastProgress;
    this.scanning = true;

    try {
      const unmatched = libraryStoreService.getUnmatchedItems();
      if (unmatched.length === 0) {
        const done: LibraryScanProgress = {
          running: false,
          phase: 'done',
          scannedDirs: 0,
          discoveredVideos: 0,
          newVideos: 0,
          scrapedCount: 0,
          scrapeTotal: 0,
          message: '所有影片均已完成 TMDB 匹配',
        };
        this.emit(win, done);
        return done;
      }

      if (!storeService.getSettings().tmdbApiKey?.trim()) {
        const errState: LibraryScanProgress = {
          running: false,
          phase: 'error',
          scannedDirs: 0,
          discoveredVideos: 0,
          newVideos: 0,
          scrapedCount: 0,
          scrapeTotal: unmatched.length,
          message: '请先在「设置 → 播放与桌面」填写 TMDB API Key',
        };
        this.emit(win, errState);
        return errState;
      }

      let scrapedCount = 0;
      let matchedSuccess = 0;
      let cursor = 0;

      const worker = async () => {
        while (cursor < unmatched.length) {
          const item = unmatched[cursor++];
          // 先用新版文件名解析器把之前脏名字洗干净
          const firstEp = item.episodes[0];
          const reparsed = firstEp ? parseMediaFilename(firstEp.filePath) : null;
          const cleanName = reparsed?.cleanTitle || item.title;
          const cleanYear = reparsed?.year || item.year;

          if (cleanName && cleanName !== item.title) {
            libraryStoreService.renameItem(item.id, cleanName);
          }

          this.emit(win, {
            running: true,
            phase: 'scraping',
            scannedDirs: 0,
            discoveredVideos: unmatched.length,
            newVideos: 0,
            scrapedCount,
            scrapeTotal: unmatched.length,
            message: `正在补刮 TMDB（${scrapedCount + 1}/${unmatched.length}）：${cleanName}`,
          });

          const seasons = Array.from(new Set(item.episodes.map((e) => e.seasonNumber || 1)));
          const meta = await scrapeTmdbMetadata(
            cleanName,
            cleanYear,
            item.mediaType,
            seasons
          );
          if (meta) {
            libraryStoreService.applyTmdbMetadataToItem(item.id, meta);
            matchedSuccess += 1;
          }
          scrapedCount += 1;
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(3, unmatched.length) }, () => worker())
      );

      const done: LibraryScanProgress = {
        running: false,
        phase: 'done',
        scannedDirs: 0,
        discoveredVideos: unmatched.length,
        newVideos: 0,
        scrapedCount: matchedSuccess,
        scrapeTotal: unmatched.length,
        message:
          matchedSuccess > 0
            ? `补刮完成：成功匹配 ${matchedSuccess}/${unmatched.length} 部影片`
            : `补刮完成，但 ${unmatched.length} 部均未获取到 TMDB 结果，请检查代理与 TMDB 连通性`,
      };
      this.emit(win, done);
      this.notifyLibraryUpdated(win);
      return done;
    } finally {
      this.scanning = false;
    }
  }

  /**
   * 精准定向增量扫描（专用于一键导入网盘后秒级自动更新首页海报墙，无需扫描全盘）：
   * 1. 自动匹配对应网盘的 Alist/WebDAV 源并强制刷新目标目录缓存 (refresh: true)
   * 2. 仅扫描导入保存目录及其子目录（最大 3 层），新发现视频立即入库并刮削 TMDB 海报
   * 3. 完成后主动广播 library:updated，首页海报墙自动刷新出现新片
   */
  async scanTargetedImport(
    win: BrowserWindow | null,
    options: {
      provider?: 'quark' | 'baidu';
      targetDirPath?: string;
      expectedTitle?: string;
    }
  ): Promise<LibraryScanProgress> {
    if (this.scanning) return this.lastProgress;
    this.scanning = true;

    const cleanTargetDir = (options.targetDirPath || '/PrismPlay').trim() || '/';
    const allWebdav = storeService
      .getSources()
      .filter((s) => s.type === 'webdav' && s.enabled);

    if (allWebdav.length === 0) {
      this.scanning = false;
      return {
        running: false,
        phase: 'done',
        scannedDirs: 0,
        discoveredVideos: 0,
        newVideos: 0,
        scrapedCount: 0,
        scrapeTotal: 0,
        message: '未配置 WebDAV 云盘源',
      };
    }

    const providerRegex =
      options.provider === 'quark'
        ? /(quark|夸克)/i
        : options.provider === 'baidu'
        ? /(baidu|百度)/i
        : null;

    const matchedSources = providerRegex
      ? allWebdav.filter(
          (s) =>
            providerRegex.test(s.name) ||
            providerRegex.test(decodeURIComponent(s.url)) ||
            (s.scanRoots || []).some((r) => providerRegex.test(r))
        )
      : [];
    const targetSources = matchedSources.length > 0 ? matchedSources : allWebdav;

    let scannedDirs = 0;
    let discoveredVideos = 0;
    let newVideos = 0;
    const itemIdsToScrape = new Map<
      string,
      { title: string; year?: string; mediaType: 'movie' | 'tv'; seasons: Set<number> }
    >();

    try {
      for (const source of targetSources) {
        const candidateDirUrls = new Set<string>();
        const decodedSourceUrl = decodeURIComponent(source.url);
        const directTargetUrl = joinWebDavUrl(source.url, cleanTargetDir);
        candidateDirUrls.add(directTargetUrl);

        if (source.scanRoots && source.scanRoots.length > 0) {
          for (const root of source.scanRoots) {
            const normRoot = root.replace(/\/+$/, '');
            if (!providerRegex || providerRegex.test(normRoot)) {
              const combined = `${normRoot}/${cleanTargetDir.replace(/^\/+/, '')}`;
              candidateDirUrls.add(joinWebDavUrl(source.url, combined));
            }
          }
        }

        if (providerRegex && !providerRegex.test(decodedSourceUrl)) {
          try {
            const topEntries = await listWebDavDirectory(source, source.url, 8000);
            for (const top of topEntries) {
              if (top.isDir && providerRegex.test(top.name)) {
                candidateDirUrls.add(joinWebDavUrl(top.rawUrl, cleanTargetDir));
              }
            }
          } catch {
            // ignore
          }
        }

        const queue: Array<{ url: string; depth: number }> = [];
        for (const u of candidateDirUrls) {
          await tryRefreshAlistDirCache(source, u);
          queue.push({ url: u, depth: 0 });
        }

        const visited = new Set<string>();
        let hitAnyValidDir = false;

        while (queue.length > 0) {
          const current = queue.shift()!;
          if (visited.has(current.url) || current.depth > 3) continue;
          visited.add(current.url);

          let displayDir = current.url;
          try {
            displayDir = decodeURIComponent(new URL(current.url).pathname);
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
            message: `正在增量刷新新导入目录：${displayDir}`,
          });

          let entries: WebDavEntry[] = [];
          try {
            if (current.depth > 0) {
              await tryRefreshAlistDirCache(source, current.url);
            }
            entries = await listWebDavDirectory(source, current.url, 10000);
          } catch {
            continue;
          }

          hitAnyValidDir = true;
          scannedDirs += 1;

          for (const entry of entries) {
            if (entry.isDir) {
              if (!visited.has(entry.rawUrl) && current.depth < 3) {
                queue.push({ url: entry.rawUrl, depth: current.depth + 1 });
              }
              continue;
            }
            if (!entry.isVideo) continue;
            discoveredVideos += 1;

            const fileKey = `${source.id}::${entry.filePath}`;
            const prevIndex = libraryStoreService.getScannedFile(fileKey);
            const unchanged =
              prevIndex &&
              prevIndex.size === entry.size &&
              prevIndex.lastModified === entry.lastModified;

            if (unchanged) {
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
              sourceId: source.id,
              sourceName: source.name,
              addedAt: now,
              updatedAt: now,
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
              addedAt: now,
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

        if (!hitAnyValidDir) {
          await tryRefreshAlistDirCache(source, source.url);
        }
      }

      const hasTmdbKey = Boolean(storeService.getSettings().tmdbApiKey?.trim());
      const toScrapeList = Array.from(itemIdsToScrape.entries());
      let scrapedCount = 0;

      if (hasTmdbKey && toScrapeList.length > 0) {
        for (const [itemId, info] of toScrapeList) {
          this.emit(win, {
            running: true,
            phase: 'scraping',
            scannedDirs,
            discoveredVideos,
            newVideos,
            scrapedCount,
            scrapeTotal: toScrapeList.length,
            message: `正在获取新片封面（${scrapedCount + 1}/${toScrapeList.length}）：${info.title}`,
          });

          const meta = await scrapeTmdbMetadata(
            info.title,
            info.year,
            info.mediaType,
            Array.from(info.seasons)
          );
          if (meta) {
            const cacheKey = `${info.mediaType}_${info.title.toLowerCase()}_${info.year || ''}`;
            libraryStoreService.setCachedTmdb(cacheKey, meta);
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
        message:
          newVideos > 0
            ? `已自动入库 ${newVideos} 个新视频，首页海报墙已同步更新`
            : `已完成目标目录刷新（目录内共 ${discoveredVideos} 个视频）`,
      };
      this.emit(win, done);
      this.notifyLibraryUpdated(win);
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
        message: err instanceof Error ? `增量刷新失败：${err.message}` : '增量刷新失败',
      };
      this.emit(win, errState);
      return errState;
    } finally {
      this.scanning = false;
    }
  }

  /**
   * 批量重新刮削指定海报墙条目（供首页多选管理使用）
   */
  async rescrapeItems(win: BrowserWindow | null, itemIds: string[]): Promise<LibraryScanProgress> {
    if (this.scanning) return this.lastProgress;
    this.scanning = true;

    try {
      const targets = itemIds
        .map((id) => libraryStoreService.getItemById(id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (targets.length === 0) {
        const done: LibraryScanProgress = {
          running: false,
          phase: 'done',
          scannedDirs: 0,
          discoveredVideos: 0,
          newVideos: 0,
          scrapedCount: 0,
          scrapeTotal: 0,
          message: '未选择任何影片',
        };
        this.emit(win, done);
        return done;
      }

      if (!storeService.getSettings().tmdbApiKey?.trim()) {
        const errState: LibraryScanProgress = {
          running: false,
          phase: 'error',
          scannedDirs: 0,
          discoveredVideos: 0,
          newVideos: 0,
          scrapedCount: 0,
          scrapeTotal: targets.length,
          message: '请先在「设置 → 播放与桌面」填写 TMDB API Key',
        };
        this.emit(win, errState);
        return errState;
      }

      let scrapedCount = 0;
      let matchedSuccess = 0;
      for (const item of targets) {
        const firstEp = item.episodes[0];
        const reparsed = firstEp ? parseMediaFilename(firstEp.filePath) : null;
        const cleanName = reparsed?.cleanTitle || item.title;
        const cleanYear = reparsed?.year || item.year;

        this.emit(win, {
          running: true,
          phase: 'scraping',
          scannedDirs: 0,
          discoveredVideos: targets.length,
          newVideos: 0,
          scrapedCount,
          scrapeTotal: targets.length,
          message: `正在批量重刮 TMDB（${scrapedCount + 1}/${targets.length}）：${cleanName}`,
        });

        const seasons = Array.from(new Set(item.episodes.map((e) => e.seasonNumber || 1)));
        const meta = await scrapeTmdbMetadata(cleanName, cleanYear, item.mediaType, seasons);
        if (meta) {
          libraryStoreService.applyTmdbMetadataToItem(item.id, meta);
          matchedSuccess += 1;
        }
        scrapedCount += 1;
      }

      const done: LibraryScanProgress = {
        running: false,
        phase: 'done',
        scannedDirs: 0,
        discoveredVideos: targets.length,
        newVideos: 0,
        scrapedCount: matchedSuccess,
        scrapeTotal: targets.length,
        message: `批量重刮完成：成功更新 ${matchedSuccess}/${targets.length} 部影片`,
      };
      this.emit(win, done);
      this.notifyLibraryUpdated(win);
      return done;
    } finally {
      this.scanning = false;
    }
  }
}

export const webdavScanner = new WebDavScannerService();
