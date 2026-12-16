import { EpisodeItem, RouteItem, SourceConfig } from './storeService';
import {
  buildCustomSearchUrl,
  parseCustomDetailPage,
  parseCustomListPage,
} from './customSourceParser';

export interface MediaCatalogItem {
  vodId: string;
  sourceId: string;
  sourceName: string;
  title: string;
  poster?: string;
  year?: string;
  type?: string;
  area?: string;
  remark?: string;
  quality?: string;
  overview?: string;
  actors?: string;
  director?: string;
  updatedAt?: string;
  detailUrl?: string;
  fallbackToWebView?: boolean;
  routes: RouteItem[];
}

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 PrismPlay/1.0';

const VIDEO_EXTENSIONS = ['.mp4', '.m3u8', '.webm', '.mkv', '.mov', '.ts', '.flv', '.m4v'];

export function extractEpisodeNumber(title: string): number | null {
  if (!title) return null;
  const cleaned = title.trim();

  // 常见剧集命名：第05集 / 第5话 / EP05 / E05 / S01E05 / 05
  const patterns = [
    /第\s*0*(\d{1,4})\s*[集话期章节回]/i,
    /S\d{1,2}\s*E0*(\d{1,4})/i,
    /\bE[Pp]?\.?\s*0*(\d{1,4})\b/,
    /\[0*(\d{1,4})\]/,
    /(?:^|\s|-|_)0*(\d{1,4})(?:\s|$|\.|集|话|期)/,
  ];

  for (const regex of patterns) {
    const match = cleaned.match(regex);
    if (match && match[1]) {
      const num = parseInt(match[1], 10);
      if (!Number.isNaN(num) && num > 0 && num < 5000) {
        return num;
      }
    }
  }

  return null;
}

function detectQuality(text?: string): string {
  if (!text) return '高清';
  const upper = text.toUpperCase();
  if (upper.includes('4K') || upper.includes('2160')) return '4K';
  if (upper.includes('1080') || upper.includes('蓝光') || upper.includes('BD')) return '1080P';
  if (upper.includes('720') || upper.includes('HD') || upper.includes('高清')) return '720P';
  if (upper.includes('TC') || upper.includes('TS') || upper.includes('枪版')) return 'TC';
  return '高清';
}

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

function parseVodPlayUrls(
  source: SourceConfig,
  vodId: string,
  playFromRaw?: string,
  playUrlRaw?: string
): RouteItem[] {
  if (!playUrlRaw) return [];
  const fromList = (playFromRaw || '默认线路').split('$$$');
  const urlGroupList = playUrlRaw.split('$$$');

  const routes: RouteItem[] = [];
  urlGroupList.forEach((group, groupIdx) => {
    const routeName = (fromList[groupIdx] || `线路 ${groupIdx + 1}`).trim();
    const entries = group
      .split('#')
      .map((s) => s.trim())
      .filter(Boolean);

    const episodes: EpisodeItem[] = [];
    entries.forEach((entry, idx) => {
      const parts = entry.split('$');
      const title = parts.length >= 2 ? parts[0].trim() : `第${idx + 1}集`;
      const streamUrl = (parts.length >= 2 ? parts[1] : parts[0]).trim();
      if (!streamUrl || (!streamUrl.startsWith('http://') && !streamUrl.startsWith('https://'))) {
        return;
      }
      episodes.push({
        id: `${source.id}_${vodId}_${groupIdx}_${idx}`,
        title: title || `第${idx + 1}集`,
        url: streamUrl,
        episodeNumber: extractEpisodeNumber(title) ?? idx + 1,
        index: episodes.length,
      });
    });

    if (episodes.length > 0) {
      // 优先标准流媒体直链（m3u8/mp4），给直链更高权重
      const hasDirectStream = episodes.some((ep) =>
        /\.(m3u8|mp4|webm|mkv)(\?|$)/i.test(ep.url)
      );
      routes.push({
        id: `${source.id}__${vodId}__${groupIdx}`,
        sourceId: source.id,
        sourceName: source.name,
        routeName: hasDirectStream ? routeName : `${routeName}`,
        quality: detectQuality(routeName),
        episodes,
      });
    }
  });

  // m3u8/mp4 线路排在前面
  routes.sort((a, b) => {
    const aM3u8 = a.episodes[0]?.url.toLowerCase().includes('.m3u8') ? 1 : 0;
    const bM3u8 = b.episodes[0]?.url.toLowerCase().includes('.m3u8') ? 1 : 0;
    return bM3u8 - aM3u8;
  });

  return routes;
}

