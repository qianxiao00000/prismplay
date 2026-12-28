import { app, session as electronSession } from 'electron';
import { ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import https from 'https';
import path from 'path';
import zlib from 'zlib';
import { storeService, SourceConfig } from './storeService';
import { decodeSubtitleBuffer } from './mediaService';
import { ffmpegService } from './ffmpegService';
import { posterCacheService } from './posterCacheService';
import { ProxyStreamStats } from '../shared/types';

interface StreamSession {
  server?:SourceConfig;
  sourceId: string;
  rawUrl: string;
  createdAt: number;
}

interface QuarkHlsSession {
  rawUrl: string;
  cookie: string;
  createdAt: number;
}

interface RedirectCacheEntry {
  finalUrl: string;
  stripAuth: boolean;
  expiresAt: number;
}

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

// 全局 HTTP/HTTPS Keep-Alive 长连接池，彻底消除分块拖动反复 TCP/TLS 握手
const httpKeepAliveAgent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: 32,
  maxFreeSockets: 16,
});

const httpsKeepAliveAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: 32,
  maxFreeSockets: 16,
});

// 多线程分片预读参数（仅对外部 302 CDN 启用；本机 Alist 本地代理走 48MB 单连接顺序大缓存）
const PARALLEL_CONCURRENCY = 3;
const FIRST_CHUNK_BYTES = 2 * 1024 * 1024;
const PARALLEL_CHUNK_BYTES = 2 * 1024 * 1024;
const MIN_PARALLEL_REMAINING = 6 * 1024 * 1024;
const LAZY_PREFETCH_TRIGGER_BYTES = 512 * 1024;
const ALIST_RING_MAX_BYTES = 48 * 1024 * 1024;
const HOT_HEAD_BYTES = 2 * 1024 * 1024;
const HOT_TAIL_BYTES = 1536 * 1024;
const MAX_HOT_SESSIONS = 4;

interface HotRegionCacheEntry {
  totalSize: number;
  contentType: string;
  head?: Buffer; // [0, head.length - 1]
  tailStart?: number;
  tail?: Buffer; // [tailStart, tailStart + tail.length - 1]
  updatedAt: number;
}

function isLoopbackHost(urlStr: string): boolean {
  try {
    const h = new URL(urlStr).hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '::1';
  } catch {
    return false;
  }
}

function isQuarkRelatedUrl(urlStr: string): boolean {
  const lower = (urlStr || '').toLowerCase();
  try {
    const decoded = decodeURIComponent(lower);
    if (decoded.includes('夸克') || decoded.includes('quark') || decoded.includes('.uc.cn')) {
      return true;
    }
  } catch {
    // ignore
  }
  return lower.includes('quark.cn') || lower.includes('uc.cn');
}

async function getSavedQuarkCookieQuiet(): Promise<string> {
  try {
    const ses = electronSession.fromPartition('persist:prism-cloud-auth');
    const cookies = await ses.cookies.get({ url: 'https://pan.quark.cn' });
    return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  } catch {
    return '';
  }
}

function makeBasicAuth(source?: SourceConfig): string | undefined {
  if (!source || (!source.username && !source.password)) return undefined;
  const token = Buffer.from(`${source.username || ''}:${source.password || ''}`, 'utf-8').toString(
    'base64'
  );
  return `Basic ${token}`;
}

function sameOrigin(urlA: string, urlB: string): boolean {
  try {
    const a = new URL(urlA);
    const b = new URL(urlB);
    return a.origin === b.origin;
  } catch {
    return false;
  }
}

/**
 * 针对夸克/百度网盘 CDN 自动附加友好 Referer，避免被 CDN 识别为异常爬虫而限速或 403
 */
function buildCdnHeaders(
  targetUrl: string,
  baseHeaders: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': DEFAULT_UA,
    Connection: 'keep-alive',
    ...baseHeaders,
  };
  try {
    const host = new URL(targetUrl).hostname.toLowerCase();
    if (host.includes('quark.cn') || host.includes('uc.cn')) {
      if (!headers.Referer) headers.Referer = 'https://pan.quark.cn/';
    } else if (host.includes('baidu.com') || host.includes('baidupcs.com')) {
      if (!headers.Referer) headers.Referer = 'https://pan.baidu.com/';
    }
  } catch {
    // ignore
  }
  return headers;
}

/**
 * 使用 Node 原生 http/https + Keep-Alive Agent 发起单跳请求（不自动跟随重定向，天然绕过代理拦截 127.0.0.1）
 */
function requestRaw(
  targetUrl: string,
  method: string,
  headers: Record<string, string>,
  timeoutMs = 20000
): Promise<{ req: http.ClientRequest; res: http.IncomingMessage }> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch (err) {
      reject(err);
      return;
    }

    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;
    const finalHeaders = buildCdnHeaders(targetUrl, headers);

    const req = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers: finalHeaders,
        agent: isHttps ? httpsKeepAliveAgent : httpKeepAliveAgent,
        timeout: timeoutMs,
      },
      (res) => resolve({ req, res })
    );

    req.on('timeout', () => {
      req.destroy(new Error('上游 WebDAV/CDN 请求超时'));
    });
    req.on('error', reject);
    req.end();
  });
}

function parseRangeHeader(
  rangeHeader: string | undefined
): { start: number; end: number | null } | null {
  if (!rangeHeader) return null;
  const m = rangeHeader.match(/^bytes=(\d+)-(\d*)$/i);
  if (!m) return null;
  const start = Number(m[1]);
  const end = m[2] ? Number(m[2]) : null;
  if (!Number.isFinite(start) || start < 0) return null;
  if (end !== null && (!Number.isFinite(end) || end < start)) return null;
  return { start, end };
}

function parseContentRangeTotal(contentRange: string | undefined): number | null {
  if (!contentRange) return null;
  const m = contentRange.match(/bytes\s+\d+-\d+\/(\d+)/i);
  if (!m) return null;
  const total = Number(m[1]);
  return Number.isFinite(total) && total > 0 ? total : null;
}

