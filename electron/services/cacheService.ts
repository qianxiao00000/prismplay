import { BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';
import { storeService } from './storeService';
import { fetchWithTimeout } from './sourceManager';

export interface CachedMediaItem {
  id: string;
  title: string;
  episodeTitle: string;
  sourceUrl: string;
  filePath: string;
  sizeBytes: number;
  status: 'downloading' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  createdAt: number;
  error?: string;
}

class CacheService {
  private tasks = new Map<string, { item: CachedMediaItem; controller: AbortController }>();

  private getCacheDir(): string {
    const settings = storeService.getSettings();
    const dir = settings.cacheDir || storeService.getDefaultCacheDir();
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private getIndexFile(): string {
    return path.join(this.getCacheDir(), 'cache-index.json');
  }

  private readIndex(): CachedMediaItem[] {
    const indexPath = this.getIndexFile();
    if (!fs.existsSync(indexPath)) return [];
    try {
      const raw = fs.readFileSync(indexPath, 'utf-8');
      const parsed = JSON.parse(raw) as CachedMediaItem[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeIndex(items: CachedMediaItem[]) {
    const indexPath = this.getIndexFile();
    fs.writeFileSync(indexPath, JSON.stringify(items, null, 2), 'utf-8');
  }

  private emitProgress(win: BrowserWindow | null, item: CachedMediaItem) {
    if (win && !win.isDestroyed()) {
      win.webContents.send('cache:progress', item);
    }
  }

  list(): { items: CachedMediaItem[]; totalBytes: number; maxBytes: number; cacheDir: string } {
    const dir = this.getCacheDir();
    const stored = this.readIndex().filter(
      (item) => item.status !== 'completed' || fs.existsSync(item.filePath)
    );
    const mergedMap = new Map<string, CachedMediaItem>();
    stored.forEach((item) => mergedMap.set(item.id, item));
    this.tasks.forEach(({ item }) => mergedMap.set(item.id, item));

    const items = Array.from(mergedMap.values()).sort((a, b) => b.createdAt - a.createdAt);
    const totalBytes = items.reduce((acc, i) => acc + (i.sizeBytes || 0), 0);
    const maxBytes = (storeService.getSettings().maxCacheSizeGB || 10) * 1024 * 1024 * 1024;
    return { items, totalBytes, maxBytes, cacheDir: dir };
  }

  private enforceQuota() {
    const { items, maxBytes } = this.list();
    let completed = items
      .filter((i) => i.status === 'completed')
      .sort((a, b) => a.createdAt - b.createdAt);
    let total = completed.reduce((acc, i) => acc + i.sizeBytes, 0);

    while (total > maxBytes && completed.length > 0) {
      const oldest = completed.shift();
      if (!oldest) break;
      try {
        if (fs.existsSync(oldest.filePath)) fs.unlinkSync(oldest.filePath);
      } catch {
        // ignore
      }
      total -= oldest.sizeBytes;
      const idx = this.readIndex().filter((i) => i.id !== oldest.id);
      this.writeIndex(idx);
    }
  }

  async startDownload(
    win: BrowserWindow | null,
    payload: { title: string; episodeTitle: string; url: string }
  ): Promise<CachedMediaItem> {
    const dir = this.getCacheDir();
    const id = `cache_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const safeName = `${payload.title}_${payload.episodeTitle}`
      .replace(/[\\/:*?"<>|]/g, '_')
      .slice(0, 80);
    const isM3u8 = payload.url.toLowerCase().includes('.m3u8');
    const ext = isM3u8 ? '.ts' : '.mp4';
    const filePath = path.join(dir, `${safeName}_${Date.now()}${ext}`);

    const item: CachedMediaItem = {
      id,
      title: payload.title,
      episodeTitle: payload.episodeTitle,
      sourceUrl: payload.url,
      filePath,
      sizeBytes: 0,
      status: 'downloading',
      progress: 0,
      createdAt: Date.now(),
    };

    const controller = new AbortController();
    this.tasks.set(id, { item, controller });
    this.emitProgress(win, item);

    // 后台异步下载
    void this.runDownload(win, item, controller, isM3u8);
    return item;
  }

  private async runDownload(
    win: BrowserWindow | null,
    item: CachedMediaItem,
    controller: AbortController,
    isM3u8: boolean
  ) {
    try {
      if (isM3u8) {
        await this.downloadM3u8Segments(win, item, controller);
      } else {
        await this.downloadDirectStream(win, item, controller);
      }

      if (controller.signal.aborted) {
        item.status = 'cancelled';
        try {
          if (fs.existsSync(item.filePath)) fs.unlinkSync(item.filePath);
        } catch {
          // ignore
        }
      } else {
        item.status = 'completed';
        item.progress = 100;
        const idx = [item, ...this.readIndex().filter((i) => i.id !== item.id)];
        this.writeIndex(idx);
        this.enforceQuota();
      }
    } catch (err) {
      item.status = controller.signal.aborted ? 'cancelled' : 'failed';
      item.error = err instanceof Error ? err.message : '缓存下载失败';
      try {
        if (fs.existsSync(item.filePath)) fs.unlinkSync(item.filePath);
      } catch {
        // ignore
      }
    } finally {
      this.tasks.delete(item.id);
      this.emitProgress(win, item);
    }
  }

  private async downloadDirectStream(
    win: BrowserWindow | null,
    item: CachedMediaItem,
    controller: AbortController
  ) {
    const res = await fetch(item.sourceUrl, { signal: controller.signal });
    if (!res.ok || !res.body) {
      throw new Error(`视频流响应异常 (${res.status})`);
    }
    const contentLength = Number(res.headers.get('content-length') || 0);
    const outStream = fs.createWriteStream(item.filePath);
    const reader = res.body.getReader();
    let received = 0;
    let lastEmit = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          outStream.write(Buffer.from(value));
          received += value.byteLength;
          item.sizeBytes = received;
          if (contentLength > 0) {
            item.progress = Math.min(99, Math.round((received / contentLength) * 100));
          }
          const now = Date.now();
          if (now - lastEmit > 400) {
            lastEmit = now;
            this.emitProgress(win, { ...item });
          }
        }
      }
    } finally {
      outStream.end();
    }
  }

  private async downloadM3u8Segments(
    win: BrowserWindow | null,
    item: CachedMediaItem,
    controller: AbortController
  ) {
    let targetPlaylistUrl = item.sourceUrl;
    const firstRes = await fetchWithTimeout(targetPlaylistUrl, { signal: controller.signal }, 10000);
    if (!firstRes.ok) throw new Error(`拉取 M3U8 列表失败 (${firstRes.status})`);
    let playlistText = await firstRes.text();

    // 若是主播放列表，自动取最高带宽子列表
    if (playlistText.includes('#EXT-X-STREAM-INF')) {
      const lines = playlistText.split(/\r?\n/).map((l) => l.trim());
      const subLine = lines.find((l) => l && !l.startsWith('#'));
      if (subLine) {
        targetPlaylistUrl = new URL(subLine, targetPlaylistUrl).toString();
        const subRes = await fetchWithTimeout(targetPlaylistUrl, { signal: controller.signal }, 10000);
        if (!subRes.ok) throw new Error(`拉取子 M3U8 失败 (${subRes.status})`);
        playlistText = await subRes.text();
      }
    }

    const segmentUrls = playlistText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .map((seg) => new URL(seg, targetPlaylistUrl).toString());

    if (segmentUrls.length === 0) {
      throw new Error('未在 M3U8 中解析到可下载的视频分片');
    }

    const outStream = fs.createWriteStream(item.filePath);
    try {
      for (let i = 0; i < segmentUrls.length; i += 1) {
        if (controller.signal.aborted) break;
        const segRes = await fetch(segmentUrls[i], { signal: controller.signal });
        if (!segRes.ok) continue;
        const buf = Buffer.from(await segRes.arrayBuffer());
        outStream.write(buf);
        item.sizeBytes += buf.byteLength;
        item.progress = Math.min(99, Math.round(((i + 1) / segmentUrls.length) * 100));
        if (i % 3 === 0 || i === segmentUrls.length - 1) {
          this.emitProgress(win, { ...item });
        }
      }
    } finally {
      outStream.end();
    }
  }

  cancel(id: string): boolean {
    const task = this.tasks.get(id);
    if (!task) return false;
    task.controller.abort();
    return true;
  }

  remove(id: string): boolean {
    this.cancel(id);
    const list = this.readIndex();
    const target = list.find((i) => i.id === id);
    if (target && fs.existsSync(target.filePath)) {
      try {
        fs.unlinkSync(target.filePath);
      } catch {
        // ignore
      }
    }
    this.writeIndex(list.filter((i) => i.id !== id));
    return true;
  }

  clearAll(): boolean {
    this.tasks.forEach(({ controller }) => controller.abort());
    this.tasks.clear();
    const list = this.readIndex();
    for (const item of list) {
      try {
        if (fs.existsSync(item.filePath)) fs.unlinkSync(item.filePath);
      } catch {
        // ignore
      }
    }
    this.writeIndex([]);
    return true;
  }
}

export const cacheService = new CacheService();
