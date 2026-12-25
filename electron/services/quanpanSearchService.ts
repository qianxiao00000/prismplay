import crypto from 'crypto';
import https from 'https';
import { net } from 'electron';
import {
  OnlinePanProvider,
  OnlinePanSearchItem,
  OnlinePanSearchResult,
} from '../shared/types';

const PRIMARY_PANSOU_ORIGIN = 'https://so.252035.xyz';
const FALLBACK_QUANPAN_ORIGIN = 'https://quanpan.xyz';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const PROVIDER_LABELS: Record<OnlinePanProvider, string> = {
  quark: '夸克网盘',
  baidu: '百度网盘',
  aliyun: '阿里云盘',
  '115': '115网盘',
  '123': '123云盘',
  uc: 'UC网盘',
  xunlei: '迅雷云盘',
  tianyi: '天翼云盘',
  mobile: '移动云盘',
  magnet: '磁力/电驴',
  other: '其他网盘',
};

const NON_VIDEO_REGEX =
  /\.(?:azw3|epub|mobi|pdf|txt|docx?|xlsx?|pptx?|zip|rar|7z|mp3|flac|wav|ape|apk|exe|dmg|iso|psd|ai)\b|(?:电子书|有声书|原著|小说|读物|译文名著|公版书|教材|课件|教程|考研|题库|讲义|pdf版|epub版|合集txt|音乐合集|无损音乐|漫画全集)/i;

const VIDEO_HINT_REGEX =
  /(?:4k|2160p|1080p|720p|蓝光|原盘|remux|bluray|blu-ray|web-dl|webrip|hdr|杜比|双语|多音轨|国英|国粤|中字|中英|字幕|电影|剧集|全集|美剧|韩剧|日剧|动漫|纪录片|mkv|mp4|hevc|x265|x264|高码|未删减|导演剪辑|imax)/i;

async function httpsJson(
  urlStr: string,
  options: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    origin?: string;
  } = {}
): Promise<{ status: number; body: string }> {
  const method = options.method || 'GET';
  const parsedOrigin = options.origin || new URL(urlStr).origin;
  const headers: Record<string, string> = {
    'User-Agent': DESKTOP_UA,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    Referer: `${parsedOrigin}/`,
    ...(method !== 'GET' ? { Origin: parsedOrigin } : {}),
    ...(options.headers || {}),
  };

  // 在 Electron 主进程中优先使用 net.fetch（自动继承应用代理配置与 Chromium 网络栈）
  if (net && typeof net.fetch === 'function') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs || 15000);
    try {
      const resp = await net.fetch(urlStr, {
        method,
        headers,
        body: options.body,
        signal: controller.signal,
      });
      const text = await resp.text();
      return { status: resp.status, body: text };
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        throw new Error('全盘搜索请求超时');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const bodyBuf = options.body ? Buffer.from(options.body, 'utf-8') : undefined;
    if (bodyBuf) headers['Content-Length'] = String(bodyBuf.length);

    const req = https.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers,
        timeout: options.timeoutMs || 15000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode || 0,
            body: Buffer.concat(chunks).toString('utf-8'),
          })
        );
      }
    );
    req.on('timeout', () => req.destroy(new Error('全盘搜索请求超时')));
    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

function normalizeProvider(rawType: string, url: string): OnlinePanProvider {
  const lower = (rawType || '').toLowerCase();
  const u = (url || '').toLowerCase();
  if (lower === 'quark' || u.includes('pan.quark.cn')) return 'quark';
  if (lower === 'baidu' || u.includes('pan.baidu.com')) return 'baidu';
  if (lower === 'aliyun' || u.includes('alipan.com') || u.includes('aliyundrive.com')) return 'aliyun';
  if (lower === '115' || u.includes('115.com') || u.includes('115cdn.com')) return '115';
  if (lower === '123' || u.includes('123pan.com') || u.includes('123684.com')) return '123';
  if (lower === 'uc' || u.includes('drive.uc.cn')) return 'uc';
  if (lower === 'xunlei' || u.includes('pan.xunlei.com')) return 'xunlei';
  if (lower === 'tianyi' || u.includes('cloud.189.cn')) return 'tianyi';
  if (lower === 'mobile' || u.includes('caiyun.139.com')) return 'mobile';
  if (lower === 'magnet' || lower === 'ed2k' || u.startsWith('magnet:') || u.startsWith('ed2k:')) {
    return 'magnet';
  }
  return 'other';
}

