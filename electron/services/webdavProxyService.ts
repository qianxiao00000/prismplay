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
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 PrismPlay/1.2';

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
 * 使用 Node 原生 http/https 发起单跳请求（不自动跟随重定向，天然绕过代理拦截 127.0.0.1）
 */
function requestRaw(
  targetUrl: string,
  method: string,
  headers: Record<string, string>,
  timeoutMs = 15000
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
    const req = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers,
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

/**
 * 专门解决 Alist / 个人云盘 WebDAV 302 重定向的鉴权隔离代理服务：
 * - 使用 Node 原生 http/https 直连，绕过系统代理对 127.0.0.1 的干扰
 * - 首次请求携带 WebDAV Basic Auth 向 Alist 换取 302 Location 直链
 * - 重定向到第三方网盘 CDN 域名时严格剥离 Authorization 头，防止网盘 CDN 返回 400/403
 * - 完整透传 Range 请求头，支持 4K 原画满速拖动播放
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

  /**
   * 将远程 TMDB 海报/剧照地址包装为本地磁盘缓存代理地址，断网/关代理也能秒加载
   */
  toCachedPosterUrl(remoteUrl?: string): string | undefined {
    if (!remoteUrl) return undefined;
    if (!/^https?:\/\//i.test(remoteUrl)) return remoteUrl;
    if (remoteUrl.startsWith('http://127.0.0.1:')) return remoteUrl;
    if (this.port <= 0) return remoteUrl;
    return `http://127.0.0.1:${this.port}/poster?url=${encodeURIComponent(remoteUrl)}`;
  }

  private async resolveTargetUrl(
    rawUrl: string,
    source?: SourceConfig,
    forceRefresh = false
  ): Promise<{ targetUrl: string; stripAuth: boolean }> {
    const cacheKey = `${source?.id || ''}::${rawUrl}`;
    const cached = this.redirectCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      return { targetUrl: cached.finalUrl, stripAuth: cached.stripAuth };
    }

    const auth = makeBasicAuth(source);
    let currentUrl = rawUrl;
    let stripAuth = false;

    for (let hop = 0; hop < 5; hop += 1) {
      const headers: Record<string, string> = {
        'User-Agent': DEFAULT_UA,
        Range: 'bytes=0-0',
        ...(source?.headers || {}),
      };
      if (!stripAuth && auth) {
        headers.Authorization = auth;
      }

      const { req, res } = await requestRaw(currentUrl, 'GET', headers, 12000);
      const status = res.statusCode || 0;
      const location = res.headers.location;
      // 探测请求读完响应头立刻释放连接
      res.destroy();
      req.destroy();

      if (status >= 300 && status < 400 && location) {
        const nextUrl = new URL(location, currentUrl).toString();
        if (!sameOrigin(rawUrl, nextUrl)) {
          stripAuth = true;
        }
        currentUrl = nextUrl;
        continue;
      }

      break;
    }

    this.redirectCache.set(cacheKey, {
      finalUrl: currentUrl,
      stripAuth,
      expiresAt: Date.now() + 4 * 60 * 1000,
    });

    return { targetUrl: currentUrl, stripAuth };
  }

  private async openUpstreamStream(
    rawUrl: string,
    source: SourceConfig | undefined,
    method: string,
    rangeHeader: string | undefined,
    forceRefresh: boolean
  ): Promise<{ req: http.ClientRequest; res: http.IncomingMessage }> {
    const { targetUrl, stripAuth } = await this.resolveTargetUrl(rawUrl, source, forceRefresh);
    const auth = makeBasicAuth(source);

    let currentUrl = targetUrl;
    let currentStrip = stripAuth;

    for (let hop = 0; hop < 4; hop += 1) {
      const headers: Record<string, string> = {
        'User-Agent': DEFAULT_UA,
      };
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

      return opened;
    }

    throw new Error('重定向次数过多');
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

    // 1. FFmpeg 无损视频直通 + AAC 实时有声转码路由（支持 start 秒拖动与 audio 音轨切换）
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

      // 把本地直通代理地址喂给 ffmpeg，既享 302 剥离 Auth，又不暴露密码
      const localInputUrl = /^https?:\/\//i.test(session.rawUrl)
        ? `http://127.0.0.1:${this.port}/stream/${token}.mkv`
        : session.rawUrl.replace(/^file:\/\/\/?/i, '');

      // 先立刻终止同一影片的旧 FFmpeg 进程，把网盘带宽 100% 让给新的拖动位置，防止并发限速或回弹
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

    // 2. 原画 302 鉴权隔离直通流路由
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

    try {
      let opened = await this.openUpstreamStream(session.rawUrl, source, method, rangeHeader, false);
      const firstStatus = opened.res.statusCode || 0;
      // 若直链过期 (401/403) 或带 Range 拖动时上游意外返回 200（会导致浏览器退回开头），强制刷新 302 重试一次
      if (
        firstStatus === 401 ||
        firstStatus === 403 ||
        (rangeHeader && rangeHeader !== 'bytes=0-' && firstStatus === 200)
      ) {
        opened.res.destroy();
        opened.req.destroy();
        opened = await this.openUpstreamStream(session.rawUrl, source, method, rangeHeader, true);
      }

      const upRes = opened.res;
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

      res.writeHead(upRes.statusCode || 200, responseHeaders);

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
   */
  async fetchAndCacheSubtitle(
    sourceId: string,
    subtitleUrl: string,
    name: string,
    ext: string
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

      if (fs.existsSync(cachedPath)) {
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
      }

      const source = storeService.getSources().find((s) => s.id === sourceId);
      let opened = await this.openUpstreamStream(subtitleUrl, source, 'GET', undefined, false);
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
        if (enc.includes('gzip') || (rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b)) {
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
