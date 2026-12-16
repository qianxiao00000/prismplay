import { sourceManager, MediaCatalogItem } from './sourceManager';
import { RouteItem, SourceConfig } from './storeService';

// 纯 JS opencc-js，用于简繁体归一化模糊匹配
// eslint-disable-next-line @typescript-eslint/no-var-requires
const OpenCC = require('opencc-js');

const toSimplified: (text: string) => string = (() => {
  try {
    return OpenCC.Converter({ from: 't', to: 'cn' });
  } catch {
    return (t: string) => t;
  }
})();

export interface AggregatedMediaItem {
  mediaKey: string;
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
  detailUrl?: string;
  fallbackToWebView?: boolean;
  sourceId: string;
  sourceName: string;
  vodId: string;
  sourceNames: string[];
  routes: RouteItem[];
}

export interface AggregatedSearchResult {
  items: AggregatedMediaItem[];
  failedSources: Array<{ id: string; name: string; reason: string }>;
  totalSources: number;
}

export function normalizeTitleKey(title: string): string {
  return toSimplified(title || '')
    .toLowerCase()
    .replace(/[\s\-_·:：,，.。!！?？()（）【】[\]《》'"]+/g, '')
    .trim();
}

async function runWithConcurrency<T, R>(
  list: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(list.length);
  let cursor = 0;

  async function next() {
    while (cursor < list.length) {
      const idx = cursor++;
      results[idx] = await worker(list[idx]);
    }
  }

  const runners = Array.from({ length: Math.min(limit, list.length) }, () => next());
  await Promise.all(runners);
  return results;
}

export async function aggregateSearch(
  sources: SourceConfig[],
  keyword: string,
  filterSourceIds?: string[]
): Promise<AggregatedSearchResult> {
  const activeSources = sources.filter(
    (s) => s.enabled && (!filterSourceIds || filterSourceIds.length === 0 || filterSourceIds.includes(s.id))
  );

  if (activeSources.length === 0) {
    return { items: [], failedSources: [], totalSources: 0 };
  }

  const simpKeyword = normalizeTitleKey(keyword);
  const failedSources: Array<{ id: string; name: string; reason: string }> = [];

  // 严格限制最大并发 5、单源超时 4000ms
  const settled = await runWithConcurrency(activeSources, 5, async (source) => {
    try {
      const rawItems = await sourceManager.searchSource(source, keyword.trim(), 4000);
      // 对 M3U / WebDAV 或未配置搜索模板的自定义源执行简繁模糊过滤
      const needsLocalFilter =
        source.type === 'm3u' ||
        source.type === 'webdav' ||
        (source.type === 'custom_web' && !source.searchUrlTemplate?.trim());
      const filtered = needsLocalFilter
        ? rawItems.filter((item) => normalizeTitleKey(item.title).includes(simpKeyword))
        : rawItems;
      return { ok: true as const, source, items: filtered };
    } catch (err) {
      failedSources.push({
        id: source.id,
        name: source.name,
        reason: err instanceof Error ? err.message : '请求超时',
      });
      return { ok: false as const, source, items: [] as MediaCatalogItem[] };
    }
  });

  // 按归一化片名合并不同源的搜索结果
  const mergedMap = new Map<string, AggregatedMediaItem>();

  for (const res of settled) {
    if (!res.ok) continue;
    for (const item of res.items) {
      const key = normalizeTitleKey(item.title);
      if (!key) continue;

      const existing = mergedMap.get(key);
      if (!existing) {
        mergedMap.set(key, {
          mediaKey: key,
          title: item.title,
          poster: item.poster,
          year: item.year,
          type: item.type,
          area: item.area,
          remark: item.remark,
          quality: item.quality,
          overview: item.overview,
          actors: item.actors,
          director: item.director,
          detailUrl: item.detailUrl,
          fallbackToWebView: item.fallbackToWebView,
          sourceId: item.sourceId,
          sourceName: item.sourceName,
          vodId: item.vodId,
          sourceNames: [item.sourceName],
          routes: [...item.routes],
        });
      } else {
        if (!existing.poster && item.poster) existing.poster = item.poster;
        if (!existing.overview && item.overview) existing.overview = item.overview;
        if (!existing.year && item.year) existing.year = item.year;
        if (!existing.actors && item.actors) existing.actors = item.actors;
        if (!existing.director && item.director) existing.director = item.director;
        if (!existing.detailUrl && item.detailUrl) existing.detailUrl = item.detailUrl;
        if (existing.routes.length > 0 || item.routes.length > 0) {
          existing.fallbackToWebView = false;
        }
        if (!existing.sourceNames.includes(item.sourceName)) {
          existing.sourceNames.push(item.sourceName);
        }
        // 合并不同片源线路
        existing.routes.push(...item.routes);
      }
    }
  }

  // 相关性排序：完全匹配 > 前缀匹配 > 线路更多
  const items = Array.from(mergedMap.values()).sort((a, b) => {
    const aExact = a.mediaKey === simpKeyword ? 2 : a.mediaKey.startsWith(simpKeyword) ? 1 : 0;
    const bExact = b.mediaKey === simpKeyword ? 2 : b.mediaKey.startsWith(simpKeyword) ? 1 : 0;
    if (bExact !== aExact) return bExact - aExact;
    return b.routes.length - a.routes.length;
  });

  return {
    items,
    failedSources,
    totalSources: activeSources.length,
  };
}

export async function fetchHomeCatalog(
  sources: SourceConfig[]
): Promise<{ items: AggregatedMediaItem[]; failedCount: number }> {
  // 角色为「仅参与搜索」的源不在首页拉取主站展示内容
  const enabled = sources.filter((s) => s.enabled && s.role !== 'search_only');
  if (enabled.length === 0) return { items: [], failedCount: 0 };

  let failedCount = 0;
  const settled = await runWithConcurrency(enabled, 5, async (source) => {
    try {
      return await sourceManager.fetchLatest(source, 1, 4500);
    } catch {
      failedCount += 1;
      return [] as MediaCatalogItem[];
    }
  });

  const mergedMap = new Map<string, AggregatedMediaItem>();
  for (const list of settled) {
    for (const item of list) {
      const key = normalizeTitleKey(item.title);
      if (!key) continue;
      const existing = mergedMap.get(key);
      if (!existing) {
        mergedMap.set(key, {
          mediaKey: key,
          title: item.title,
          poster: item.poster,
          year: item.year,
          type: item.type,
          area: item.area,
          remark: item.remark,
          quality: item.quality,
          overview: item.overview,
          actors: item.actors,
          director: item.director,
          detailUrl: item.detailUrl,
          fallbackToWebView: item.fallbackToWebView,
          sourceId: item.sourceId,
          sourceName: item.sourceName,
          vodId: item.vodId,
          sourceNames: [item.sourceName],
          routes: [...item.routes],
        });
      } else {
        if (!existing.poster && item.poster) existing.poster = item.poster;
        if (!existing.detailUrl && item.detailUrl) existing.detailUrl = item.detailUrl;
        if (existing.routes.length > 0 || item.routes.length > 0) {
          existing.fallbackToWebView = false;
        }
        if (!existing.sourceNames.includes(item.sourceName)) {
          existing.sourceNames.push(item.sourceName);
        }
        existing.routes.push(...item.routes);
      }
    }
  }

  return {
    items: Array.from(mergedMap.values()).slice(0, 60),
    failedCount,
  };
}