function parseMetaFromNote(note: string, fallbackKw: string): {
  title: string;
  year?: string;
  tags: string[];
  isVideoLikely: boolean;
  qualityScore: number;
} {
  const cleanNote = (note || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u200B-\u200F\uFEFF]/gu, '')
    .replace(/[丨｜│]+/g, '')
    .replace(/(?:描述|简介|剧情简介|内容简介)\s*[:：][\s\S]*$/i, '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const isNonVideo = NON_VIDEO_REGEX.test(cleanNote);
  const hasVideoHint = VIDEO_HINT_REGEX.test(cleanNote);
  const isVideoLikely = !isNonVideo || hasVideoHint;

  const tags: string[] = [];
  let qualityScore = 0;
  const upper = cleanNote.toUpperCase();
  if (upper.includes('4K') || upper.includes('2160P')) {
    tags.push('4K');
    qualityScore += 35;
  }
  if (cleanNote.includes('蓝光') || upper.includes('REMUX') || upper.includes('BLURAY')) {
    tags.push('蓝光原盘');
    qualityScore += 32;
  }
  if (upper.includes('1080P') || upper.includes('1080I')) {
    tags.push('1080P');
    qualityScore += 20;
  }
  if (cleanNote.includes('杜比') || upper.includes('HDR') || upper.includes('DOVI')) {
    tags.push('HDR/杜比');
    qualityScore += 12;
  }
  if (cleanNote.includes('国英') || cleanNote.includes('国粤') || cleanNote.includes('多音轨') || cleanNote.includes('双语')) {
    tags.push('多音轨');
    qualityScore += 8;
  }
  if (cleanNote.includes('中字') || cleanNote.includes('中英') || cleanNote.includes('字幕')) {
    tags.push('中字');
    qualityScore += 6;
  }
  const sizeMatch = cleanNote.match(/(\d+(?:\.\d+)?\s*[GT]B)/i);
  if (sizeMatch) {
    tags.push(sizeMatch[1].toUpperCase().replace(/\s+/g, ''));
  }

  const yearMatch = cleanNote.match(/(?:^|[^\d])((?:19|20)\d{2})(?:[^\d]|$)/);
  const year = yearMatch?.[1];

  const title = cleanNote || fallbackKw;
  if (hasVideoHint) qualityScore += 18;
  if (isNonVideo) qualityScore -= 80;

  return {
    title,
    year,
    tags: Array.from(new Set(tags)).slice(0, 5),
    isVideoLikely,
    qualityScore,
  };
}

class QuanpanSearchService {
  private token: string | null = null;
  private tokenExpiresAt = 0;