/**
 * 专门针对 Alist / 个人云盘 WebDAV 的高性能鉴权隔离 + 多线程预读代理服务：
 * - 全局 HTTP/HTTPS Keep-Alive 连接池，分块拖动零重复握手
 * - 合并首次 302 探测与正文流，省掉额外 RTT
 * - 重定向到第三方网盘 CDN 时自动剥离 Authorization 并补充夸克/百度 Referer
 * - 大文件连续播放自动启用 4 路并发分片预读，大幅突破单连接限速
 */
class WebDavProxyService {
  private server: http.Server | null = null;
  private port = 0;
  private sessions = new Map<string, StreamSession>();
  private quarkHlsSessions = new Map<string, QuarkHlsSession>();
  private redirectCache = new Map<string, RedirectCacheEntry>();
  private hotRegionCache = new Map<string, HotRegionCacheEntry>();
  private warmUpInFlight = new Map<string, () => void>();
  private activeTranscodeProcs = new Map<string, ChildProcess>();

  private abortWarmUp(cacheKey: string) {
    const cancel = this.warmUpInFlight.get(cacheKey);
    if (cancel) {
      this.warmUpInFlight.delete(cacheKey);
      try {
        cancel();
      } catch {
        // ignore
      }
    }
  }

  private evictOldHotRegions() {
    if (this.hotRegionCache.size <= MAX_HOT_SESSIONS) return;
    const sorted = Array.from(this.hotRegionCache.entries()).sort(
      (a, b) => a[1].updatedAt - b[1].updatedAt
    );
    while (this.hotRegionCache.size > MAX_HOT_SESSIONS && sorted.length > 0) {
      const oldest = sorted.shift();
      if (oldest) this.hotRegionCache.delete(oldest[0]);
    }
  }

  /**
   * 尝试从首尾 2MB 热区内存缓存直接响应 Range 请求（专治 MP4 moov / MKV Cues 跳读断流）
   */
  private tryServeFromHotRegion(
    res: http.ServerResponse,
    cacheKey: string,
    method: string,
    parsedRange: { start: number; end: number | null } | null
  ): boolean {
    const entry = this.hotRegionCache.get(cacheKey);
    if (!entry || entry.totalSize <= 0 || method !== 'GET' || !parsedRange) return false;
    const reqStart = parsedRange.start;
    const reqEnd =
      parsedRange.end !== null
        ? Math.min(parsedRange.end, entry.totalSize - 1)
        : entry.totalSize - 1;
    if (reqEnd < reqStart) return false;

    // 1. 精确命中首部 2MB 热区（例如 FFmpeg 探测、浏览器首次读头或小范围 Range）
    if (entry.head && reqEnd < entry.head.length) {
      const slice = entry.head.subarray(reqStart, reqEnd + 1);
      entry.updatedAt = Date.now();
      res.writeHead(206, {
        'Accept-Ranges': 'bytes',
        'Content-Type': entry.contentType || 'video/mp4',
        'Content-Length': String(slice.length),
        'Content-Range': `bytes ${reqStart}-${reqEnd}/${entry.totalSize}`,
      });
      res.end(slice);
      return true;
    }

    // 2. 精确命中尾部热区（MP4 moov / MKV Cues 索引区）
    if (
      entry.tail &&
      entry.tailStart !== undefined &&
      reqStart >= entry.tailStart &&
      reqEnd < entry.tailStart + entry.tail.length
    ) {
      const off = reqStart - entry.tailStart;
      const slice = entry.tail.subarray(off, off + (reqEnd - reqStart + 1));
      entry.updatedAt = Date.now();
      res.writeHead(206, {
        'Accept-Ranges': 'bytes',
        'Content-Type': entry.contentType || 'video/mp4',
        'Content-Length': String(slice.length),
        'Content-Range': `bytes ${reqStart}-${reqEnd}/${entry.totalSize}`,
      });
      res.end(slice);
      return true;
    }

    return false;
  }

  /**
   * 详情页零感预热 & 下一集提前 90 秒预热：
   * 1. 预解析 302 直链并缓存 6 分钟
   * 2. 拉取前 2MB 塞进首部热区内存缓存
   * 3. 顺手跑一次 1MB 轻量 FFmpeg 音轨/章节探测并持久化到磁盘（点播放 0 等待、0 二次重载）
   */
  async warmUpStream(sourceId: string, rawUrl: string): Promise<{ ok: boolean }> {
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return { ok: false };
    const source = storeService.getSources().find((s) => s.id === sourceId);
    // 夸克网盘对并发连接限制极严，详情页不做提前拉流预热，防止与点击播放瞬间抢占唯一连接导致卡死
    if (isQuarkRelatedUrl(rawUrl) || isQuarkRelatedUrl(source?.name || '')) {
      return { ok: true };
    }
    const cacheKey = `${source?.id || ''}::${rawUrl}`;
    if (this.warmUpInFlight.has(cacheKey)) return { ok: true };

    let aborted = false;
    let activeCleanup: (() => void) | null = null;
    this.warmUpInFlight.set(cacheKey, () => {
      aborted = true;
      activeCleanup?.();
    });

    try {
      const proxyUrl = await this.createPlayableProxyUrl(sourceId, rawUrl);
      const existingHot = this.hotRegionCache.get(cacheKey);

      if (!existingHot?.head && !aborted) {
        const opened = await this.openUpstreamStream(
          rawUrl,
          source,
          'GET',
          `bytes=0-${HOT_HEAD_BYTES - 1}`,
          false
        );
        activeCleanup = () => {
          opened.res.destroy();
          opened.req.destroy();
        };
        if (aborted) {
          activeCleanup();
          return { ok: false };
        }
        const status = opened.res.statusCode || 0;
        const totalSize =
          parseContentRangeTotal(
            typeof opened.res.headers['content-range'] === 'string'
              ? opened.res.headers['content-range']
              : undefined
          ) ||
          Number(opened.res.headers['content-length'] || 0) ||
          0;
        const contentType = String(opened.res.headers['content-type'] || 'video/mp4');

        if ((status === 206 || status === 200) && totalSize > 0) {
          const headBuf = await new Promise<Buffer>((resolve) => {
            const chunks: Buffer[] = [];
            let got = 0;
            opened.res.on('data', (c: Buffer) => {
              if (aborted) {
                opened.res.destroy();
                opened.req.destroy();
                resolve(Buffer.alloc(0));
                return;
              }
              chunks.push(c);
              got += c.length;
              if (got >= HOT_HEAD_BYTES) {
                opened.res.destroy();
                opened.req.destroy();
                resolve(Buffer.concat(chunks).subarray(0, HOT_HEAD_BYTES));
              }
            });
            opened.res.on('end', () => resolve(Buffer.concat(chunks)));
            opened.res.on('error', () => resolve(Buffer.concat(chunks)));
          });

          if (!aborted && headBuf.length > 0) {
            this.hotRegionCache.set(cacheKey, {
              totalSize,
              contentType,
              head: headBuf,
              updatedAt: Date.now(),
            });
            this.evictOldHotRegions();
          }
        } else {
          opened.res.destroy();
          opened.req.destroy();
        }
      }

      // 顺手预探测音轨与章节（优先命中磁盘缓存，不重复探测）
      const stableKey = `${sourceId}::${rawUrl}`;
      if (!aborted && !ffmpegService.getCachedProbe(stableKey)) {
        await ffmpegService.probeMedia(proxyUrl, 8000, stableKey).catch(() => null);
      }

      return { ok: true };
    } catch {
      return { ok: false };
    } finally {
      this.warmUpInFlight.delete(cacheKey);
    }
  }

