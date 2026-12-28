import type { SourceConfig, RouteItem } from '../shared/types';

interface Film { title: string; year: string; routes: RouteItem[] }
export interface SubscriptionResult {
  name: string;
  ms: number;
  films: Film[];
  error?: string;
}

function http(value: string, base?: string) {
  try {
    if (!value.trim()) return '';
    const u = new URL(value.trim(), base);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
}

function splitTerm(query:string){
  const text=query.trim().normalize('NFKC').toLowerCase();
  const match=text.match(/^(.+?)\s+((?:19|20)\d\d)$/);
  return {title:match?.[1]||text,year:match?.[2]};
}
export function parseFeed(source: SourceConfig, text: string, base: string, query: string) {
  const films: Film[] = [];
  const {title:term,year:requestedYear}=splitTerm(query);
  function add(title: string, year: string, groups: string[], labels: string[], aliases='') {
    if (!title || (requestedYear && year!==requestedYear) || ![title,aliases].some(x=>x.normalize('NFKC').toLowerCase().replace(/\s/g,'').includes(term.replace(/\s/g,''))) || films.length >= 150) return;
    const routes: RouteItem[] = [];
    groups.forEach((group, i) => {
      const id = source.id + ':' + films.length + ':' + i;
      const route: RouteItem = { id, sourceId: source.id, sourceName: source.name,
        routeName: [source.name, labels[i]].filter(Boolean).join(' · '), episodes: [] };
      for (const row of group.split('#')) {
        const sep = /^https?:\/\//i.test(row) ? -1 : row.indexOf('$');
        const url = http(row.slice(sep + 1));
        if (!url) continue;
        const index = route.episodes.length;
        route.episodes.push({ url, index, id: id + ':' + index, episodeNumber: index + 1,
          title: sep > 0 ? row.slice(0, sep) : '播放' });
      }
      if (route.episodes.length) routes.push(route);
    });
    if (routes.length) films.push({ title, year, routes });
  }
  if (source.type === 'm3u') {
    if (!/^#EXTM3U/m.test(text)) throw Error('缺少 M3U 标头');
    if (/^#EXT-X-/m.test(text)) {
      add(source.name, '', [base], []);
    } else {
      let title = '';
      for (const line of text.split(/\r?\n/).map(x => x.trim())) {
        if (line.startsWith('#EXTINF:')) title = line.slice(line.indexOf(',') + 1).trim();
        else if (line && !line.startsWith('#')) {
          const url = http(line, base);
          if (url) add(title || new URL(url).pathname.split('/').pop() || source.name, '', [url], []);
          title = '';
        }
      }
    }
  } else {
    const json = JSON.parse(text);
    const rows = Array.isArray(json) ? json : json?.list;
    if (!Array.isArray(rows)) throw Error('需要 JSON 数组或 list');
    for (const r of rows) {
      if (!r) continue;
      add(String(r.vod_name || r.title || '').trim(), String(r.vod_year || r.year || ''),
        String(r.vod_play_url || r.url || '').split('$$$'), String(r.vod_play_from || '').split('$$$'),
        [r.vod_sub,r.vod_en,r.originalTitle,r.aliases].filter(Boolean).join(' '));
    }
  }
  if (!term && !films.length) throw Error('未发现可识别的 HTTP(S) 播放地址');
  return films;
}

export async function readFeed(source: SourceConfig, query: string, request: typeof fetch = fetch): Promise<SubscriptionResult> {
  const start = Date.now();
  try {
    const url = new URL(http(source.url));
    if (source.type === 'json_api' && /\/provide\/vod\/?$/i.test(url.pathname)) {
      url.searchParams.set('ac', 'detail');
      if (query) url.searchParams.set('wd', splitTerm(query).title);
    }
    const response = await request(url, { signal: AbortSignal.timeout(10000), headers: source.headers });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw Error('HTTP ' + response.status);
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > 8 * 1024 * 1024) {
        await reader.cancel();
        throw Error('订阅超过 8 MB');
      }
      chunks.push(value);
    }
    const films = parseFeed(source, Buffer.concat(chunks).toString('utf8').trim(), response.url, query);
    return { name: source.name, films, ms: Date.now() - start };
  } catch (e) {
    const cause=(e as {cause?:{code?:string;message?:string}})?.cause;
    const reason=[String(e),cause?.code,cause?.message].join(' ');
    const error=e instanceof SyntaxError?'JSON 格式错误':
      /proxy|tunnel/i.test(reason)?'代理连接失败':
      /timeout|timed_out|abort/i.test(reason)?'订阅超时':
      /cert|ssl/i.test(reason)?'证书连接失败':
      /ENOTFOUND|NAME_NOT_RESOLVED/i.test(reason)?'域名解析失败':
      /^(HTTP \d{3}|订阅超过 8 MB|缺少 M3U 标头|需要 JSON 数组或 list|未发现可识别的 HTTP\(S\) 播放地址)$/.test((e as Error).message)?(e as Error).message:'订阅连接失败';
    return { name: source.name, films: [], ms: Date.now() - start,error };
  }
}