function normalizeJsonVodItem(source: SourceConfig, raw: Record<string, unknown>): MediaCatalogItem | null {
  const vodId = String(raw.vod_id ?? raw.id ?? '');
  const title = String(raw.vod_name ?? raw.title ?? raw.name ?? '').trim();
  if (!title) return null;

  let routes: RouteItem[] = [];
  if (typeof raw.vod_play_url === 'string') {
    routes = parseVodPlayUrls(
      source,
      vodId || title,
      typeof raw.vod_play_from === 'string' ? raw.vod_play_from : undefined,
      raw.vod_play_url
    );
  } else if (Array.isArray(raw.routes)) {
    routes = (raw.routes as Array<Record<string, unknown>>).map((r, rIdx) => {
      const epsRaw = Array.isArray(r.episodes) ? (r.episodes as Array<Record<string, unknown>>) : [];
      return {
        id: `${source.id}__${vodId}__${rIdx}`,
        sourceId: source.id,
        sourceName: source.name,
        routeName: String(r.name ?? r.routeName ?? `线路 ${rIdx + 1}`),
        quality: detectQuality(String(r.quality ?? r.name ?? '')),
        episodes: epsRaw.map((ep, idx) => {
          const epTitle = String(ep.title ?? ep.name ?? `第${idx + 1}集`);
          return {
            id: `${source.id}_${vodId}_${rIdx}_${idx}`,
            title: epTitle,
            url: String(ep.url ?? ''),
            episodeNumber: extractEpisodeNumber(epTitle) ?? idx + 1,
            index: idx,
          };
        }),
      };
    });
  } else if (typeof raw.url === 'string' && raw.url.startsWith('http')) {
    routes = [
      {
        id: `${source.id}__${vodId}__0`,
        sourceId: source.id,
        sourceName: source.name,
        routeName: source.name,
        quality: detectQuality(String(raw.quality ?? raw.remark ?? '')),
        episodes: [
          {
            id: `${source.id}_${vodId}_0_0`,
            title: '正片',
            url: raw.url,
            episodeNumber: 1,
            index: 0,
          },
        ],
      },
    ];
  }

  const remark = String(raw.vod_remarks ?? raw.remark ?? '').trim();
  const contentHtml = String(raw.vod_content ?? raw.overview ?? raw.description ?? '');
  const cleanOverview = contentHtml.replace(/<[^>]+>/g, '').trim();

  return {
    vodId: vodId || title,
    sourceId: source.id,
    sourceName: source.name,
    title,
    poster: String(raw.vod_pic ?? raw.poster ?? raw.cover ?? '').trim() || undefined,
    year: String(raw.vod_year ?? raw.year ?? '').trim() || undefined,
    type: String(raw.type_name ?? raw.type ?? raw.category ?? '影视').trim(),
    area: String(raw.vod_area ?? raw.area ?? '').trim() || undefined,
    remark: remark || undefined,
    quality: detectQuality(`${remark} ${String(raw.vod_version ?? '')}`),
    overview: cleanOverview || undefined,
    actors: String(raw.vod_actor ?? raw.actors ?? '').trim() || undefined,
    director: String(raw.vod_director ?? raw.director ?? '').trim() || undefined,
    updatedAt: String(raw.vod_time ?? raw.updatedAt ?? '').trim() || undefined,
    routes,
  };
}

function buildApiUrl(baseUrl: string, params: Record<string, string>): string {
  const url = new URL(baseUrl);
  Object.entries(params).forEach(([k, v]) => {
    url.searchParams.set(k, v);
  });
  return url.toString();
}

