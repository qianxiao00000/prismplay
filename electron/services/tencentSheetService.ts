import { BrowserWindow } from 'electron';
import crypto from 'crypto';
import fs from 'fs';
import https from 'https';
import path from 'path';
import zlib from 'zlib';
import {
  CloudProvider,
  ResourceCatalogData,
  ResourceSyncProgress,
  SheetResourceItem,
  SheetTabSummary,
} from '../shared/types';
import { DEFAULT_RESOURCE_SHEET_URL, storeService } from './storeService';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

interface ProtoField {
  f: number;
  t: 0 | 1 | 2 | 5;
  v?: number;
  buf?: Buffer;
}

interface ParsedCellContent {
  kind: 4 | 6;
  text: string;
  url: string;
}

function httpsGetText(url: string, referer: string, timeoutMs = 15000): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': USER_AGENT,
          Referer: referer,
          Accept: 'application/json, text/plain, */*',
          'Accept-Language': 'zh-CN,zh;q=0.9',
        },
        timeout: timeoutMs,
      },
      (res) => {
        if ((res.statusCode || 0) >= 400) {
          res.resume();
          reject(new Error(`腾讯文档接口返回 HTTP ${res.statusCode}`));
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
      }
    );
    req.on('timeout', () => req.destroy(new Error('请求腾讯文档超时')));
    req.on('error', reject);
  });
}

function readVarint(buf: Buffer, offset: number): { val: bigint; next: number } | null {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length) {
    const b = buf[pos++];
    result |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { val: result, next: pos };
    shift += 7n;
    if (shift > 70n) return null;
  }
  return null;
}

function decodeProto(buf: Buffer): ProtoField[] | null {
  const fields: ProtoField[] = [];
  let pos = 0;
  const end = buf.length;
  while (pos < end) {
    const tag = readVarint(buf, pos);
    if (!tag) return null;
    pos = tag.next;
    const f = Number(tag.val >> 3n);
    const wt = Number(tag.val & 7n);
    if (f <= 0 || f > 10000) return null;
    if (wt === 0) {
      const v = readVarint(buf, pos);
      if (!v) return null;
      pos = v.next;
      fields.push({ f, t: 0, v: Number(v.val) });
    } else if (wt === 1) {
      if (pos + 8 > end) return null;
      pos += 8;
      fields.push({ f, t: 1 });
    } else if (wt === 2) {
      const len = readVarint(buf, pos);
      if (!len) return null;
      pos = len.next;
      const n = Number(len.val);
      if (n < 0 || pos + n > end) return null;
      fields.push({ f, t: 2, buf: buf.subarray(pos, pos + n) });
      pos += n;
    } else if (wt === 5) {
      if (pos + 4 > end) return null;
      pos += 4;
      fields.push({ f, t: 5 });
    } else {
      return null;
    }
  }
  return fields;
}

