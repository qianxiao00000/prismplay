import { SourceConfig } from './storeService';
import { listWebDavDirectory } from './webdavScanner';

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 PrismPlay/1.5';

export async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 6000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      'User-Agent': DEFAULT_UA,
      ...(options.headers as Record<string, string> | undefined),
    };
    return await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

class SourceManager {
  async testSource(
    source: SourceConfig
  ): Promise<{ ok: boolean; latencyMs: number; count: number; message: string }> {
    const start = performance.now();
    try {
      if (source.type === 'webdav') {
        const firstRoot = source.scanRoots?.[0];
        const entries = await listWebDavDirectory(source, firstRoot, 15000);
        const dirs = entries.filter((e) => e.isDir).length;
        const videos = entries.filter((e) => e.isVideo).length;
        const latencyMs = Math.round(performance.now() - start);
        return {
          ok: true,
          latencyMs,
          count: entries.length,
          message: `WebDAV 连接成功：发现 ${dirs} 个文件夹、${videos} 个视频`,
        };
      }

      const res = await fetchWithTimeout(source.url, { headers: source.headers }, 6000);
      const latencyMs = Math.round(performance.now() - start);
      if (!res.ok) {
        return {
          ok: false,
          latencyMs,
          count: 0,
          message: `HTTP ${res.status}`,
        };
      }
      return {
        ok: true,
        latencyMs,
        count: 1,
        message: '连接测试通过',
      };
    } catch (err) {
      const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
      const detail =
        cause?.code || cause?.message || (err instanceof Error ? err.message : '片源连接失败');
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        count: 0,
        message: detail,
      };
    }
  }

  /**
   * 后台静默预加载下一集 m3u8 首个分片或视频文件前 256KB，减少切集首帧耗时
   */
  async preloadNextEpisodeSegment(streamUrl: string): Promise<{ ok: boolean }> {
    try {
      if (!streamUrl || !/^https?:\/\//i.test(streamUrl)) return { ok: false };
      const res = await fetchWithTimeout(streamUrl, {}, 5000);
      if (!res.ok) return { ok: false };

      if (streamUrl.toLowerCase().includes('.m3u8')) {
        const text = await res.text();
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('#'));

        const firstEntry = lines[0];
        if (!firstEntry) return { ok: true };

        const resolvedFirst = new URL(firstEntry, streamUrl).toString();
        if (resolvedFirst.toLowerCase().includes('.m3u8')) {
          const subRes = await fetchWithTimeout(resolvedFirst, {}, 5000);
          if (subRes.ok) {
            const subText = await subRes.text();
            const segLine = subText
              .split(/\r?\n/)
              .map((l) => l.trim())
              .find((l) => l && !l.startsWith('#'));
            if (segLine) {
              const segUrl = new URL(segLine, resolvedFirst).toString();
              await fetchWithTimeout(segUrl, { headers: { Range: 'bytes=0-262143' } }, 5000);
            }
          }
        } else {
          await fetchWithTimeout(resolvedFirst, { headers: { Range: 'bytes=0-262143' } }, 5000);
        }
      } else {
        await fetchWithTimeout(streamUrl, { headers: { Range: 'bytes=0-262143' } }, 5000);
      }

      return { ok: true };
    } catch {
      return { ok: false };
    }
  }
}

export const sourceManager = new SourceManager();