export function parseM3UContent(content: string, source: SourceConfig): MediaCatalogItem[] {
  const lines = content.split(/\r?\n/);
  const items: MediaCatalogItem[] = [];
  let currentMeta: { title: string; logo?: string; group?: string } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const logoMatch = line.match(/tvg-logo="([^"]+)"/i);
      const groupMatch = line.match(/group-title="([^"]+)"/i);
      const commaIdx = line.lastIndexOf(',');
      const title = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '未命名频道';
      currentMeta = {
        title: title || '未命名频道',
        logo: logoMatch?.[1],
        group: groupMatch?.[1] || 'M3U 播放列表',
      };
    } else if (!line.startsWith('#') && /^https?:\/\//i.test(line)) {
      const title = currentMeta?.title || `频道 ${items.length + 1}`;
      const id = `m3u_${items.length}`;
      items.push({
        vodId: id,
        sourceId: source.id,
        sourceName: source.name,
        title,
        poster: currentMeta?.logo,
        type: currentMeta?.group || '直播/点播',
        quality: detectQuality(title),
        remark: currentMeta?.group,
        routes: [
          {
            id: `${source.id}__${id}__0`,
            sourceId: source.id,
            sourceName: source.name,
            routeName: source.name,
            quality: detectQuality(title),
            episodes: [
              {
                id: `${source.id}_${id}_0_0`,
                title,
                url: line,
                episodeNumber: extractEpisodeNumber(title) ?? 1,
                index: 0,
              },
            ],
          },
        ],
      });
      currentMeta = null;
    }
  }

  return items;
}

function makeBasicAuthHeader(username?: string, password?: string): string | undefined {
  if (!username && !password) return undefined;
  const token = Buffer.from(`${username || ''}:${password || ''}`, 'utf-8').toString('base64');
  return `Basic ${token}`;
}