function extractUrlFromText(text: string): string {
  const m = text.match(/https?:\/\/(?:pan\.quark\.cn|pan\.baidu\.com)\/[^\s"'<>，。；、）】]+/i);
  if (m) return m[0];
  const anyUrl = text.match(/https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/i);
  return anyUrl ? anyUrl[0] : '';
}

function parseSharedStringEntry(entry: ProtoField): ParsedCellContent | null {
  if (entry.t !== 2 || !entry.buf) return null;
  if (entry.f === 1) {
    const sub = decodeProto(entry.buf);
    const s = sub?.find((x) => x.f === 1 && x.t === 2)?.buf?.toString('utf-8') || '';
    return {
      kind: 4,
      text: s.trim(),
      url: extractUrlFromText(s),
    };
  }
  if (entry.f === 2) {
    const sub = decodeProto(entry.buf) || [];
    let text = '';
    let url = '';
    for (const run of sub) {
      if (run.f === 3 && run.t === 2 && run.buf) {
        const rf = decodeProto(run.buf) || [];
        for (const x of rf) {
          if (x.f === 3 && x.t === 2 && x.buf) {
            const t = decodeProto(x.buf)?.find((y) => y.f === 1 && y.t === 2)?.buf?.toString('utf-8');
            if (t) text += t;
          }
          if (x.f === 7 && x.t === 2 && x.buf) {
            const hf = decodeProto(x.buf) || [];
            for (const h of hf) {
              if (h.t === 2 && h.buf) {
                const inner = decodeProto(h.buf);
                const candidate =
                  inner?.find((y) => y.f === 1 && y.t === 2)?.buf?.toString('utf-8') ||
                  h.buf.toString('utf-8');
                if (/^https?:\/\//i.test(candidate)) {
                  url = candidate.trim();
                }
              }
            }
          }
        }
      }
    }
    if (!url) {
      url = extractUrlFromText(text);
    }
    return {
      kind: 6,
      text: text.trim(),
      url,
    };
  }
  return null;
}

function parseWorkbookMaxRows(workbookB64?: string): Map<string, number> {
  const result = new Map<string, number>();
  if (!workbookB64) return result;
  try {
    const buf = zlib.inflateSync(Buffer.from(workbookB64, 'base64'));
    const top = decodeProto(buf);
    const rootBuf = top?.[0]?.buf;
    if (!rootBuf) return result;
    const f1 = decodeProto(rootBuf) || [];
    for (const item of f1) {
      if (item.f === 5 && item.t === 2 && item.buf) {
        const meta = decodeProto(item.buf);
        const f2 = meta?.find((x) => x.f === 2 && x.t === 2)?.buf;
        if (!f2) continue;
        const fields = decodeProto(f2) || [];
        const idBuf = fields.find((x) => x.f === 3 && x.t === 2)?.buf;
        const rowBuf = fields.find((x) => x.f === 7 && x.t === 2)?.buf;
        const sheetId = idBuf
          ? decodeProto(idBuf)?.find((x) => x.f === 1 && x.t === 2)?.buf?.toString('utf-8')
          : undefined;
        const maxRow = rowBuf
          ? decodeProto(rowBuf)?.find((x) => x.f === 1 && x.t === 0)?.v
          : undefined;
        if (sheetId && typeof maxRow === 'number' && maxRow > 0) {
          result.set(sheetId, maxRow);
        }
      }
    }
  } catch {
    // ignore malformed workbook metadata
  }
  return result;
}

function decodeRelatedSheetRows(
  relatedSheetB64: string
): Map<number, Record<number, ParsedCellContent>> {
  const rows = new Map<number, Record<number, ParsedCellContent>>();
  const buf = zlib.inflateSync(Buffer.from(relatedSheetB64, 'base64'));
  const top = decodeProto(buf);
  const rootBuf = top?.[0]?.buf;
  if (!rootBuf) return rows;
  const f1 = decodeProto(rootBuf) || [];

  let f19Fields: ProtoField[] | null = null;
  for (const field of f1) {
    if (field.t === 2 && field.buf) {
      const sub = decodeProto(field.buf);
      const hit = sub?.find((x) => x.f === 19 && x.t === 2 && x.buf);
      if (hit && hit.buf) {
        f19Fields = decodeProto(hit.buf);
        break;
      }
    }
  }
  if (!f19Fields) return rows;

  const f5Raw = f19Fields.find((x) => x.f === 5 && x.t === 2 && x.buf);
  if (!f5Raw?.buf) return rows;
  const f5Entries = decodeProto(f5Raw.buf) || [];

  const plainPool: ParsedCellContent[] = [];
  const richPool: ParsedCellContent[] = [];
  for (const entry of f5Entries) {
    const parsed = parseSharedStringEntry(entry);
    if (!parsed) continue;
    if (parsed.kind === 4) plainPool.push(parsed);
    else richPool.push(parsed);
  }

  for (const cellField of f19Fields) {
    if (cellField.f !== 6 || cellField.t !== 2 || !cellField.buf) continue;
    const cf = decodeProto(cellField.buf) || [];
    const r = cf.find((x) => x.f === 1 && x.t === 0)?.v ?? 0;
    const c = cf.find((x) => x.f === 2 && x.t === 0)?.v ?? 0;
    const valWrap = cf.find((x) => x.f === 3 && x.t === 2 && x.buf);
    if (!valWrap?.buf) continue;
    const vf = decodeProto(valWrap.buf) || [];
    const valType = vf.find((x) => x.f === 1 && x.t === 0)?.v;
    const valPayload = vf.find((x) => x.f === 2 && x.t === 2);
    if (!valPayload || !valPayload.buf) continue;
    const idx =
      valPayload.buf.length === 0
        ? 0
        : decodeProto(valPayload.buf)?.find((x) => x.f === 1 && x.t === 0)?.v;
    if (idx === undefined) continue;
    const cell = valType === 4 ? plainPool[idx] : valType === 6 ? richPool[idx] : undefined;
    if (!cell) continue;
    if (!rows.has(r)) rows.set(r, {});
    rows.get(r)![c] = cell;
  }

  return rows;
}

function detectProvider(url: string): CloudProvider | null {
  const lower = url.toLowerCase();
  if (lower.includes('pan.quark.cn/s/')) return 'quark';
  if (lower.includes('pan.baidu.com/s/')) return 'baidu';
  return null;
}

function normalizeShareUrl(rawUrl: string): { shareUrl: string; passcode?: string } {
  const cleaned = rawUrl.trim().replace(/[\u00A0\s]+$/g, '');
  try {
    const parsed = new URL(cleaned);
    const pwd = parsed.searchParams.get('pwd') || undefined;
    return {
      shareUrl: cleaned,
      passcode: pwd ? pwd.trim() : undefined,
    };
  } catch {
    return { shareUrl: cleaned };
  }
}

const SKIP_TITLE_KEYWORDS = [
  '新用户注册',
  '免费领取',
  '磁力链接',
  '磁链',
  '播放器',
  '所有资源均来自互联网',
  '常见问题',
  '网盘地址',
  '微信扫码',
  '公众号',
  '客服',
  '补链',
];

function extractTitleMetadata(rawTitle: string): {
  title: string;
  year?: string;
  tags: string[];
  note?: string;
} {
  let working = rawTitle
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/^[A-Z]\s{1,3}(?=[\u4e00-\u9fa5])/u, '')
    .replace(/\s+/g, ' ')
    .trim();

  const tags = new Set<string>();
  const upper = working.toUpperCase();
  if (upper.includes('4K') || upper.includes('2160P')) tags.add('4K');
  if (upper.includes('1080P')) tags.add('1080P');
  if (working.includes('蓝光') || upper.includes('REMUX') || upper.includes('BLURAY')) {
    tags.add('蓝光原盘');
  }
  if (working.includes('杜比') || upper.includes('DV') || upper.includes('HDR')) {
    tags.add('HDR/杜比');
  }
  if (working.includes('国粤') || working.includes('双轨') || working.includes('双语')) {
    tags.add('多音轨');
  }
  if (working.includes('正式版') || working.includes('高码')) tags.add('正式版');
  if (upper.includes('TC') || working.includes('枪版')) tags.add('TC');
  if (working.includes('3D')) tags.add('3D');
  if (working.includes('全集') || working.includes('合集') || /S\d{1,2}/i.test(working)) {
    tags.add('合集');
  }

  let note: string | undefined;
  const pwdMatch = working.match(/解压密码[:：]\s*([^\s】）)]+)/);
  if (pwdMatch) {
    note = `解压密码：${pwdMatch[1]}`;
    working = working.replace(pwdMatch[0], '').trim();
  }

  const sizeMatch = working.match(/[【\[（(]\s*(\d+(?:\.\d+)?\s*[GT]B)\s*[】\]）)]/i);
  if (sizeMatch) {
    tags.add(sizeMatch[1].toUpperCase().replace(/\s+/g, ''));
  }

  const yearMatch = working.match(/(?:^|[^\d])((?:19|20)\d{2})(?:[^\d]|$)/);
  const year = yearMatch ? yearMatch[1] : undefined;

  // 提取干净主片名用于展示与媒体库比对（清除防和谐符号如 丨｜-、前缀索引字母及末尾元数据括号块）
  let clean = working
    .replace(/^[A-Za-z]\s*[-._、，\s]\s*(?=[\u4e00-\u9fa50-9])/u, '')
    .replace(/[【\[][^】\]]{1,80}[】\]]/g, ' ')
    .replace(/[（(]\s*(?:\d{1,2}|(?:19|20)\d{2}[^)）]{0,12})\s*[)）]/g, ' ')
    .replace(/\?{2,}/g, ' ')
    .replace(/([a-zA-Z\u4e00-\u9fa5])\?(?=\s|$)/g, '$1')
    .replace(/[丨｜│|*#~]+/g, '')
    .replace(/([\u4e00-\u9fa50-9])\s*[-—–_]+\s*(?=[\u4e00-\u9fa50-9])/gu, '$1')
    .replace(/([\u4e00-\u9fa50-9])\s*[-—–_]+\s*(?=[\u4e00-\u9fa50-9])/gu, '$1')
    .replace(/\b(?:4K|2160P|1080P|720P|HDR|HDR10|DV|DOVI|REMUX|BLURAY|BLU-RAY|WEBRIP|WEB-DL|HEVC|X265|X264|TC)\b/gi, ' ')
    .replace(
      /(?:完美特效字幕|特效字幕|双语特效字幕|正式版|蓝光原盘|蓝光高码|未删减版?|导演剪辑版?|国粤双轨|国英双语|国语中字|中英双字|中英字幕|高码率?)/g,
      ' '
    )
    .replace(
      /\s*(?:19|20)\d{2}\s*(?:国产|大陆|中国|美国|英国|韩国|日本|香港|台湾|法国|德国|意大利|印度|加拿大|西班牙|墨西哥|泰国|俄罗斯|欧美|海外)?(?:\s*(?:剧情|喜剧|动作|爱情|科幻|动画|悬疑|惊悚|恐怖|犯罪|战争|历史|奇幻|冒险|纪录片?|家庭|运动|传记|武侠|古装|灾难|音乐|歌舞|文艺|伦理))*\s*$/g,
      ''
    )
    .replace(
      /\s+(?:(?:剧情|喜剧|动作|爱情|科幻|动画|悬疑|惊悚|恐怖|犯罪|战争|历史|奇幻|冒险|武侠|古装|家庭|传记|纪录片?)[\s/·]*){2,}$/g,
      ''
    )
    .replace(/\s*\+\s*/g, ' ')
    .replace(/\s*[-—–_+:：/\\]+\s*$/g, '')
    .replace(/^\s*[-—–_+:：/\\]+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) clean = rawTitle.replace(/[丨｜│|]+/g, '').trim();

  return {
    title: clean,
    year,
    tags: Array.from(tags).slice(0, 4),
    note,
  };
}

export function extractTencentDocId(sheetUrl: string): string {
  const m = sheetUrl.match(/docs\.qq\.com\/sheet\/([A-Za-z0-9_-]+)/i);
  if (!m) {
    throw new Error('无效的腾讯文档表格链接，请确认地址包含 docs.qq.com/sheet/...');
  }
  return m[1];
}

class TencentSheetService {
  private cachedData: ResourceCatalogData | null = null;
  private progress: ResourceSyncProgress = {
    running: false,
    completedTabs: 0,
    totalTabs: 0,
    discoveredItems: 0,
    message: '尚未同步资源表',
  };

  private getCacheFilePath(): string {
    return path.join(storeService.getDataDir(), 'resource-catalog.json');
  }

  getProgress(): ResourceSyncProgress {
    return this.progress;
  }

  private emitProgress(win: BrowserWindow | null, next: ResourceSyncProgress) {
    this.progress = next;
    if (win && !win.isDestroyed()) {
      win.webContents.send('resources:syncProgress', next);
    }
  }

  getCachedCatalog(): ResourceCatalogData | null {
    if (this.cachedData) return this.cachedData;
    const filePath = this.getCacheFilePath();
    if (!fs.existsSync(filePath)) return null;
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as ResourceCatalogData;
      if (parsed && Array.isArray(parsed.items)) {
        // 对旧缓存即时应用最新片名防和谐符号清洗规则，无需重新下载表格即可生效
        parsed.items = parsed.items.map((item) => {
          const meta = extractTitleMetadata(item.rawTitle || item.title);
          return {
            ...item,
            title: meta.title || item.title,
            year: item.year || meta.year,
            tags: meta.tags.length > 0 ? Array.from(new Set([...meta.tags, ...item.tags])).slice(0, 4) : item.tags,
            note: item.note || meta.note,
          };
        });
        this.cachedData = parsed;
        return parsed;
      }
    } catch {
      // ignore corrupted cache
    }
    return null;
  }

  private saveCatalogCache(data: ResourceCatalogData) {
    this.cachedData = data;
    const filePath = this.getCacheFilePath();
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(data), 'utf-8');
    } catch {
      // ignore write failure
    }
  }

  /**
   * 原生拉取并解析腾讯文档表格的所有有效工作表（无 WebView，零网页渲染）
   */
  async syncCatalog(
    win: BrowserWindow | null,
    customUrl?: string
  ): Promise<ResourceCatalogData> {
    if (this.progress.running) {
      const existing = this.getCachedCatalog();
      if (existing) return existing;
    }

    const sourceUrl =
      (customUrl || storeService.getSettings().resourceSheetUrl || DEFAULT_RESOURCE_SHEET_URL).trim();
    const docId = extractTencentDocId(sourceUrl);

    this.emitProgress(win, {
      running: true,
      completedTabs: 0,
      totalTabs: 0,
      discoveredItems: 0,
      message: '正在连接腾讯文档读取工作表目录…',
    });

    try {
      const openDocUrl = `https://docs.qq.com/dop-api/opendoc?id=${encodeURIComponent(
        docId
      )}&normal=1&outformat=1&startrow=0&endrow=20&wb=1&nowb=0&callback=&xsrf=&t=${Date.now()}`;
      const openDocRaw = await httpsGetText(openDocUrl, sourceUrl, 15000);
      const openDocJson = JSON.parse(openDocRaw) as {
        clientVars?: {
          title?: string;
          collab_client_vars?: {
            globalPadId?: string;
            rev?: number;
            header?: Array<{ d?: Array<{ id?: string; name?: string; hidden?: boolean }> }>;
            initialAttributedText?: { text?: Array<{ workbook?: string }> };
          };
        };
      };

      const cv = openDocJson.clientVars;
      const colab = cv?.collab_client_vars;
      const globalPadId = colab?.globalPadId;
      const rev = colab?.rev || 0;
      const docTitle = cv?.title || '免费分享电影合集资源表';

      if (!globalPadId) {
        throw new Error('未能解析腾讯文档标识，请确认该文档已开启公开只读权限');
      }

      const rawTabs = (colab?.header?.[0]?.d || []).filter(
        (t) => t.id && t.name && !t.hidden && !t.name.includes('导航')
      );
      const maxRowMap = parseWorkbookMaxRows(colab?.initialAttributedText?.text?.[0]?.workbook);

      const tabs: SheetTabSummary[] = [];
      const allItems: SheetResourceItem[] = [];
      const seenUrlPerSheet = new Set<string>();

      for (let tIdx = 0; tIdx < rawTabs.length; tIdx += 1) {
        const tab = rawTabs[tIdx];
        const sheetId = tab.id!;
        const sheetName = tab.name!.trim();
        const maxRow = maxRowMap.get(sheetId) || 500;

        this.emitProgress(win, {
          running: true,
          currentTab: sheetName,
          completedTabs: tIdx,
          totalTabs: rawTabs.length,
          discoveredItems: allItems.length,
          message: `正在解析「${sheetName}」(${tIdx + 1}/${rawTabs.length})…`,
        });

        const sheetItems = await this.fetchAndParseSheet(
          globalPadId,
          sheetId,
          sheetName,
          maxRow,
          rev,
          sourceUrl,
          seenUrlPerSheet
        );

        if (sheetItems.length > 0) {
          tabs.push({ id: sheetId, name: sheetName, count: sheetItems.length });
          allItems.push(...sheetItems);
        }
      }

      const catalog: ResourceCatalogData = {
        sourceUrl,
        title: docTitle,
        updatedAt: Date.now(),
        tabs,
        items: allItems,
      };

      this.saveCatalogCache(catalog);
      this.emitProgress(win, {
        running: false,
        completedTabs: rawTabs.length,
        totalTabs: rawTabs.length,
        discoveredItems: allItems.length,
        message: `同步完成：共解析 ${tabs.length} 个分类、${allItems.length} 部影视资源`,
      });

      return catalog;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '同步资源表失败';
      this.emitProgress(win, {
        running: false,
        completedTabs: 0,
        totalTabs: 0,
        discoveredItems: this.cachedData?.items.length || 0,
        message: `同步失败：${msg}`,
      });
      throw err;
    }
  }

  private async fetchAndParseSheet(
    globalPadId: string,
    sheetId: string,
    sheetName: string,
    estimatedMaxRow: number,
    rev: number,
    referer: string,
    seenUrlPerSheet: Set<string>
  ): Promise<SheetResourceItem[]> {
    const chunkSize = 400;
    const totalRows = Math.min(Math.max(estimatedMaxRow, 200), 6000);
    const items: SheetResourceItem[] = [];

    for (let start = 0; start < totalRows; start += chunkSize) {
      const end = Math.min(start + chunkSize - 1, totalRows);
      const url = `https://docs.qq.com/dop-api/get/sheet?padId=${encodeURIComponent(
        globalPadId
      )}&subId=${encodeURIComponent(sheetId)}&outformat=1&normal=1&startrow=${start}&endrow=${end}&rev=${rev}&wb=1`;

      let raw: string;
      try {
        raw = await httpsGetText(url, referer, 15000);
      } catch {
        break;
      }

      let json: {
        data?: {
          initialAttributedText?: {
            text?: Array<{ related_sheet?: string; max_row?: number }>;
          };
        };
      };
      try {
        json = JSON.parse(raw);
      } catch {
        break;
      }

      const block = json.data?.initialAttributedText?.text?.[0];
      if (!block?.related_sheet) break;

      const rows = decodeRelatedSheetRows(block.related_sheet);
      const sortedRowNums = Array.from(rows.keys()).sort((a, b) => a - b);

      for (const rowNum of sortedRowNums) {
        const cols = rows.get(rowNum)!;
        const colIndices = Object.keys(cols)
          .map(Number)
          .sort((a, b) => a - b);

        // 找出本行中所有的网盘链接与对应的文本列
        const linkEntries: Array<{ col: number; url: string; provider: CloudProvider; text: string }> =
          [];
        for (const colIdx of colIndices) {
          const cell = cols[colIdx];
          const candidateUrl = cell.url || extractUrlFromText(cell.text);
          if (!candidateUrl) continue;
          const provider = detectProvider(candidateUrl);
          if (!provider) continue;
          linkEntries.push({
            col: colIdx,
            url: candidateUrl,
            provider,
            text: cell.text,
          });
        }

        if (linkEntries.length === 0) continue;

        for (const link of linkEntries) {
          // 优先取链接列左侧最近的非 URL 文本列作为片名；若没有则取同行首个非 URL 文本或链接文字本身
          let rawTitle = '';
          for (let c = link.col - 1; c >= 0; c -= 1) {
            const candidate = cols[c];
            if (candidate && candidate.text && !/^https?:\/\//i.test(candidate.text)) {
              rawTitle = candidate.text;
              break;
            }
          }
          if (!rawTitle) {
            for (const colIdx of colIndices) {
              const candidate = cols[colIdx];
              if (candidate.text && !/^https?:\/\//i.test(candidate.text)) {
                rawTitle = candidate.text;
                break;
              }
            }
          }
          if (!rawTitle && link.text && !/^https?:\/\//i.test(link.text)) {
            rawTitle = link.text;
          }
          rawTitle = rawTitle.replace(/\r?\n/g, ' ').trim();
          if (!rawTitle || rawTitle.length < 2) continue;
          if (SKIP_TITLE_KEYWORDS.some((kw) => rawTitle.includes(kw))) continue;

          const { shareUrl, passcode: urlPwd } = normalizeShareUrl(link.url);
          const dedupKey = `${sheetId}::${shareUrl}`;
          if (seenUrlPerSheet.has(dedupKey)) continue;
          seenUrlPerSheet.add(dedupKey);

          // 若 URL 中没有 pwd，尝试从同行文本提取“提取码：xxxx”
          let passcode = urlPwd;
          if (!passcode) {
            const rowAllText = colIndices.map((idx) => cols[idx].text).join(' ');
            const pwdM = rowAllText.match(/(?:提取码|密码|码)[:：\s]*([A-Za-z0-9]{4})\b/);
            if (pwdM) passcode = pwdM[1];
          }

          const meta = extractTitleMetadata(rawTitle);
          const id = crypto
            .createHash('sha1')
            .update(`${sheetId}:${rowNum}:${shareUrl}`)
            .digest('hex')
            .slice(0, 14);

          items.push({
            id,
            sheetId,
            sheetName,
            rowIndex: rowNum,
            rawTitle,
            title: meta.title,
            year: meta.year,
            tags: meta.tags,
            note: meta.note,
            provider: link.provider,
            shareUrl,
            passcode,
          });
        }
      }

      if (typeof block.max_row === 'number' && end >= block.max_row - 1) {
        break;
      }
    }

    return items;
  }
}

export const tencentSheetService = new TencentSheetService();
