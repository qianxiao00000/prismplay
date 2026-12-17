import { HTMLElement, parse } from 'node-html-parser';
import { CustomParseRules, RouteItem, SourceConfig } from './storeService';
import { extractEpisodeNumber, fetchWithTimeout, MediaCatalogItem } from './sourceManager';
import { sendWebDavPropfind } from './webdavScanner';

export interface CustomDetailParseResult {
  item: MediaCatalogItem | null;
  detailUrl: string;
  fallbackToWebView: boolean;
  message?: string;
}

export interface SourceHealthCheckItem {
  id: string;
  name: string;
  url: string;
  ok: boolean;
  latencyMs: number;
  status?: number;
  message: string;
}

function resolveUrl(raw: string | undefined | null, baseUrl: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('javascript:') || trimmed.startsWith('#') || trimmed.startsWith('data:')) {
    return undefined;
  }
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return undefined;
  }
}

function getByDotPath(obj: unknown, pathStr?: string): unknown {
  if (!obj || !pathStr) return undefined;
  const parts = pathStr
    .split('.')
    .map((p) => p.trim())
    .filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

/**
 * 支持通用 "selector@attr" 语法（如 "img@data-src"、"a@href"）
 */
function extractByRule(node: HTMLElement, rule?: string): string {
  if (!rule || !rule.trim()) return '';
  const trimmed = rule.trim();
  const atIdx = trimmed.lastIndexOf('@');
  if (atIdx > -1) {
    const selector = trimmed.slice(0, atIdx).trim();
    const attr = trimmed.slice(atIdx + 1).trim();
    const target = selector ? node.querySelector(selector) : node;
    if (!target) return '';
    if (attr === 'text') return target.text.trim();
    return (target.getAttribute(attr) || '').trim();
  }
  const target = node.querySelector(trimmed);
  if (!target) return '';
  return target.text.trim();
}

function extractImageUrlFromEl(img: HTMLElement | null, baseUrl: string): string | undefined {
  if (!img) return undefined;
  const srcset = img.getAttribute('srcset') || img.getAttribute('data-srcset') || '';
  const firstSrcset = srcset
    .split(',')[0]
    ?.trim()
    .split(/\s+/)[0];

  const candidates = [
    img.getAttribute('data-src'),
    img.getAttribute('data-original'),
    img.getAttribute('data-lazy-src'),
    img.getAttribute('src'),
    firstSrcset,
  ];

  for (const c of candidates) {
    const resolved = resolveUrl(c, baseUrl);
    if (resolved) return resolved;
  }
  return undefined;
}

export function buildCustomSearchUrl(
  source: SourceConfig,
  keyword: string,
  page = 1
): string | null {
  const tpl = source.searchUrlTemplate?.trim();
  if (!tpl) return null;
  const encoded = encodeURIComponent(keyword.trim());
  return tpl.replace(/\{q\}/gi, encoded).replace(/\{page\}/gi, String(page));
}

function parseJsonMappedList(
  source: SourceConfig,
  rawJson: unknown,
  rules: CustomParseRules,
  baseUrl: string
): MediaCatalogItem[] {
  const listValue = rules.listSelector
    ? getByDotPath(rawJson, rules.listSelector)
    : Array.isArray(rawJson)
    ? rawJson
    : getByDotPath(rawJson, 'list') ?? getByDotPath(rawJson, 'data') ?? getByDotPath(rawJson, 'items');

  if (!Array.isArray(listValue)) return [];

  const titleKey = rules.titleSelector?.trim() || 'title';
  const coverKey = rules.coverSelector?.trim() || 'poster';
  const linkKey = rules.linkSelector?.trim() || 'url';
  const mediaKey = rules.mediaUrlField?.trim() || '';

  const items: MediaCatalogItem[] = [];
  listValue.slice(0, 80).forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const titleVal = String(
      getByDotPath(entry, titleKey) ??
        (entry as Record<string, unknown>).name ??
        (entry as Record<string, unknown>).vod_name ??
        ''
    ).trim();
    if (!titleVal) return;

    const rawCover = String(
      getByDotPath(entry, coverKey) ?? (entry as Record<string, unknown>).cover ?? ''
    ).trim();
    const rawLink = String(
      getByDotPath(entry, linkKey) ?? (entry as Record<string, unknown>).link ?? ''
    ).trim();
    const rawMedia = mediaKey ? String(getByDotPath(entry, mediaKey) ?? '').trim() : '';

    const detailUrl = resolveUrl(rawLink, baseUrl);
    const mediaUrl = resolveUrl(rawMedia, baseUrl);
    const vodId = detailUrl || mediaUrl || `custom_json_${idx}`;

    const routes: RouteItem[] = mediaUrl
      ? [
          {
            id: `${source.id}__${idx}__0`,
            sourceId: source.id,
            sourceName: source.name,
            routeName: source.name,
            episodes: [
              {
                id: `${source.id}_${idx}_0`,
                title: titleVal,
                url: mediaUrl,
                episodeNumber: extractEpisodeNumber(titleVal) ?? 1,
                index: 0,
              },
            ],
          },
        ]
      : [];

    items.push({
      vodId,
      sourceId: source.id,
      sourceName: source.name,
      title: titleVal,
      poster: resolveUrl(rawCover, baseUrl),
      type: '自定义源',
      detailUrl: detailUrl || source.url,
      fallbackToWebView: routes.length === 0,
      routes,
    });
  });

  return items;
}

