import { app } from 'electron';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { Readable } from 'stream';
import { storeService, SourceConfig } from './storeService';
import { decodeSubtitleBuffer } from './mediaService';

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
 * 专门解决 Alist / 个人云盘 WebDAV 302 重定向的鉴权隔离代理服务：
 * - 首次请求携带 WebDAV Basic Auth 向 Alist 换取 302 Location 直链
 * - 重定向到第三方网盘 CDN 域名时严格剥离 Authorization 头，防止网盘 CDN 返回 400/403
 * - 完整透传 Range 请求头，支持 4K 原画满速拖动播放
 */
class WebDavProxyService {
  private server: http.Server | null = null;
  private port = 0;
  private sessions = new Map<string, StreamSession>();
  private redirectCache = new Map<string, RedirectCacheEntry>();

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
    // 保留原始扩展名在路径末尾，便于播放器准确识别容器类型（如 .mp4/.mkv/.m3u8）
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

  /**
   * 首次携带 Basic Auth 请求 WebDAV，手动捕获 302 跳转并判断是否跨域名需剥离 Auth
   */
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

    // 最多追踪 5 跳重定向；一旦离开原 WebDAV 域名，后续所有请求彻底剥离 Basic Auth
    for (let hop = 0; hop < 5; hop += 1) {
      const headers: Record<string, string> = {
        'User-Agent': DEFAULT_UA,
        ...(source?.headers || {}),
      };
      if (!stripAuth && auth) {
        headers.Authorization = auth;
      }

      const probe = await fetch(currentUrl, {
        method: 'GET',
        headers: { ...headers, Range: 'bytes=0-0' },
        redirect: 'manual',
      });

      try {
        await probe.body?.cancel();
      } catch {
        // ignore
      }

      if (probe.status >= 300 && probe.status < 400) {
        const location = probe.headers.get('location');
        if (!location) break;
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
    const auth = makeBasicAuth(source);
    const controller = new AbortController();
    req.on('close', () => controller.abort());

    const performUpstream = async (forceRefresh: boolean) => {
      const { targetUrl, stripAuth } = await this.resolveTargetUrl(
        session.rawUrl,
        source,
        forceRefresh
      );

      const headers: Record<string, string> = {
        'User-Agent': DEFAULT_UA,
      };
      if (!stripAuth && source?.headers) {
        Object.assign(headers, source.headers);
      }
      if (!stripAuth && auth) {
        headers.Authorization = auth;
      }
      if (req.headers.range) {
        headers.Range = req.headers.range;
      }

      return fetch(targetUrl, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers,
        redirect: 'follow',
        signal: controller.signal,
      });
    };

    try {
      let upstream = await performUpstream(false);
      // 若网盘直链过期（401/403），强制刷新 302 链路再试一次
      if ((upstream.status === 401 || upstream.status === 403) && !controller.signal.aborted) {
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
        upstream = await performUpstream(true);
      }

      const responseHeaders: Record<string, string> = {
        'Accept-Ranges': upstream.headers.get('accept-ranges') || 'bytes',
        'Content-Type': upstream.headers.get('content-type') || 'video/mp4',
      };
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength) responseHeaders['Content-Length'] = contentLength;
      if (contentRange) responseHeaders['Content-Range'] = contentRange;

      res.writeHead(upstream.status, responseHeaders);

      if (req.method === 'HEAD' || !upstream.body) {
        res.end();
        return;
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const nodeStream = Readable.fromWeb(upstream.body as any);
      nodeStream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      nodeStream.pipe(res);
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
  ): Promise<{ ok: boolean; name: string; ext: string; content?: string; encoding?: string; message?: string }> {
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
        return { ok: true, name, ext, content: cachedText, encoding: 'utf-8 (cached)' };
      }

      const source = storeService.getSources().find((s) => s.id === sourceId);
      const { targetUrl, stripAuth } = await this.resolveTargetUrl(subtitleUrl, source, false);
      const auth = makeBasicAuth(source);
      const headers: Record<string, string> = { 'User-Agent': DEFAULT_UA };
      if (!stripAuth && auth) headers.Authorization = auth;

      const res = await fetch(targetUrl, { headers, redirect: 'follow' });
      if (!res.ok) {
        return { ok: false, name, ext, message: `下载外挂字幕失败 (HTTP ${res.status})` };
      }

      const buffer = Buffer.from(await res.arrayBuffer());
      const { text, encoding } = decodeSubtitleBuffer(buffer);
      // 统一以标准 UTF-8 缓存到本地，下次秒开且彻底无乱码
      fs.writeFileSync(cachedPath, text, 'utf-8');

      return { ok: true, name, ext, content: text, encoding };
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
