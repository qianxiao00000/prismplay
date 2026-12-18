import { app, net } from 'electron';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';

/**
 * TMDB 海报与剧照本地磁盘缓存服务：
 * - 通过本地 HTTP 代理端点 /poster?url=... 提供服务
 * - 命中磁盘缓存直接秒出图（断网或关闭代理也不裂图）
 * - 未命中时使用 Electron net.fetch（自动继承本机代理）下载并写入缓存
 */
class PosterCacheService {
  private inflight = new Map<string, Promise<string | null>>();

  getCacheDir(): string {
    const dir = path.join(app.getPath('userData'), 'poster-cache');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  private getFilePath(url: string): string {
    const hash = crypto.createHash('sha1').update(url).digest('hex');
    const cleanPath = url.split('?')[0].toLowerCase();
    const ext = cleanPath.endsWith('.png')
      ? '.png'
      : cleanPath.endsWith('.webp')
      ? '.webp'
      : '.jpg';
    return path.join(this.getCacheDir(), `${hash}${ext}`);
  }

  private getMimeType(filePath: string): string {
    if (filePath.endsWith('.png')) return 'image/png';
    if (filePath.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  }

  async ensureCached(remoteUrl: string): Promise<string | null> {
    if (!remoteUrl || !/^https?:\/\//i.test(remoteUrl)) return null;
    const filePath = this.getFilePath(remoteUrl);
    if (fs.existsSync(filePath)) {
      try {
        const stat = fs.statSync(filePath);
        if (stat.size > 256) return filePath;
      } catch {
        // ignore
      }
    }

    const pending = this.inflight.get(remoteUrl);
    if (pending) return pending;

    const task = (async (): Promise<string | null> => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
          const res = await net.fetch(remoteUrl, {
            headers: {
              'User-Agent': 'PrismPlay/1.4',
              Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            },
            signal: controller.signal,
          });
          if (!res.ok) return null;
          const arrayBuf = await res.arrayBuffer();
          const buf = Buffer.from(arrayBuf);
          if (buf.length < 256) return null;
          const tmpPath = `${filePath}.tmp`;
          fs.writeFileSync(tmpPath, buf);
          fs.renameSync(tmpPath, filePath);
          return filePath;
        } finally {
          clearTimeout(timer);
        }
      } catch {
        return null;
      } finally {
        this.inflight.delete(remoteUrl);
      }
    })();

    this.inflight.set(remoteUrl, task);
    return task;
  }

  async handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      const targetUrl = parsed.searchParams.get('url') || '';
      if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
        res.writeHead(400);
        res.end('Invalid url');
        return;
      }

      const cachedPath = await this.ensureCached(targetUrl);
      if (!cachedPath || !fs.existsSync(cachedPath)) {
        res.writeHead(404);
        res.end('Image unavailable');
        return;
      }

      const stat = fs.statSync(cachedPath);
      res.writeHead(200, {
        'Content-Type': this.getMimeType(cachedPath),
        'Content-Length': String(stat.size),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
      });
      fs.createReadStream(cachedPath).pipe(res);
    } catch {
      if (!res.headersSent) {
        res.writeHead(500);
      }
      res.end();
    }
  }
}

export const posterCacheService = new PosterCacheService();