  private async ensureQuanpanToken(force = false): Promise<string | null> {
    if (!force && this.token && Date.now() < this.tokenExpiresAt - 60000) {
      return this.token;
    }
    try {
      const res = await httpsJson(`${FALLBACK_QUANPAN_ORIGIN}/api/auth/token`, {
        method: 'GET',
        origin: FALLBACK_QUANPAN_ORIGIN,
        timeoutMs: 8000,
      });
      if (res.status !== 200) return null;
      const json = JSON.parse(res.body) as { data?: { token?: string; ttl_ms?: number } };
      if (json.data?.token) {
        this.token = json.data.token;
        this.tokenExpiresAt = Date.now() + (json.data.ttl_ms || 900000);
        return this.token;
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * 优先请求开源 PanSou 官方公开免鉴权节点 (so.252035.xyz)，失败或无响应时自动故障转移至 quanpan.xyz
   */
  private async fetchRawSearchPayload(
    kw: string,
    options?: { providers?: string[]; refresh?: boolean }
  ): Promise<{ ok: true; body: string } | { ok: false; message: string }> {
    const errors: string[] = [];

    // 1. 主节点：PanSou 官方公开标准 API (GET /api/search?kw=...&res=merge)
    try {
      const params = new URLSearchParams({
        kw,
        res: 'merge',
      });
      if (options?.refresh) params.set('refresh', 'true');
      if (options?.providers && options.providers.length > 0) {
        params.set('cloud_types', options.providers.join(','));
      }
      const primaryUrl = `${PRIMARY_PANSOU_ORIGIN}/api/search?${params.toString()}`;
      const res = await httpsJson(primaryUrl, {
        method: 'GET',
        origin: PRIMARY_PANSOU_ORIGIN,
        timeoutMs: 6500,
      });
      if (res.status >= 200 && res.status < 300 && res.body.trim().startsWith('{')) {
        return { ok: true, body: res.body };
      }
      errors.push(res.status === 429 ? "主节点限流（429）" : `主节点 HTTP ${res.status}`);
    } catch (err) {
      errors.push(`主节点异常：${err instanceof Error ? err.message : '网络错误'}`);
    }

    // 2. 备用节点：quanpan.xyz（若主节点偶发不可用则尝试）
    try {
      const payload: Record<string, unknown> = {
        kw,
        res: 'merge',
        src: 'all',
      };
      if (options?.providers && options.providers.length > 0) {
        payload.cloud_types = options.providers;
      }
      if (options?.refresh) {
        payload.refresh = true;
      }
      let token = await this.ensureQuanpanToken(false);
      let res = await httpsJson(`${FALLBACK_QUANPAN_ORIGIN}/api/search`, {
        method: 'POST',
        origin: FALLBACK_QUANPAN_ORIGIN,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'X-QP-K': token } : {}),
        },
        body: JSON.stringify(payload),
        timeoutMs: 12000,
      });
      if (res.status === 403) {
        token = await this.ensureQuanpanToken(true);
        if (token) {
          res = await httpsJson(`${FALLBACK_QUANPAN_ORIGIN}/api/search`, {
            method: 'POST',
            origin: FALLBACK_QUANPAN_ORIGIN,
            headers: {
              'Content-Type': 'application/json',
              'X-QP-K': token,
            },
            body: JSON.stringify(payload),
            timeoutMs: 12000,
          });
        }
      }
      if (res.status >= 200 && res.status < 300 && res.body.trim().startsWith('{')) {
        return { ok: true, body: res.body };
      }
      errors.push(`备用节点 HTTP ${res.status}`);
    } catch (err) {
      errors.push(`备用节点异常：${err instanceof Error ? err.message : '网络错误'}`);
    }

    return {
      ok: false,
      message: `全盘搜索节点暂时不可用（${errors.join('；')}），请稍后重试或点击右侧在浏览器中打开`,
    };
  }

  private recent = new Map<string,{at:number; value:OnlinePanSearchResult}>();
  private running = new Map<string,Promise<OnlinePanSearchResult>>();

  async search(keyword:string, options?:{providers?:string[];videoOnly?:boolean;refresh?:boolean}){
    const key=JSON.stringify([keyword.trim(),options?.providers,options?.videoOnly!==false]);
    const hit=this.recent.get(key);
    if(!options?.refresh && hit && Date.now()-hit.at<120000)return hit.value;
    const pending=this.running.get(key);
    if(pending)return pending;
    const task=this.fetchResults(keyword,options).then(value=>{
      if(value.ok){
        if(this.recent.size>=20)this.recent.delete(this.recent.keys().next().value!);
        this.recent.set(key,{at:Date.now(),value});
      }
      return value;
    }).finally(()=>this.running.delete(key));
    this.running.set(key,task);
    return task;
  }

