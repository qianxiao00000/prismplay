import type { DirectoryResult, SiteEntry } from '../shared/sites';

const feeds = [
  ['下次一定', 'https://iiice.cn/'],
  ['硬核指南', 'https://yinghezhinan.com/sites/yingshi/'],
] as const;

export function parseDirectory(html: string, provider: string): SiteEntry[] {
  const section = provider === '下次一定'
    ? html.split('>影视娱乐<')[1]?.split('>省钱助手<')[0] || ''
    : html;
  const entries: SiteEntry[] = [];
  for (const [tag] of section.matchAll(/<a\s[^>]{1,1800}>/gi)) {
    if (provider === '硬核指南' && !tag.includes('is-views')) continue;
    const title = tag.match(/\stitle="([^"]+)"/)?.[1]?.split('：')[0].trim();
    const href = tag.match(/\shref="(https:\/\/[^"]+)"/)?.[1];
    if (!title || !href || !tag.includes('data-url=')) continue;
    if (/漫画|音乐台|找书|Z-Library/i.test(title)) continue;
    try {
      const url = new URL(href.replace(/&amp;/g, '&'));
      if (url.username || url.password || url.port || !/\.[a-z]{2,}$/i.test(url.hostname)
        || /\.(local|internal|localhost)$/i.test(url.hostname)) continue;
      entries.push({ title: title.slice(0, 60), url: url.href, providers: [provider] });
    } catch { continue; }
  }
  return entries.slice(0, 250);
}

let cached: DirectoryResult = { entries: [], errors: [] };
let expiry = 0;
let pending: Promise<DirectoryResult> | undefined;
export const knownSite = (url: string) => cached.entries.some(item => item.url === url);

export function loadDirectory(refresh = false,request:typeof fetch=fetch): Promise<DirectoryResult> {
  if (pending) return pending;
  if (!refresh && Date.now() < expiry) return Promise.resolve(cached);
  pending = Promise.all(feeds.map(async ([name, url]) => {
    try {
      const res = await request(url, { signal: AbortSignal.timeout(9000), redirect: 'error' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const items = parseDirectory(await res.text(), name);
      if (!items.length) throw new Error('未识别目录');
      return { items, error: '' };
    } catch (e) {
      const items = cached.entries.filter(x => x.providers.includes(name))
        .map(x => ({ ...x, providers: [name] }));
      return { items, error: name + ' · ' + (e as Error).message + (items.length ? '（使用缓存）' : '') };
    }
  })).then(results => {
    const merged = new Map<string, SiteEntry>();
    for (const item of results.flatMap(r => r.items)) {
      const existing = merged.get(item.url);
      if (!existing) merged.set(item.url, item);
      else if (!existing.providers.includes(item.providers[0])) existing.providers.push(item.providers[0]);
    }
    cached = { entries: [...merged.values()], errors: results.map(r => r.error).filter(Boolean) };
    expiry = Date.now() + (cached.errors.length ? 60000 : 1800000);
    return cached;
  }).finally(() => { pending = undefined; });
  return pending;
}