  // 实时网速与预读缓冲诊断统计（3 秒滑动窗口）
  private speedSamples: Array<{ ts: number; bytes: number }> = [];
  private totalBytesTransferred = 0;
  private currentMode: ProxyStreamStats['mode'] = 'idle';
  private bufferedAheadBytes = 0;
  private activeConnections = 0;

  private recordBytes(bytes: number, mode?: ProxyStreamStats['mode']) {
    if (bytes <= 0) return;
    const now = Date.now();
    this.totalBytesTransferred += bytes;
    if (mode) this.currentMode = mode;
    this.speedSamples.push({ ts: now, bytes });
    const cutoff = now - 3000;
    while (this.speedSamples.length > 0 && this.speedSamples[0].ts < cutoff) {
      this.speedSamples.shift();
    }
  }

  getStats(): ProxyStreamStats {
    const now = Date.now();
    const cutoff = now - 3000;
    while (this.speedSamples.length > 0 && this.speedSamples[0].ts < cutoff) {
      this.speedSamples.shift();
    }
    const windowBytes = this.speedSamples.reduce((acc, s) => acc + s.bytes, 0);
    const spanSec =
      this.speedSamples.length > 1
        ? Math.max(0.6, (now - this.speedSamples[0].ts) / 1000)
        : 1;
    return {
      bytesPerSec: this.speedSamples.length > 0 ? Math.round(windowBytes / spanSec) : 0,
      totalBytesTransferred: this.totalBytesTransferred,
      mode: this.activeConnections > 0 ? this.currentMode : 'idle',
      bufferedAheadBytes: Math.max(0, this.bufferedAheadBytes),
      activeConnections: this.activeConnections,
      updatedAt: now,
    };
  }

  async createQuarkHlsProxyUrl(rawHlsUrl: string, cookie: string): Promise<string> {
    const port = await this.ensureStarted();
    const token = crypto.createHash('sha1').update(`qhls::${rawHlsUrl}`).digest('hex');
    this.quarkHlsSessions.set(token, { rawUrl: rawHlsUrl, cookie, createdAt: Date.now() });
    const isM3u8 = rawHlsUrl.toLowerCase().includes('.m3u8');
    return isM3u8
      ? `http://127.0.0.1:${port}/quark-hls/${token}/index.m3u8`
      : `http://127.0.0.1:${port}/quark-hls/${token}/video.mp4`;
  }