  private async fetchResults(
    keyword: string,
    options?: { providers?: string[]; videoOnly?: boolean; refresh?: boolean }
  ): Promise<OnlinePanSearchResult> {
    const kw = (keyword || '').trim();
    if (!kw) {
      return {
        ok: false,
        keyword: '',
        total: 0,
        items: [],
        countsByProvider: {},
        message: '请输入搜索关键词',
      };
    }

    const videoOnly = options?.videoOnly !== false;

    try {
      const fetched = await this.fetchRawSearchPayload(kw, options);
      if (!fetched.ok) {
        return {
          ok: false,
          keyword: kw,
          total: 0,
          items: [],
          countsByProvider: {},
          message: fetched.message,
        };
      }

      const rawJson = JSON.parse(fetched.body) as {
        data?: {
          total?: number;
          merged_by_type?: Record<
            string,
            Array<{ url?: string; password?: string; note?: string; datetime?: string }>
          >;
        };
        total?: number;
        merged_by_type?: Record<
          string,
          Array<{ url?: string; password?: string; note?: string; datetime?: string }>
        >;
      };

      const data = rawJson.data || rawJson;
      const merged = data.merged_by_type || {};

      const seenUrls = new Set<string>();
      const scoredItems: Array<{ item: OnlinePanSearchItem; score: number }> = [];
      const countsByProvider: Record<string, number> = {};

      for (const [rawType, list] of Object.entries(merged)) {
        if (!Array.isArray(list)) continue;
        for (const entry of list) {
          const shareUrl = (entry.url || '').trim();
          if (!shareUrl || seenUrls.has(shareUrl)) continue;
          seenUrls.add(shareUrl);

          const provider = normalizeProvider(rawType, shareUrl);
          const meta = parseMetaFromNote(entry.note || '', kw);
          if (videoOnly && !meta.isVideoLikely) continue;

          countsByProvider[provider] = (countsByProvider[provider] || 0) + 1;

          let passcode = (entry.password || '').trim() || undefined;
          if (!passcode) {
            try {
              const u = new URL(shareUrl);
              passcode = u.searchParams.get('pwd') || undefined;
            } catch {
              // ignore
            }
          }

          const canDirectTransfer = provider === 'quark' || provider === 'baidu';
          const id = crypto
            .createHash('sha1')
            .update(`qp::${provider}::${shareUrl}`)
            .digest('hex')
            .slice(0, 14);

          // 排序权重：可直存网盘(夸克/百度) + 影视画质分 + 关键词命中
          let score = meta.qualityScore;
          if (provider === 'quark') score += 28;
          else if (provider === 'baidu') score += 22;
          if (meta.title.toLowerCase().includes(kw.toLowerCase())) score += 20;
          if (entry.datetime) {
            const ts = Date.parse(entry.datetime);
            if (!Number.isNaN(ts)) {
              const daysOld = Math.max(0, (Date.now() - ts) / (86400 * 1000));
              if (daysOld < 30) score += 8;
              else if (daysOld < 180) score += 4;
            }
          }

          scoredItems.push({
            score,
            item: {
              id,
              title: meta.title,
              rawNote: entry.note || '',
              year: meta.year,
              tags: meta.tags,
              provider,
              providerLabel: PROVIDER_LABELS[provider],
              shareUrl,
              passcode,
              updatedAt: entry.datetime,
              canDirectTransfer,
              isVideoLikely: meta.isVideoLikely,
            },
          });
        }
      }

      scoredItems.sort((a, b) => b.score - a.score);
      const items = scoredItems.slice(0, 300).map((s) => s.item);

      return {
        ok: true,
        keyword: kw,
        total: items.length,
        items,
        countsByProvider,
      };
    } catch (err) {
      return {
        ok: false,
        keyword: kw,
        total: 0,
        items: [],
        countsByProvider: {},
        message: err instanceof Error ? err.message : '全盘搜索请求失败',
      };
    }
  }
}

export const quanpanSearchService = new QuanpanSearchService();