function buildWebDavPlayableUrl(rawUrl: string, username?: string, password?: string): string {
  if (!username && !password) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    if (username) parsed.username = username;
    if (password) parsed.password = password;
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

async function fetchWebDavItems(source: SourceConfig, timeoutMs = 8000): Promise<MediaCatalogItem[]> {
  const headers: Record<string, string> = {
    Depth: '1',
    ...(source.headers || {}),
  };
  const auth = makeBasicAuthHeader(source.username, source.password);
  if (auth) headers.Authorization = auth;

  const res = await fetchWithTimeout(
    source.url,
    {
      method: 'PROPFIND',
      headers,
    },
    timeoutMs
  );

  if (!res.ok) {
    throw new Error(`WebDAV 请求失败 (${res.status})`);
  }

  const xml = await res.text();
  const baseUrl = new URL(source.url);
  const hrefMatches = Array.from(xml.matchAll(/<[^:>]*:?href[^>]*>([^<]+)<\/[^:>]*:?href>/gi));
  const items: MediaCatalogItem[] = [];
  const seen = new Set<string>();

  for (const match of hrefMatches) {
    const rawHref = match[1].trim();
    if (!rawHref) continue;

    let resolved: URL;
    try {
      resolved = new URL(rawHref, baseUrl);
    } catch {
      continue;
    }

    const decodedPath = decodeURIComponent(resolved.pathname);
    if (decodedPath.endsWith('/')) continue;

    const ext = decodedPath.slice(decodedPath.lastIndexOf('.')).toLowerCase();
    if (!VIDEO_EXTENSIONS.includes(ext)) continue;

    const fullUrl = buildWebDavPlayableUrl(resolved.toString(), source.username, source.password);
    if (seen.has(fullUrl)) continue;
    seen.add(fullUrl);

    const fileName = decodedPath.split('/').pop() || '未命名视频';
    const cleanTitle = fileName.replace(/\.[^.]+$/, '');
    const id = `dav_${items.length}`;

    items.push({
      vodId: id,
      sourceId: source.id,
      sourceName: source.name,
      title: cleanTitle,
      type: 'WebDAV',
      quality: detectQuality(cleanTitle),
      remark: ext.replace('.', '').toUpperCase(),
      routes: [
        {
          id: `${source.id}__${id}__0`,
          sourceId: source.id,
          sourceName: source.name,
          routeName: `WebDAV (${source.name})`,
          quality: detectQuality(cleanTitle),
          episodes: [
            {
              id: `${source.id}_${id}_0_0`,
              title: cleanTitle,
              url: fullUrl,
              episodeNumber: extractEpisodeNumber(cleanTitle) ?? 1,
              index: 0,
            },
          ],
        },
      ],
    });
  }

  return items;
}

class SourceManager {
  async fetchLatest(source: SourceConfig, page = 1, timeoutMs = 6000): Promise<MediaCatalogItem[]> {
    if (source.type === 'custom_web') {
      return parseCustomListPage(source, source.url, timeoutMs);
    }

    if (source.type === 'm3u') {
      const res = await fetchWithTimeout(source.url, { headers: source.headers }, timeoutMs);
      if (!res.ok) throw new Error(`M3U 请求失败 (${res.status})`);
      const text = await res.text();
      return parseM3UContent(text, source).slice(0, 80);
    }

    if (source.type === 'webdav') {
      return fetchWebDavItems(source, timeoutMs);
    }

    // 标准 JSON/REST 接口
    const url = buildApiUrl(source.url, { ac: 'detail', pg: String(page) });
    const res = await fetchWithTimeout(url, { headers: source.headers }, timeoutMs);
    if (!res.ok) throw new Error(`片源请求失败 (${res.status})`);
    const json = (await res.json()) as Record<string, unknown>;
    const list = (json.list ?? json.data ?? json.items ?? []) as Array<Record<string, unknown>>;
    if (!Array.isArray(list)) return [];

    return list
      .map((item) => normalizeJsonVodItem(source, item))
      .filter((item): item is MediaCatalogItem => Boolean(item));
  }

  async searchSource(
    source: SourceConfig,
    keyword: string,
    timeoutMs = 4000
  ): Promise<MediaCatalogItem[]> {
    if (source.type === 'custom_web') {
      const searchUrl = buildCustomSearchUrl(source, keyword, 1) || source.url;
      return parseCustomListPage(source, searchUrl, timeoutMs);
    }

    if (source.type === 'm3u') {
      const res = await fetchWithTimeout(source.url, { headers: source.headers }, timeoutMs);
      if (!res.ok) throw new Error(`M3U 搜索失败 (${res.status})`);
      const text = await res.text();
      return parseM3UContent(text, source);
    }

    if (source.type === 'webdav') {
      return fetchWebDavItems(source, timeoutMs);
    }

    const url = buildApiUrl(source.url, { ac: 'detail', wd: keyword });
    const res = await fetchWithTimeout(url, { headers: source.headers }, timeoutMs);
    if (!res.ok) throw new Error(`搜索请求失败 (${res.status})`);
    const json = (await res.json()) as Record<string, unknown>;
    const list = (json.list ?? json.data ?? json.items ?? []) as Array<Record<string, unknown>>;
    if (!Array.isArray(list)) return [];

    return list
      .map((item) => normalizeJsonVodItem(source, item))
      .filter((item): item is MediaCatalogItem => Boolean(item));
  }

  async fetchDetail(
    source: SourceConfig,
    vodId: string,
    timeoutMs = 6000
  ): Promise<MediaCatalogItem | null> {
    if (source.type === 'custom_web') {
      const targetUrl = /^https?:\/\//i.test(vodId) ? vodId : source.url;
      const parsed = await parseCustomDetailPage(source, targetUrl, timeoutMs);
      return parsed.item;
    }

    if (source.type !== 'json_api') return null;
    const url = buildApiUrl(source.url, { ac: 'detail', ids: vodId });
    const res = await fetchWithTimeout(url, { headers: source.headers }, timeoutMs);
    if (!res.ok) throw new Error(`详情请求失败 (${res.status})`);
    const json = (await res.json()) as Record<string, unknown>;
    const list = (json.list ?? json.data ?? []) as Array<Record<string, unknown>>;
    if (!Array.isArray(list) || list.length === 0) return null;
    return normalizeJsonVodItem(source, list[0]);
  }

  async testSource(source: SourceConfig): Promise<{ ok: boolean; latencyMs: number; count: number; message: string }> {
    const start = performance.now();
    try {
      const items = await this.fetchLatest(source, 1, 5000);
      const latencyMs = Math.round(performance.now() - start);
      return {
        ok: true,
        latencyMs,
        count: items.length,
        message: `连接成功，读取到 ${items.length} 条资源`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        count: 0,
        message: err instanceof Error ? err.message : '片源连接失败',
      };
    }
  }

  // 后台静默预加载下一集 m3u8 首个分片，减少切集首帧耗时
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
        // 如果是主播放列表，再深入一层找真正首个 TS/m4s 分片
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
        // MP4 预热前 256KB
        await fetchWithTimeout(streamUrl, { headers: { Range: 'bytes=0-262143' } }, 5000);
      }

      return { ok: true };
    } catch {
      return { ok: false };
    }
  }
}

export const sourceManager = new SourceManager();