  async ensureStarted(): Promise<number> {
    if (this.server && this.port > 0) return this.port;

    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        void this.handleRequest(req, res);
      });

      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
          this.server = server;
          resolve(this.port);
        } else {
          reject(new Error('无法启动本地 WebDAV 代理服务'));
        }
      });
    });
  }

  async publishServerStream(source:SourceConfig, rawUrl:string){
    if(!source.id.startsWith('server:') || !sameOrigin(source.url,rawUrl))throw Error('无效媒体地址');
    const port=await this.ensureStarted();
    const token=crypto.createHash('sha256').update(source.id+'::'+rawUrl).digest('hex');
    this.sessions.set(token,{sourceId:source.id,rawUrl,server:source,createdAt:Date.now()});
    return 'http://127.0.0.1:'+port+'/stream/'+token+'.mkv';
  }

  revokeServer(id:string){
    for(const [token,s] of this.sessions){
      if(s.server?.id===id){
        this.sessions.delete(token);
        this.hotRegionCache.delete(id+'::'+s.rawUrl);
        this.redirectCache.delete(id+'::'+s.rawUrl);
      }
    }
  }

  async createPlayableProxyUrl(sourceId: string, rawUrl: string): Promise<string> {
    const port = await this.ensureStarted();
    const token = crypto
      .createHash('sha1')
      .update(`${sourceId}::${rawUrl}`)
      .digest('hex');
    this.sessions.set(token, { sourceId, rawUrl, createdAt: Date.now() });

    let ext = '.mp4';
    try {
      const p = new URL(rawUrl).pathname;
      const m = p.match(/(\.[a-zA-Z0-9]{2,5})$/);
      if (m) ext = m[1].toLowerCase();
    } catch {
      // ignore
    }
    return `http://127.0.0.1:${port}/stream/${token}${ext}`;
  }

  async createTranscodeProxyUrl(
    sourceId: string,
    rawUrl: string,
    startSec = 0,
    audioIndex = 0
  ): Promise<string> {
    const port = await this.ensureStarted();
    const token = crypto
      .createHash('sha1')
      .update(`${sourceId}::${rawUrl}`)
      .digest('hex');
    this.sessions.set(token, { sourceId, rawUrl, createdAt: Date.now() });
    return `http://127.0.0.1:${port}/transcode/${token}.mp4?start=${Math.max(
      0,
      startSec
    ).toFixed(2)}&audio=${Math.max(0, audioIndex)}`;
  }

  getDirectStreamUrlForToken(sourceId: string, rawUrl: string): Promise<string> {
    return this.createPlayableProxyUrl(sourceId, rawUrl);
  }

  toCachedPosterUrl(remoteUrl?: string): string | undefined {
    if (!remoteUrl) return undefined;
    if (!/^https?:\/\//i.test(remoteUrl)) return remoteUrl;
    if (remoteUrl.startsWith('http://127.0.0.1:')) return remoteUrl;
    if (this.port <= 0) return remoteUrl;
    return `http://127.0.0.1:${this.port}/poster?url=${encodeURIComponent(remoteUrl)}`;
  }

  /**
   * 合并 302 解析与正文请求：首次请求直接携带真实 Range 访问 Alist，
   * 跟随 302 后顺手缓存最终 CDN 直链，省掉额外预探测往返
   */
  private async openUpstreamStream(
    rawUrl: string,
    source: SourceConfig | undefined,
    method: string,
    rangeHeader: string | undefined,
    forceRefresh: boolean
  ): Promise<{ req: http.ClientRequest; res: http.IncomingMessage; finalUrl: string }> {
    const cacheKey = `${source?.id || ''}::${rawUrl}`;
    const cached = !forceRefresh ? this.redirectCache.get(cacheKey) : undefined;
    const hasValidCache = Boolean(cached && cached.expiresAt > Date.now());

    const auth = makeBasicAuth(source);
    let currentUrl = hasValidCache ? cached!.finalUrl : rawUrl;
    let currentStrip = hasValidCache ? cached!.stripAuth : false;

    for (let hop = 0; hop < 6; hop += 1) {
      const headers: Record<string, string> = {};
      if (!currentStrip && source?.headers) {
        Object.assign(headers, source.headers);
      }
      if (!currentStrip && auth) {
        headers.Authorization = auth;
      }
      // 当 Alist 302 跳转到夸克 CDN 直链时，自动补充本地已登录的夸克 Cookie，避免夸克 CDN 返回 403
      if (currentStrip && !isLoopbackHost(currentUrl) && isQuarkRelatedUrl(currentUrl)) {
        const qCookie = await getSavedQuarkCookieQuiet();
        if (qCookie) {
          headers.Cookie = qCookie;
        }
      }
      if (rangeHeader) {
        headers.Range = rangeHeader;
      }

      const opened = await requestRaw(currentUrl, method, headers, 20000);
      const status = opened.res.statusCode || 0;
      const location = opened.res.headers.location;

      if (status >= 300 && status < 400 && location) {
        opened.res.destroy();
        opened.req.destroy();
        const nextUrl = new URL(location, currentUrl).toString();
        if (!sameOrigin(rawUrl, nextUrl)) {
          currentStrip = true;
        }
        currentUrl = nextUrl;
        continue;
      }

      // 缓存最终 302 目标地址 6 分钟，后续并发分片直接直连 CDN
      if (status >= 200 && status < 300) {
        this.redirectCache.set(cacheKey, {
          finalUrl: currentUrl,
          stripAuth: currentStrip,
          expiresAt: Date.now() + 6 * 60 * 1000,
        });
      }

      return { ...opened, finalUrl: currentUrl };
    }

    throw new Error('重定向次数过多');
  }

  /**
   * 拉取单个子 Range 分片到 Buffer（供多线程预读引擎并发调用）
   */
  private async fetchRangeChunk(
    rawUrl: string,
    source: SourceConfig | undefined,
    start: number,
    end: number,
    registerAbort: (abortFn: () => void) => void
  ): Promise<Buffer> {
    const rangeStr = `bytes=${start}-${end}`;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let opened = await this.openUpstreamStream(
        rawUrl,
        source,
        'GET',
        rangeStr,
        attempt > 0
      );
      const status = opened.res.statusCode || 0;
      if ((status === 401 || status === 403) && attempt === 0) {
        opened.res.destroy();
        opened.req.destroy();
        continue;
      }
      if (status !== 206 && status !== 200) {
        opened.res.destroy();
        opened.req.destroy();
        throw new Error(`分片下载失败 (HTTP ${status})`);
      }

      return await new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        registerAbort(() => {
          opened.res.destroy();
          opened.req.destroy();
        });
        opened.res.on('data', (c: Buffer) => chunks.push(c));
        opened.res.on('end', () => resolve(Buffer.concat(chunks)));
        opened.res.on('error', reject);
      });
    }
    throw new Error('分片下载重试失败');
  }

  /**
   * 4 路并发分片预读流式输出：
   * - 首片（2MB）直接透传已打开的连接，零首帧延迟
   * - 后续分片按 4MB 并行拉取 3 路（总 4 路滑动窗口），顺序写入客户端响应
   */
  private async streamWithParallelPrefetch(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    rawUrl: string,
    source: SourceConfig | undefined,
    firstOpened: { req: http.ClientRequest; res: http.IncomingMessage },
    reqStart: number,
    reqEnd: number,
    firstChunkEnd: number,
    totalSize: number
  ) {
    const contentLength = reqEnd - reqStart + 1;
    const upRes = firstOpened.res;

    res.writeHead(206, {
      'Accept-Ranges': 'bytes',
      'Content-Type': String(upRes.headers['content-type'] || 'video/mp4'),
      'Content-Length': String(contentLength),
      'Content-Range': `bytes ${reqStart}-${reqEnd}/${totalSize}`,
    });

    let aborted = false;
    const abortFns = new Set<() => void>();
    const abortAll = () => {
      if (aborted) return;
      aborted = true;
      firstOpened.res.destroy();
      firstOpened.req.destroy();
      abortFns.forEach((fn) => {
        try {
          fn();
        } catch {
          // ignore
        }
      });
      abortFns.clear();
    };

    req.on('close', abortAll);
    res.on('close', abortAll);

    // 构造后续并发分片任务队列
    const tasks: Array<{ start: number; end: number }> = [];
    let cursor = firstChunkEnd + 1;
    while (cursor <= reqEnd) {
      const end = Math.min(reqEnd, cursor + PARALLEL_CHUNK_BYTES - 1);
      tasks.push({ start: cursor, end });
      cursor = end + 1;
    }

    const inflight = new Map<number, Promise<Buffer>>();
    let nextLaunchIdx = 0;

    const launchAhead = (fromIdx: number) => {
      while (
        !aborted &&
        nextLaunchIdx < tasks.length &&
        nextLaunchIdx - fromIdx < PARALLEL_CONCURRENCY
      ) {
        const idx = nextLaunchIdx;
        nextLaunchIdx += 1;
        const { start, end } = tasks[idx];
        const p = this.fetchRangeChunk(rawUrl, source, start, end, (fn) => {
          abortFns.add(fn);
        });
        // 避免提前 reject 触发 unhandledRejection
        p.catch(() => {});
        inflight.set(idx, p);
      }
    };

    // 懒启动并发预读：等首片顺利传出超过 512KB（确认客户端是真正连续播放而非探针），再启动后续并发分片
    let lazyStarted = false;
    let firstBytesSent = 0;

    try {
      // 1. 零拷贝透传首片（已打开的连接）
      await new Promise<void>((resolve, reject) => {
        upRes.on('data', (chunk: Buffer) => {
          this.recordBytes(chunk.length, 'parallel');
          firstBytesSent += chunk.length;
          if (!lazyStarted && firstBytesSent >= LAZY_PREFETCH_TRIGGER_BYTES) {
            lazyStarted = true;
            launchAhead(0);
          }
        });
        upRes.on('error', reject);
        upRes.on('end', resolve);
        upRes.pipe(res, { end: false });
      });

      if (!aborted && !lazyStarted) {
        lazyStarted = true;
        launchAhead(0);
      }

      // 2. 顺序消费预读队列并持续保持 4 路并发窗口
      for (let i = 0; i < tasks.length; i += 1) {
        if (aborted || res.writableEnded) break;
        launchAhead(i);
        const promise = inflight.get(i);
        if (!promise) break;
        const buf = await promise;
        inflight.delete(i);
        if (aborted || res.writableEnded) break;
        this.recordBytes(buf.length, 'parallel');

        if (!res.write(buf)) {
          await new Promise<void>((resolve) => res.once('drain', resolve));
        }
      }

      if (!aborted && !res.writableEnded) {
        res.end();
      }
    } catch {
      abortAll();
      if (!res.writableEnded) res.end();
    }
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const reqUrl = req.url || '';

    // 0. TMDB 海报与剧照本地磁盘缓存端点
    if (reqUrl.startsWith('/poster?')) {
      await posterCacheService.handleHttpRequest(req, res);
      return;
    }

    // 0.5 夸克极速播放流 (m3u8 / ts / fmp4) 本地鉴权代理端点
    const qhlsMatch = reqUrl.match(/^\/quark-hls\/([a-f0-9]+)\/(.+)$/i);
    if (qhlsMatch) {
      await this.handleQuarkHlsRequest(req, res, qhlsMatch[1], qhlsMatch[2]);
      return;
    }

    // 1. FFmpeg 无损视频直通 + AAC 实时有声转码路由
    const transcodeMatch = reqUrl.match(/^\/transcode\/([a-f0-9]+)/i);
    if (transcodeMatch) {
      const token = transcodeMatch[1];
      const session = this.sessions.get(token);
      if (!session) {
        res.writeHead(404);
        res.end('Session expired');
        return;
      }

      const parsedReq = new URL(reqUrl, `http://127.0.0.1:${this.port}`);
      const startSec = Number(parsedReq.searchParams.get('start') || 0) || 0;
      const audioIndex = Number(parsedReq.searchParams.get('audio') || 0) || 0;

      // 通过本地多线程代理喂给 FFmpeg，同时享受 4 路并发提速与 302 鉴权剥离
      const localInputUrl = /^https?:\/\//i.test(session.rawUrl)
        ? `http://127.0.0.1:${this.port}/stream/${token}.mkv`
        : session.rawUrl.replace(/^file:\/\/\/?/i, '');

      const prevProc = this.activeTranscodeProcs.get(token);
      if (prevProc && !prevProc.killed) {
        try {
          prevProc.kill();
        } catch {
          // ignore
        }
      }

      const ff = ffmpegService.spawnRemuxAacStream(localInputUrl, startSec, audioIndex);
      if (!ff || !ff.stdout) {
        res.writeHead(500);
        res.end('FFmpeg unavailable');
        return;
      }
      this.activeTranscodeProcs.set(token, ff);

      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Cache-Control': 'no-cache',
      });

      const cleanup = () => {
        if (this.activeTranscodeProcs.get(token) === ff) {
          this.activeTranscodeProcs.delete(token);
        }
        try {
          if (!ff.killed) ff.kill();
        } catch {
          // ignore
        }
      };

      req.on('close', cleanup);
      res.on('close', cleanup);
      ff.stdout.pipe(res);
      ff.on('close', () => {
        if (!res.writableEnded) res.end();
      });
      return;
    }

    // 2. 原画 302 鉴权隔离 + 多线程预读直通流路由
    const match = reqUrl.match(/^\/stream\/([a-f0-9]+)/i);
    if (!match) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const token = match[1];
    const session = this.sessions.get(token);
    if (!session) {
      res.writeHead(404);
      res.end('Session expired');
      return;
    }

    const source = session.server ?? storeService.getSources().find((s) => s.id === session.sourceId);
    const method = req.method === 'HEAD' ? 'HEAD' : 'GET';
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const parsedRange = method === 'GET' ? parseRangeHeader(rangeHeader) : null;

    // 先判断缓存中是否已知最终目标仍是本机 Alist（本地代理模式）；本机 Alist 或夸克网盘均不做多路拆片，走单连接 48MB 顺序大缓存
    const cacheKey = `${source?.id || ''}::${session.rawUrl}`;
    this.abortWarmUp(cacheKey);

    // 优先检查首尾 2MB 热区内存缓存（起播读头 / MP4 moov 跳尾 / 音轨探测瞬间 0ms 返回）
    if (this.tryServeFromHotRegion(res, cacheKey, method, parsedRange)) {
      return;
    }

    const cachedRedirect = this.redirectCache.get(cacheKey);
    const knownLoopback = Boolean(
      cachedRedirect && cachedRedirect.expiresAt > Date.now() && isLoopbackHost(cachedRedirect.finalUrl)
    );
    const isQuarkStream =
      isQuarkRelatedUrl(session.rawUrl) ||
      isQuarkRelatedUrl(source?.name || '') ||
      Boolean(cachedRedirect && isQuarkRelatedUrl(cachedRedirect.finalUrl));

    const tryParallel = Boolean(
      !knownLoopback &&
        !isQuarkStream &&
        parsedRange &&
        (parsedRange.end === null || parsedRange.end - parsedRange.start >= MIN_PARALLEL_REMAINING)
    );
    const firstRangeHeader = tryParallel
      ? `bytes=${parsedRange!.start}-${
          parsedRange!.end !== null
            ? Math.min(parsedRange!.end, parsedRange!.start + FIRST_CHUNK_BYTES - 1)
            : parsedRange!.start + FIRST_CHUNK_BYTES - 1
        }`
      : rangeHeader;

    this.activeConnections += 1;
    let connClosed = false;
    const markClosed = () => {
      if (connClosed) return;
      connClosed = true;
      this.activeConnections = Math.max(0, this.activeConnections - 1);
    };
    req.on('close', markClosed);
    res.on('close', markClosed);

    try {
      let opened = await this.openUpstreamStream(
        session.rawUrl,
        source,
        method,
        firstRangeHeader,
        false
      );
      const firstStatus = opened.res.statusCode || 0;
      if (
        firstStatus === 401 ||
        firstStatus === 403 ||
        (firstRangeHeader && firstRangeHeader !== 'bytes=0-' && firstStatus === 200)
      ) {
        opened.res.destroy();
        opened.req.destroy();
        opened = await this.openUpstreamStream(
          session.rawUrl,
          source,
          method,
          firstRangeHeader,
          true
        );
      }

      const upRes = opened.res;
      const upStatus = upRes.statusCode || 200;
      const upstreamIsLoopback = isLoopbackHost(opened.finalUrl);
      const upstreamIsQuark = isQuarkStream || isQuarkRelatedUrl(opened.finalUrl);

      // 外部 302 CDN（非夸克）且支持 206：启用懒启动 3 路并发预读；夸克严格走单连接 48MB 顺序预读防风控
      if (tryParallel && !upstreamIsLoopback && !upstreamIsQuark && upStatus === 206 && parsedRange) {
        const totalSize = parseContentRangeTotal(
          typeof upRes.headers['content-range'] === 'string'
            ? upRes.headers['content-range']
            : undefined
        );
        if (totalSize && totalSize > parsedRange.start + FIRST_CHUNK_BYTES) {
          const reqEnd =
            parsedRange.end !== null ? Math.min(parsedRange.end, totalSize - 1) : totalSize - 1;
          const firstChunkEnd = Math.min(reqEnd, parsedRange.start + FIRST_CHUNK_BYTES - 1);
          if (reqEnd - parsedRange.start >= MIN_PARALLEL_REMAINING) {
            await this.streamWithParallelPrefetch(
              req,
              res,
              session.rawUrl,
              source,
              opened,
              parsedRange.start,
              reqEnd,
              firstChunkEnd,
              totalSize
            );
            return;
          }
        }
      }

      // 若是本机 Alist 本地代理流（或普通直连流），启用 48MB 内存顺序缓冲队列持续预读抗抖动
      const responseHeaders: Record<string, string> = {
        'Accept-Ranges': String(upRes.headers['accept-ranges'] || 'bytes'),
        'Content-Type': String(upRes.headers['content-type'] || 'video/mp4'),
      };
      if (upRes.headers['content-length']) {
        responseHeaders['Content-Length'] = String(upRes.headers['content-length']);
      }
      if (upRes.headers['content-range']) {
        responseHeaders['Content-Range'] = String(upRes.headers['content-range']);
      }

      res.writeHead(upStatus, responseHeaders);

      if (method === 'HEAD') {
        upRes.destroy();
        res.end();
        return;
      }

      const streamMode: ProxyStreamStats['mode'] = upstreamIsLoopback ? 'alist-ring' : 'direct';
      const totalSizeForHot =
        parseContentRangeTotal(
          typeof upRes.headers['content-range'] === 'string'
            ? upRes.headers['content-range']
            : undefined
        ) ||
        (upStatus === 200 ? Number(upRes.headers['content-length'] || 0) : 0);
      const captureHot =
        totalSizeForHot > 0 && parsedRange
          ? {
              cacheKey,
              start: parsedRange.start,
              totalSize: totalSizeForHot,
              contentType: responseHeaders['Content-Type'],
            }
          : undefined;
      await this.pipeWithMemoryReadAhead(req, res, opened, streamMode, captureHot);
    } catch {
      if (!res.headersSent) {
        res.writeHead(502);
        res.end('Upstream WebDAV error');
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      markClosed();
    }
  }

  /**
   * 方案 B：单连接 48MB 顺序内存缓冲队列（专治本机 Alist 代理流抗抖动与 Chromium 预读过小）
   * 即使浏览器暂时消费变慢，后台依然持续以满速从 Alist 预读最多 48MB 囤在内存里随时喂给播放器
   */
  private async pipeWithMemoryReadAhead(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    opened: { req: http.ClientRequest; res: http.IncomingMessage },
    mode: ProxyStreamStats['mode'],
    captureHot?: { cacheKey: string; start: number; totalSize: number; contentType: string }
  ): Promise<void> {
    const upRes = opened.res;
    const queue: Buffer[] = [];
    let queuedBytes = 0;
    let upstreamEnded = false;
    let waitingDrain = false;
    let closed = false;

    // 顺路捕获首部 2MB 或尾部 1.5MB 写入热区缓存，下次读头/跳尾零网络开销
    const hotHeadChunks: Buffer[] = [];
    let hotHeadCollected = 0;
    const shouldCapHead = Boolean(
      captureHot &&
        captureHot.start === 0 &&
        !this.hotRegionCache.get(captureHot.cacheKey)?.head
    );
    const hotTailChunks: Buffer[] = [];
    let hotTailCollected = 0;
    const shouldCapTail = Boolean(
      captureHot &&
        captureHot.totalSize > HOT_TAIL_BYTES &&
        captureHot.start >= captureHot.totalSize - HOT_TAIL_BYTES &&
        !this.hotRegionCache.get(captureHot.cacheKey)?.tail
    );

    const commitHotRegion = () => {
      if (!captureHot) return;
      const existing = this.hotRegionCache.get(captureHot.cacheKey) || {
        totalSize: captureHot.totalSize,
        contentType: captureHot.contentType,
        updatedAt: Date.now(),
      };
      let changed = false;
      if (shouldCapHead && hotHeadCollected >= Math.min(256 * 1024, captureHot.totalSize)) {
        existing.head = Buffer.concat(hotHeadChunks).subarray(0, HOT_HEAD_BYTES);
        changed = true;
      }
      if (shouldCapTail && hotTailCollected > 0 && upstreamEnded) {
        existing.tailStart = captureHot.start;
        existing.tail = Buffer.concat(hotTailChunks);
        changed = true;
      }
      if (changed) {
        existing.updatedAt = Date.now();
        this.hotRegionCache.set(captureHot.cacheKey, existing);
        this.evictOldHotRegions();
      }
    };

    const cleanup = () => {
      if (closed) return;
      closed = true;
      commitHotRegion();
      this.bufferedAheadBytes = Math.max(0, this.bufferedAheadBytes - queuedBytes);
      queue.length = 0;
      queuedBytes = 0;
      upRes.destroy();
      opened.req.destroy();
    };

    req.on('close', cleanup);
    res.on('close', cleanup);

    const flush = () => {
      if (closed || waitingDrain) return;
      while (queue.length > 0 && !closed) {
        const chunk = queue.shift()!;
        queuedBytes -= chunk.length;
        this.bufferedAheadBytes = Math.max(0, this.bufferedAheadBytes - chunk.length);
        const ok = res.write(chunk);
        if (queuedBytes < ALIST_RING_MAX_BYTES * 0.6 && upRes.isPaused()) {
          upRes.resume();
        }
        if (!ok) {
          waitingDrain = true;
          res.once('drain', () => {
            waitingDrain = false;
            flush();
          });
          return;
        }
      }
      if (upstreamEnded && !closed && !res.writableEnded) {
        res.end();
      }
    };

    await new Promise<void>((resolve) => {
      upRes.on('data', (chunk: Buffer) => {
        if (closed) return;
        this.recordBytes(chunk.length, mode);
        if (shouldCapHead && hotHeadCollected < HOT_HEAD_BYTES) {
          hotHeadChunks.push(chunk);
          hotHeadCollected += chunk.length;
        }
        if (shouldCapTail && hotTailCollected < HOT_TAIL_BYTES) {
          hotTailChunks.push(chunk);
          hotTailCollected += chunk.length;
        }
        queue.push(chunk);
        queuedBytes += chunk.length;
        this.bufferedAheadBytes += chunk.length;
        if (queuedBytes >= ALIST_RING_MAX_BYTES) {
          upRes.pause();
        }
        flush();
      });

      upRes.on('end', () => {
        upstreamEnded = true;
        commitHotRegion();
        flush();
        resolve();
      });

      upRes.on('error', () => {
        cleanup();
        if (!res.writableEnded) res.end();
        resolve();
      });

      req.on('close', () => resolve());
      res.on('close', () => resolve());
    });
  }

  /**
   * 方案 A：夸克极速播放流 (m3u8 / ts / fmp4) 本地代理处理器
   * 自动附带夸克 Cookie + Referer，并把 m3u8 内的所有分片地址改写到本地代理
   */
  private async handleQuarkHlsRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    token: string,
    subPath: string
  ) {
    const qSession = this.quarkHlsSessions.get(token);
    if (!qSession) {
      res.writeHead(404);
      res.end('Quark HLS session expired');
      return;
    }

    const parsedReq = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);
    const targetUrl = subPath.startsWith('seg')
      ? parsedReq.searchParams.get('url') || ''
      : qSession.rawUrl;

    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      res.writeHead(400);
      res.end('Invalid target URL');
      return;
    }

    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const buildHeadersForUrl = (u: string): Record<string, string> => {
      const h: Record<string, string> = {
        'Accept-Encoding': 'identity',
      };
      if (isQuarkRelatedUrl(u)) {
        h.Cookie = qSession.cookie;
        h.Referer = 'https://pan.quark.cn/';
      }
      if (rangeHeader) h.Range = rangeHeader;
      return h;
    };

    this.activeConnections += 1;
    try {
      let currentUrl = targetUrl;
      let opened = await requestRaw(currentUrl, 'GET', buildHeadersForUrl(currentUrl), 15000);
      for (let hop = 0; hop < 4; hop += 1) {
        const st = opened.res.statusCode || 0;
        const loc = opened.res.headers.location;
        if (st >= 300 && st < 400 && loc) {
          opened.res.destroy();
          opened.req.destroy();
          currentUrl = new URL(loc, currentUrl).toString();
          opened = await requestRaw(currentUrl, 'GET', buildHeadersForUrl(currentUrl), 15000);
        } else {
          break;
        }
      }

      const upRes = opened.res;
      const status = upRes.statusCode || 200;
      const contentType = String(upRes.headers['content-type'] || '');
      const isPlaylist =
        subPath.includes('.m3u8') ||
        currentUrl.toLowerCase().includes('.m3u8') ||
        contentType.toLowerCase().includes('mpegurl');

      if (isPlaylist && status >= 200 && status < 300) {
        const chunks: Buffer[] = [];
        await new Promise<void>((resolve, reject) => {
          upRes.on('data', (c: Buffer) => chunks.push(c));
          upRes.on('end', resolve);
          upRes.on('error', reject);
        });
        const rawBuf = Buffer.concat(chunks);
        let decodedBuf = rawBuf;
        const enc = String(upRes.headers['content-encoding'] || '').toLowerCase();
        try {
          if (enc.includes('gzip') || (rawBuf.length >= 2 && rawBuf[0] === 0x1f && rawBuf[1] === 0x8b)) {
            decodedBuf = zlib.gunzipSync(rawBuf);
          } else if (enc.includes('deflate')) {
            decodedBuf = zlib.inflateSync(rawBuf);
          }
        } catch {
          decodedBuf = rawBuf;
        }
        const text = decodedBuf.toString('utf-8');
        const rewritten = text
          .split(/\r?\n/)
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/gi, (_m, uri: string) => {
                try {
                  const abs = new URL(uri, currentUrl).toString();
                  return `URI="http://127.0.0.1:${this.port}/quark-hls/${token}/seg?url=${encodeURIComponent(abs)}"`;
                } catch {
                  return _m;
                }
              });
            }
            try {
              const abs = new URL(trimmed, currentUrl).toString();
              const segPath = abs.toLowerCase().includes('.m3u8') ? 'seg.m3u8' : 'seg';
              return `http://127.0.0.1:${this.port}/quark-hls/${token}/${segPath}?url=${encodeURIComponent(abs)}`;
            } catch {
              return line;
            }
          })
          .join('\n');

        res.writeHead(200, {
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.end(rewritten);
        return;
      }

      req.on('close', () => {
        upRes.destroy();
        opened.req.destroy();
      });

      const outHeaders: Record<string, string> = {
        'Content-Type': contentType || 'video/MP2T',
        'Accept-Ranges': String(upRes.headers['accept-ranges'] || 'bytes'),
      };
      if (upRes.headers['content-length']) {
        outHeaders['Content-Length'] = String(upRes.headers['content-length']);
      }
      if (upRes.headers['content-range']) {
        outHeaders['Content-Range'] = String(upRes.headers['content-range']);
      }

      res.writeHead(status, outHeaders);
      await new Promise<void>((resolve) => {
        upRes.on('data', (c: Buffer) => this.recordBytes(c.length, 'quark-hls'));
        upRes.on('end', resolve);
        upRes.on('error', () => {
          if (!res.writableEnded) res.end();
          resolve();
        });
        req.on('close', resolve);
        res.on('close', resolve);
        upRes.pipe(res);
      });
    } catch {
      if (!res.headersSent) {
        res.writeHead(502);
        res.end('Quark HLS proxy error');
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      this.activeConnections = Math.max(0, this.activeConnections - 1);
    }
  }

  /**
   * 下载 WebDAV 外挂字幕到本地缓存，自动检测编码并将 GBK/GB18030 转为 UTF-8
   * 支持 forceRefresh 清除坏缓存重新下载
   */
  async fetchAndCacheSubtitle(
    sourceId: string,
    subtitleUrl: string,
    name: string,
    ext: string,
    forceRefresh = false
  ): Promise<{
    ok: boolean;
    name: string;
    ext: string;
    content?: string;
    encoding?: string;
    cachedPath?: string;
    message?: string;
  }> {
    try {
      const cacheDir = path.join(app.getPath('userData'), 'subtitle-cache');
      fs.mkdirSync(cacheDir, { recursive: true });
      const hash = crypto
        .createHash('sha1')
        .update(`${sourceId}::${subtitleUrl}`)
        .digest('hex');
      const cachedPath = path.join(cacheDir, `${hash}.utf8.${ext || 'srt'}`);

      if (!forceRefresh && fs.existsSync(cachedPath)) {
        const cachedText = fs.readFileSync(cachedPath, 'utf-8');
        const trimmedCache = cachedText.trim();
        const looksHtml = /^<!doctype html|^<html\b/i.test(trimmedCache);
        if (trimmedCache.length > 8 && !looksHtml) {
          return {
            ok: true,
            name,
            ext,
            content: cachedText,
            encoding: 'utf-8 (cached)',
            cachedPath,
          };
        }
        try {
          fs.unlinkSync(cachedPath);
        } catch {
          // ignore
        }
      } else if (forceRefresh && fs.existsSync(cachedPath)) {
        try {
          fs.unlinkSync(cachedPath);
        } catch {
          // ignore
        }
      }

      const source = storeService.getSources().find((s) => s.id === sourceId);
      let opened = await this.openUpstreamStream(
        subtitleUrl,
        source,
        'GET',
        undefined,
        forceRefresh
      );
      let status = opened.res.statusCode || 0;
      if (status === 401 || status === 403) {
        opened.res.destroy();
        opened.req.destroy();
        opened = await this.openUpstreamStream(subtitleUrl, source, 'GET', undefined, true);
        status = opened.res.statusCode || 0;
      }
      const { res } = opened;
      if (status < 200 || status >= 300) {
        res.destroy();
        return { ok: false, name, ext, message: `下载外挂字幕失败 (HTTP ${status})` };
      }

      const rawBuffer: Buffer = await new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      });

      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      let buffer = rawBuffer;
      try {
        if (
          enc.includes('gzip') ||
          (rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b)
        ) {
          buffer = zlib.gunzipSync(rawBuffer);
        } else if (enc.includes('deflate')) {
          buffer = zlib.inflateSync(rawBuffer);
        }
      } catch {
        buffer = rawBuffer;
      }

      const { text, encoding } = decodeSubtitleBuffer(buffer);
      const trimmed = text.trim();
      if (!trimmed || /^<!doctype html|^<html\b/i.test(trimmed)) {
        return {
          ok: false,
          name,
          ext,
          message: '外挂字幕下载内容无效（可能是网盘直链过期或返回了错误页）',
        };
      }
      fs.writeFileSync(cachedPath, text, 'utf-8');

      return { ok: true, name, ext, content: text, encoding, cachedPath };
    } catch (err) {
      return {
        ok: false,
        name,
        ext,
        message: err instanceof Error ? err.message : '外挂字幕加载失败',
      };
    }
  }

  close() {
    if (this.server) {
      try {
        this.server.close();
      } catch {
        // ignore
      }
      this.server = null;
      this.port = 0;
    }
  }
}

export const webdavProxyService = new WebDavProxyService();
