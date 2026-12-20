import { app } from 'electron';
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

interface StreamSession {
  sourceId: string;
  rawUrl: string;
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

// 多线程分片预读参数：懒启动 3 路并发 × 2MB 分片，避免探针阶段误发大请求触发夸克限流
const PARALLEL_CONCURRENCY = 3;
const FIRST_CHUNK_BYTES = 2 * 1024 * 1024;
const PARALLEL_CHUNK_BYTES = 2 * 1024 * 1024;
const MIN_PARALLEL_REMAINING = 6 * 1024 * 1024;
const LAZY_PREFETCH_TRIGGER_BYTES = 512 * 1024;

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
  private redirectCache = new Map<string, RedirectCacheEntry>();
  private activeTranscodeProcs = new Map<string, ChildProcess>();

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

    const source = storeService.getSources().find((s) => s.id === session.sourceId);
    const method = req.method === 'HEAD' ? 'HEAD' : 'GET';
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const parsedRange = method === 'GET' ? parseRangeHeader(rangeHeader) : null;

    // 如果是开放式大范围 Range 请求（如 bytes=0- 或 bytes=xxx-），先向首片请求 2MB 拿 totalSize，再开启 4 路并发预读
    const tryParallel = Boolean(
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

      // 满足多线程分片预读条件：上游返回 206 且给出精确总大小
      if (tryParallel && upStatus === 206 && parsedRange) {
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

      // 普通小 Range / HEAD / 非 206 响应直接零拷贝透传
      req.on('close', () => {
        upRes.destroy();
        opened.req.destroy();
      });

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

      upRes.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      upRes.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.writeHead(502);
        res.end('Upstream WebDAV error');
      } else if (!res.writableEnded) {
        res.end();
      }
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
