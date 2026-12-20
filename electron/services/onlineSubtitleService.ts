import { app, net } from 'electron';
import crypto from 'crypto';
import fs from 'fs';
import https from 'https';
import http from 'http';
import path from 'path';
import { OnlineSubtitleCandidate } from '../shared/types';
import { decodeSubtitleBuffer } from './mediaService';

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

async function fetchBuffer(urlStr: string, timeoutMs = 12000): Promise<{ status: number; buf: Buffer }> {
  if (net && typeof net.fetch === 'function') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await net.fetch(urlStr, {
        headers: {
          'User-Agent': DESKTOP_UA,
          Accept: '*/*',
        },
        signal: controller.signal,
      });
      const ab = await resp.arrayBuffer();
      return { status: resp.status, buf: Buffer.from(ab) };
    } finally {
      clearTimeout(timer);
    }
  }

  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.get(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        headers: { 'User-Agent': DESKTOP_UA },
        timeout: timeoutMs,
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          res.resume();
          const next = new URL(res.headers.location, parsed).toString();
          fetchBuffer(next, timeoutMs).then(resolve).catch(reject);
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode || 0, buf: Buffer.concat(chunks) }));
      }
    );
    req.on('timeout', () => req.destroy(new Error('字幕请求超时')));
    req.on('error', reject);
  });
}

function guessExt(name: string, url: string): string {
  const combined = `${name} ${url}`.toLowerCase();
  if (combined.includes('.ass')) return 'ass';
  if (combined.includes('.ssa')) return 'ssa';
  if (combined.includes('.vtt')) return 'vtt';
  return 'srt';
}

function formatLangLabel(languages?: string[], name?: string): string {
  const joined = `${(languages || []).join(' ')} ${name || ''}`.toLowerCase();
  if (/双语|中英|chs.*eng|eng.*chs|zh.*en/i.test(joined)) return '中英双语';
  if (/简|chs|sc|zh-cn|chinese/i.test(joined)) return '简体中文';
  if (/繁|cht|tc|zh-tw|big5/i.test(joined)) return '繁体中文';
  if (/中|zh|chi|cn/i.test(joined)) return '中文';
  if (/英|eng|en/i.test(joined)) return '英语';
  return '多语言';
}

class OnlineSubtitleService {
  /**
   * 通过迅雷公开云端字幕接口按片名/文件名检索高质量外挂字幕（免登录）
   */
  async searchSubtitles(query: string): Promise<{
    ok: boolean;
    items: OnlineSubtitleCandidate[];
    message?: string;
  }> {
    const cleanQuery = (query || '')
      .replace(/\.[a-z0-9]{2,4}$/i, '')
      .replace(/[【\[（(][^】\]）)]{1,40}[】\]）)]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanQuery) {
      return { ok: false, items: [], message: '请输入片名或字幕关键词' };
    }

    try {
      const apiUrl = `https://api-shoulei-ssl.xunlei.com/oracle/subtitle?name=${encodeURIComponent(
        cleanQuery
      )}`;
      const { status, buf } = await fetchBuffer(apiUrl, 12000);
      if (status < 200 || status >= 300) {
        return { ok: false, items: [], message: `字幕接口返回 HTTP ${status}` };
      }

      const json = JSON.parse(buf.toString('utf-8')) as {
        code?: number;
        data?: Array<{
          cid?: string;
          url?: string;
          ext?: string;
          name?: string;
          duration?: number;
          languages?: string[];
          score?: number;
        }>;
      };

      const rawList = Array.isArray(json.data) ? json.data : [];
      const seen = new Set<string>();
      const items: OnlineSubtitleCandidate[] = [];

      for (const entry of rawList) {
        const url = (entry.url || '').trim();
        if (!url || seen.has(url)) continue;
        seen.add(url);

        const ext = (entry.ext || guessExt(entry.name || '', url)).replace(/^\./, '').toLowerCase();
        if (!['srt', 'ass', 'ssa', 'vtt'].includes(ext)) continue;

        const name = (entry.name || `${cleanQuery}.${ext}`).trim();
        const lang = formatLangLabel(entry.languages, name);
        let rankScore = Number(entry.score || 0);
        if (lang === '中英双语') rankScore += 30;
        else if (lang === '简体中文') rankScore += 24;
        else if (lang === '中文' || lang === '繁体中文') rankScore += 16;
        if (ext === 'ass') rankScore += 5;

        items.push({
          id: crypto.createHash('sha1').update(url).digest('hex').slice(0, 12),
          name,
          lang,
          ext,
          downloadUrl: url,
          source: '迅雷云端字幕库',
          score: rankScore,
        });
      }

      items.sort((a, b) => (b.score || 0) - (a.score || 0));
      return {
        ok: true,
        items: items.slice(0, 30),
        message: items.length === 0 ? `未搜到与「${cleanQuery}」匹配的云端字幕` : undefined,
      };
    } catch (err) {
      return {
        ok: false,
        items: [],
        message: err instanceof Error ? err.message : '搜索云端字幕失败',
      };
    }
  }

  /**
   * 下载云端字幕并自动检测 GBK/GB18030/UTF-16 转为 UTF-8，缓存至本地目录
   */
  async downloadSubtitle(
    downloadUrl: string,
    name: string,
    ext: string
  ): Promise<{
    ok: boolean;
    name: string;
    ext: string;
    content?: string;
    encoding?: string;
    cachedPath?: string;
    message?: string;
  }> {
    try {
      const { status, buf } = await fetchBuffer(downloadUrl, 15000);
      if (status < 200 || status >= 300 || buf.length < 8) {
        return { ok: false, name, ext, message: `下载字幕失败 (HTTP ${status})` };
      }

      const decoded = decodeSubtitleBuffer(buf);
      const cacheDir = path.join(app.getPath('userData'), 'online-subtitles');
      fs.mkdirSync(cacheDir, { recursive: true });
      const safeExt = (ext || 'srt').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'srt';
      const hash = crypto.createHash('sha1').update(downloadUrl).digest('hex').slice(0, 16);
      const cachedPath = path.join(cacheDir, `${hash}.${safeExt}`);
      fs.writeFileSync(cachedPath, decoded.text, 'utf-8');

      return {
        ok: true,
        name,
        ext: safeExt,
        content: decoded.text,
        encoding: decoded.encoding,
        cachedPath,
      };
    } catch (err) {
      return {
        ok: false,
        name,
        ext,
        message: err instanceof Error ? err.message : '下载字幕失败',
      };
    }
  }
}

export const onlineSubtitleService = new OnlineSubtitleService();