function parseHtmlWithSelectors(
  source: SourceConfig,
  root: HTMLElement,
  rules: CustomParseRules,
  baseUrl: string
): MediaCatalogItem[] {
  const listSelector = rules.listSelector?.trim();
  if (!listSelector) return [];

  const nodes = root.querySelectorAll(listSelector);
  const items: MediaCatalogItem[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < nodes.length && items.length < 80; i += 1) {
    const node = nodes[i];
    const title =
      extractByRule(node, rules.titleSelector) ||
      node.querySelector('img')?.getAttribute('alt')?.trim() ||
      node.getAttribute('title')?.trim() ||
      node.text.replace(/\s+/g, ' ').trim();

    if (!title || title.length < 1) continue;

    let rawCover = extractByRule(node, rules.coverSelector);
    if (!rawCover) {
      rawCover = extractImageUrlFromEl(node.querySelector('img'), baseUrl) || '';
    }
    const poster = resolveUrl(rawCover, baseUrl);

    let rawLink = extractByRule(node, rules.linkSelector);
    if (!rawLink) {
      const anchor = node.tagName === 'A' ? node : node.querySelector('a[href]');
      rawLink = anchor?.getAttribute('href') || '';
    }
    const detailUrl = resolveUrl(rawLink, baseUrl);
    if (!detailUrl) continue;

    const dedupeKey = `${detailUrl}::${title}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    items.push({
      vodId: detailUrl,
      sourceId: source.id,
      sourceName: source.name,
      title: title.slice(0, 120),
      poster,
      type: '自定义源',
      detailUrl,
      fallbackToWebView: true,
      routes: [],
    });
  }

  return items;
}

/**
 * 通用启发式图文卡片提取（不针对任何特定网站，仅扫描标准 <a> + <img> / title 卡片）
 */
function parseHtmlHeuristic(
  source: SourceConfig,
  root: HTMLElement,
  baseUrl: string
): MediaCatalogItem[] {
  const anchors = root.querySelectorAll('a[href]');
  const items: MediaCatalogItem[] = [];
  const seenUrls = new Set<string>();

  for (const a of anchors) {
    if (items.length >= 60) break;
    const href = resolveUrl(a.getAttribute('href'), baseUrl);
    if (!href || seenUrls.has(href)) continue;

    const img = a.querySelector('img');
    if (!img) continue;

    const poster = extractImageUrlFromEl(img, baseUrl);
    if (!poster) continue;

    // 过滤明显的小图标或 Logo（若声明了极小宽高）
    const w = Number(img.getAttribute('width') || 0);
    const h = Number(img.getAttribute('height') || 0);
    if ((w > 0 && w < 48) || (h > 0 && h < 48)) continue;

    const rawTitle =
      a.getAttribute('title') ||
      img.getAttribute('alt') ||
      img.getAttribute('title') ||
      a.text.replace(/\s+/g, ' ').trim();

    const title = (rawTitle || '').replace(/\s+/g, ' ').trim();
    if (!title || title.length < 2) continue;

    seenUrls.add(href);
    items.push({
      vodId: href,
      sourceId: source.id,
      sourceName: source.name,
      title: title.slice(0, 100),
      poster,
      type: '自定义源',
      detailUrl: href,
      fallbackToWebView: true,
      routes: [],
    });
  }

  return items;
}

export async function parseCustomListPage(
  source: SourceConfig,
  targetUrl: string,
  timeoutMs = 5500
): Promise<MediaCatalogItem[]> {
  const res = await fetchWithTimeout(
    targetUrl,
    { headers: source.headers },
    timeoutMs
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const text = await res.text();
  const rules = source.parseRules || {};

  if (
    rules.mode === 'json' ||
    contentType.includes('application/json') ||
    text.trim().startsWith('{') ||
    text.trim().startsWith('[')
  ) {
    try {
      const parsed = JSON.parse(text);
      return parseJsonMappedList(source, parsed, rules, targetUrl);
    } catch {
      // 不是合法 JSON 则按标准 HTML 处理
    }
  }

  const root = parse(text);
  if (rules.mode === 'css' || (rules.listSelector && rules.listSelector.trim().length > 0)) {
    const matched = parseHtmlWithSelectors(source, root, rules, targetUrl);
    if (matched.length > 0) return matched;
  }

  return parseHtmlHeuristic(source, root, targetUrl);
}

/**
 * 详情页仅尝试识别标准 HTML5 <video>/<source> 或常规公开媒体流属性，不做定向逆向或反爬绕过
 */
export async function parseCustomDetailPage(
  source: SourceConfig,
  detailUrl: string,
  timeoutMs = 6000
): Promise<CustomDetailParseResult> {
  try {
    const res = await fetchWithTimeout(detailUrl, { headers: source.headers }, timeoutMs);
    if (!res.ok) {
      return {
        item: null,
        detailUrl,
        fallbackToWebView: true,
        message: `目标页面返回 HTTP ${res.status}，请切换内置浏览器查看`,
      };
    }

    const html = await res.text();
    const root = parse(html);
    const title =
      root.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() ||
      root.querySelector('h1')?.text.trim() ||
      root.querySelector('title')?.text.trim() ||
      '网页资源';
    const poster = resolveUrl(
      root.querySelector('meta[property="og:image"]')?.getAttribute('content'),
      detailUrl
    );
    const overview =
      root.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim() ||
      root.querySelector('meta[name="description"]')?.getAttribute('content')?.trim();

    // 仅提取标准 HTML5 <video> / <source> 声明的直链
    const mediaUrls: string[] = [];
    const pushIfValid = (raw?: string | null) => {
      const resolved = resolveUrl(raw, detailUrl);
      if (!resolved) return;
      if (!mediaUrls.includes(resolved)) {
        mediaUrls.push(resolved);
      }
    };

    root.querySelectorAll('video').forEach((v) => {
      pushIfValid(v.getAttribute('src'));
      v.querySelectorAll('source').forEach((s) => pushIfValid(s.getAttribute('src')));
    });

    // 也检查常规直链 <a href="...(.mp4|.m3u8|.webm)">
    root.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href') || '';
      if (/\.(m3u8|mp4|webm)(\?|$)/i.test(href)) {
        pushIfValid(href);
      }
    });

    if (mediaUrls.length === 0) {
      return {
        item: {
          vodId: detailUrl,
          sourceId: source.id,
          sourceName: source.name,
          title,
          poster,
          overview,
          type: '自定义源',
          detailUrl,
          fallbackToWebView: true,
          routes: [],
        },
        detailUrl,
        fallbackToWebView: true,
        message: '当前页面未包含标准 HTML5 <video>/<source> 直链，建议一键切换内置浏览器查看',
      };
    }

    const route: RouteItem = {
      id: `${source.id}__web__0`,
      sourceId: source.id,
      sourceName: source.name,
      routeName: '标准媒体流',
      episodes: mediaUrls.map((url, idx) => ({
        id: `${source.id}_web_${idx}`,
        title: mediaUrls.length === 1 ? '正片' : `媒体流 ${idx + 1}`,
        url,
        episodeNumber: idx + 1,
        index: idx,
      })),
    };

    return {
      item: {
        vodId: detailUrl,
        sourceId: source.id,
        sourceName: source.name,
        title,
        poster,
        overview,
        type: '自定义源',
        detailUrl,
        fallbackToWebView: false,
        routes: [route],
      },
      detailUrl,
      fallbackToWebView: false,
    };
  } catch (err) {
    return {
      item: null,
      detailUrl,
      fallbackToWebView: true,
      message: err instanceof Error ? `${err.message}，请切换内置浏览器查看` : '无法直接解析，请切换内置浏览器查看',
    };
  }
}

export async function batchCheckSourcesHealth(
  sources: SourceConfig[]
): Promise<SourceHealthCheckItem[]> {
  const results: SourceHealthCheckItem[] = new Array(sources.length);
  let cursor = 0;

  async function worker() {
    while (cursor < sources.length) {
      const idx = cursor++;
      const src = sources[idx];
      const start = performance.now();
      try {
        if (src.type === 'webdav') {
          const headers: Record<string, string> = { ...(src.headers || {}) };
          if (src.username || src.password) {
            headers.Authorization = `Basic ${Buffer.from(
              `${src.username || ''}:${src.password || ''}`,
              'utf-8'
            ).toString('base64')}`;
          }
          const davRes = await sendWebDavPropfind(src.url, headers, 10000);
          const latencyMs = Math.max(1, Math.round(performance.now() - start));
          const ok = davRes.status >= 200 && davRes.status < 300;
          results[idx] = {
            id: src.id,
            name: src.name,
            url: src.url,
            ok,
            latencyMs,
            status: davRes.status,
            message: ok
              ? `WebDAV 可连通 (${davRes.status})`
              : davRes.status === 401
              ? '账号或密码错误 (401)'
              : `返回 HTTP ${davRes.status}`,
          };
          continue;
        }

        const headers: Record<string, string> = { ...(src.headers || {}) };
        const res = await fetchWithTimeout(src.url, { method: 'GET', headers }, 4500);
        try {
          await res.body?.cancel();
        } catch {
          // ignore
        }
        const latencyMs = Math.max(1, Math.round(performance.now() - start));
        const ok = res.status >= 200 && res.status < 400;
        results[idx] = {
          id: src.id,
          name: src.name,
          url: src.url,
          ok,
          latencyMs,
          status: res.status,
          message: ok ? `可连通 (${res.status})` : `返回 HTTP ${res.status}`,
        };
      } catch (err) {
        results[idx] = {
          id: src.id,
          name: src.name,
          url: src.url,
          ok: false,
          latencyMs: Math.round(performance.now() - start),
          message: err instanceof Error ? err.message : '连接超时或不可达',
        };
      }
    }
  }

  const runners = Array.from({ length: Math.min(5, sources.length) }, () => worker());
  await Promise.all(runners);
  return results;
}
