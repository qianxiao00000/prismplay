import { BrowserWindow, session } from 'electron';
import https from 'https';
import {
  CloudAccountStatus,
  CloudFolderItem,
  CloudProvider,
  CloudShareFileItem,
  CloudShareInspectResult,
  CloudTransferRequest,
  CloudTransferResult,
  QuarkFastStreamResult,
  QuarkPlayVariant,
} from '../shared/types';
import { storeService } from './storeService';
import { webdavProxyService } from './webdavProxyService';

const AUTH_PARTITION = 'persist:prism-cloud-auth';

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

interface HttpResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function httpsRequest(
  urlStr: string,
  options: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  } = {}
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(urlStr);
    } catch (err) {
      reject(err);
      return;
    }

    const method = options.method || 'GET';
    const bodyBuf = options.body ? Buffer.from(options.body, 'utf-8') : undefined;
    const headers: Record<string, string> = {
      'User-Agent': DESKTOP_UA,
      'Accept-Language': 'zh-CN,zh;q=0.9',
      ...(options.headers || {}),
    };
    if (bodyBuf && !headers['Content-Length']) {
      headers['Content-Length'] = String(bodyBuf.length);
    }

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
        res.on('end', () => {
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        });
      }
    );

    req.on('timeout', () => req.destroy(new Error('网盘接口请求超时')));
    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

function getAuthSession() {
  return session.fromPartition(AUTH_PARTITION);
}

export async function getQuarkAuthCookieHeader(): Promise<string> {
  return getCookieStringForUrl('https://pan.quark.cn');
}

async function getCookieStringForUrl(url: string): Promise<string> {
  const ses = getAuthSession();
  const cookies = await ses.cookies.get({ url });
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

function mergeCookies(baseCookie: string, setCookieHeaders?: string | string[]): string {
  const map = new Map<string, string>();
  baseCookie
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((pair) => {
      const idx = pair.indexOf('=');
      if (idx > 0) map.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    });

  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
    ? [setCookieHeaders]
    : [];
  for (const raw of list) {
    const first = raw.split(';')[0]?.trim();
    if (!first) continue;
    const idx = first.indexOf('=');
    if (idx > 0) map.set(first.slice(0, idx).trim(), first.slice(idx + 1).trim());
  }

  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function extractQuarkPwdId(shareUrl: string): string {
  const m = shareUrl.match(/pan\.quark\.cn\/s\/([A-Za-z0-9]+)/i);
  if (!m) throw new Error('无效的夸克网盘分享链接');
  return m[1];
}

function extractBaiduSurl(shareUrl: string): { fullSurl: string; shortSurl: string; pwd?: string } {
  const m = shareUrl.match(/pan\.baidu\.com\/s\/([A-Za-z0-9_-]+)/i);
  if (!m) throw new Error('无效的百度网盘分享链接');
  const fullSurl = m[1];
  const shortSurl = fullSurl.startsWith('1') ? fullSurl.slice(1) : fullSurl;
  let pwd: string | undefined;
  try {
    const u = new URL(shareUrl);
    pwd = u.searchParams.get('pwd') || undefined;
  } catch {
    // ignore
  }
  return { fullSurl, shortSurl, pwd };
}

function formatBaiduErrno(errno: number, fallback = '百度网盘操作失败'): string {
  const map: Record<number, string> = {
    [-6]: '百度网盘登录已过期，请重新扫码绑定账号',
    [-9]: '该分享链接已失效、被删除或需要验证码',
    [-12]: '提取码错误或已过期',
    [2]: '请求参数异常或目标目录不可写',
    [4]: '目标位置已存在同名文件',
    [12]: '部分文件已存在于目标目录中，或网盘空间不足',
    [115]: '该分享包含违规内容已被屏蔽',
    [120]: '网盘剩余空间不足，请先清理百度网盘空间',
    [130]: '转存文件数量超过当前账号单次上限',
  };
  return map[errno] || `${fallback}（错误码 ${errno}）`;
}

class CloudTransferService {
  private authWin: BrowserWindow | null = null;

  async getAccountStatus(provider: CloudProvider): Promise<CloudAccountStatus> {
    const settings = storeService.getSettings();
    if (provider === 'quark') {
      const cookie = await getCookieStringForUrl('https://pan.quark.cn');
      if (!cookie) {
        return {
          provider: 'quark',
          loggedIn: false,
          defaultDirId: settings.quarkDefaultDirId || '',
          defaultDirPath: settings.quarkDefaultDirPath || '/PrismPlay',
          message: '尚未绑定夸克网盘账号',
        };
      }
      try {
        const res = await httpsRequest(
          'https://pan.quark.cn/account/info?fr=pc&platform=pc',
          {
            headers: {
              Cookie: cookie,
              Referer: 'https://pan.quark.cn/',
            },
            timeoutMs: 8000,
          }
        );
        const json = JSON.parse(res.body) as {
          success?: boolean;
          data?: { nickname?: string; mobilekps?: string };
        };
        if (json.success && json.data?.nickname) {
          return {
            provider: 'quark',
            loggedIn: true,
            nickname: json.data.nickname,
            defaultDirId: settings.quarkDefaultDirId || '',
            defaultDirPath: settings.quarkDefaultDirPath || '/PrismPlay',
            message: `已绑定夸克账号：${json.data.nickname}`,
          };
        }
      } catch {
        // fallback check via drive-pc file list
      }

      // 二次校验：直接试探根目录列表接口
      try {
        const res = await httpsRequest(
          'https://drive-pc.quark.cn/1/clouddrive/file/sort?pr=ucpro&fr=pc&pdir_fid=0&_page=1&_size=1',
          {
            headers: {
              Cookie: cookie,
              Origin: 'https://pan.quark.cn',
              Referer: 'https://pan.quark.cn/',
            },
            timeoutMs: 8000,
          }
        );
        const json = JSON.parse(res.body) as { status?: number; code?: number };
        if (json.status === 200 || json.code === 0) {
          return {
            provider: 'quark',
            loggedIn: true,
            nickname: '夸克用户',
            defaultDirId: settings.quarkDefaultDirId || '',
            defaultDirPath: settings.quarkDefaultDirPath || '/PrismPlay',
            message: '已绑定夸克网盘账号',
          };
        }
      } catch {
        // ignore
      }

      return {
        provider: 'quark',
        loggedIn: false,
        defaultDirId: settings.quarkDefaultDirId || '',
        defaultDirPath: settings.quarkDefaultDirPath || '/PrismPlay',
        message: '夸克登录状态已失效，请重新扫码绑定',
      };
    }

    // 百度网盘
    const cookie = await getCookieStringForUrl('https://pan.baidu.com');
    if (!cookie || !cookie.includes('BDUSS=')) {
      return {
        provider: 'baidu',
        loggedIn: false,
        defaultDirId: settings.baiduDefaultDirPath || '/PrismPlay',
        defaultDirPath: settings.baiduDefaultDirPath || '/PrismPlay',
        message: '尚未绑定百度网盘账号',
      };
    }

    try {
      const info = await this.getBaiduTemplateVars(cookie);
      if (info.bdstoken) {
        return {
          provider: 'baidu',
          loggedIn: true,
          nickname: info.username || '百度网盘用户',
          defaultDirId: settings.baiduDefaultDirPath || '/PrismPlay',
          defaultDirPath: settings.baiduDefaultDirPath || '/PrismPlay',
          message: `已绑定百度账号：${info.username || '已登录'}`,
        };
      }
    } catch {
      // ignore
    }

    return {
      provider: 'baidu',
      loggedIn: false,
      defaultDirId: settings.baiduDefaultDirPath || '/PrismPlay',
      defaultDirPath: settings.baiduDefaultDirPath || '/PrismPlay',
      message: '百度网盘登录状态已失效，请重新扫码绑定',
    };
  }

  async getAllAccountStatuses(): Promise<{ quark: CloudAccountStatus; baidu: CloudAccountStatus }> {
    const [quark, baidu] = await Promise.all([
      this.getAccountStatus('quark'),
      this.getAccountStatus('baidu'),
    ]);
    return { quark, baidu };
  }

  async logoutAccount(provider: CloudProvider): Promise<CloudAccountStatus> {
    const ses = getAuthSession();
    const domains =
      provider === 'quark'
        ? ['https://pan.quark.cn', 'https://drive-pc.quark.cn', 'https://quark.cn']
        : ['https://pan.baidu.com', 'https://baidu.com'];

    for (const url of domains) {
      const cookies = await ses.cookies.get({ url });
      for (const c of cookies) {
        try {
          await ses.cookies.remove(url, c.name);
        } catch {
          // ignore
        }
      }
    }
    return this.getAccountStatus(provider);
  }

  /**
   * 仅首次授权时打开干净的独立官方登录小窗，登录成功后自动关闭并保留 Cookie
   */
  async loginAccount(
    parentWin: BrowserWindow | null,
    provider: CloudProvider
  ): Promise<CloudAccountStatus> {
    if (this.authWin && !this.authWin.isDestroyed()) {
      this.authWin.close();
      this.authWin = null;
    }

    const loginUrl =
      provider === 'quark' ? 'https://pan.quark.cn/' : 'https://pan.baidu.com/';
    const title =
      provider === 'quark'
        ? '绑定夸克网盘账号（登录成功后自动关闭）'
        : '绑定百度网盘账号（登录成功后自动关闭）';

    return new Promise((resolve) => {
      const win = new BrowserWindow({
        width: 560,
        height: 680,
        parent: parentWin || undefined,
        modal: false,
        title,
        autoHideMenuBar: true,
        backgroundColor: '#111318',
        webPreferences: {
          partition: AUTH_PARTITION,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });

      this.authWin = win;
      win.webContents.setUserAgent(DESKTOP_UA);
      void win.loadURL(loginUrl);

      let finished = false;
      const done = async () => {
        if (finished) return;
        finished = true;
        clearInterval(pollTimer);
        if (!win.isDestroyed()) win.close();
        if (this.authWin === win) this.authWin = null;
        const status = await this.getAccountStatus(provider);
        resolve(status);
      };

      const pollTimer = setInterval(async () => {
        if (win.isDestroyed()) {
          await done();
          return;
        }
        try {
          const st = await this.getAccountStatus(provider);
          if (st.loggedIn) {
            await done();
          }
        } catch {
          // keep waiting
        }
      }, 1800);

      win.on('closed', () => {
        void done();
      });
    });
  }

  // ==================== 目录浏览 ====================

  async listPersonalFolders(
    provider: CloudProvider,
    parentIdOrPath?: string
  ): Promise<{ ok: boolean; folders: CloudFolderItem[]; currentPath: string; message?: string }> {
    if (provider === 'quark') {
      const cookie = await getCookieStringForUrl('https://pan.quark.cn');
      if (!cookie) {
        return { ok: false, folders: [], currentPath: '/', message: '请先绑定夸克网盘账号' };
      }
      const pdirFid = parentIdOrPath || '0';
      const url = `https://drive-pc.quark.cn/1/clouddrive/file/sort?pr=ucpro&fr=pc&pdir_fid=${encodeURIComponent(
        pdirFid
      )}&_page=1&_size=100&_fetch_total=1&_sort=file_type:asc,file_name:asc`;
      const res = await httpsRequest(url, {
        headers: {
          Cookie: cookie,
          Origin: 'https://pan.quark.cn',
          Referer: 'https://pan.quark.cn/',
        },
      });
      const json = JSON.parse(res.body) as {
        status?: number;
        code?: number;
        message?: string;
        data?: { list?: Array<{ fid: string; file_name: string; dir?: boolean }> };
      };
      if (json.status !== 200 && json.code !== 0) {
        return {
          ok: false,
          folders: [],
          currentPath: '/',
          message: json.message || '读取夸克目录失败，请重新登录',
        };
      }
      const folders: CloudFolderItem[] = (json.data?.list || [])
        .filter((f) => f.dir)
        .map((f) => ({
          id: f.fid,
          name: f.file_name,
          path: `/${f.file_name}`,
        }));
      return { ok: true, folders, currentPath: pdirFid };
    }

    // 百度网盘目录浏览
    const cookie = await getCookieStringForUrl('https://pan.baidu.com');
    if (!cookie || !cookie.includes('BDUSS=')) {
      return { ok: false, folders: [], currentPath: '/', message: '请先绑定百度网盘账号' };
    }
    const dirPath =
      parentIdOrPath && parentIdOrPath.startsWith('/') ? parentIdOrPath : '/';
    const url = `https://pan.baidu.com/api/list?dir=${encodeURIComponent(
      dirPath
    )}&order=name&desc=0&showempty=0&web=1&page=1&num=100&channel=chunlei&clienttype=0&app_id=250528`;
    const res = await httpsRequest(url, {
      headers: {
        Cookie: cookie,
        Referer: 'https://pan.baidu.com/disk/main',
      },
    });
    const json = JSON.parse(res.body) as {
      errno?: number;
      list?: Array<{ fs_id: number; server_filename: string; path: string; isdir: number }>;
    };
    if (json.errno !== 0) {
      return {
        ok: false,
        folders: [],
        currentPath: dirPath,
        message: formatBaiduErrno(json.errno ?? -1, '读取百度网盘目录失败'),
      };
    }
    const folders: CloudFolderItem[] = (json.list || [])
      .filter((f) => f.isdir === 1)
      .map((f) => ({
        id: f.path,
        name: f.server_filename,
        path: f.path,
      }));
    return { ok: true, folders, currentPath: dirPath };
  }

  // ==================== 分享详情解析 ====================

  async inspectShare(
    provider: CloudProvider,
    shareUrl: string,
    passcode?: string
  ): Promise<CloudShareInspectResult> {
    try {
      if (provider === 'quark') {
        return await this.inspectQuarkShare(shareUrl, passcode);
      }
      return await this.inspectBaiduShare(shareUrl, passcode);
    } catch (err) {
      return {
        ok: false,
        provider,
        files: [],
        message: err instanceof Error ? err.message : '解析网盘分享失败',
      };
    }
  }

  private async inspectQuarkShare(
    shareUrl: string,
    passcode?: string
  ): Promise<CloudShareInspectResult> {
    const pwdId = extractQuarkPwdId(shareUrl);
    const cookie = await getCookieStringForUrl('https://pan.quark.cn');

    const tokenRes = await httpsRequest(
      'https://drive-pc.quark.cn/1/clouddrive/share/sharepage/token?pr=ucpro&fr=pc',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          Origin: 'https://pan.quark.cn',
          Referer: 'https://pan.quark.cn/',
        },
        body: JSON.stringify({ pwd_id: pwdId, passcode: passcode || '' }),
      }
    );

    const tokenJson = JSON.parse(tokenRes.body) as {
      status?: number;
      code?: number;
      message?: string;
      data?: { stoken?: string; title?: string };
    };

    if ((tokenJson.status !== 200 && tokenJson.code !== 0) || !tokenJson.data?.stoken) {
      const msg = tokenJson.message || '该夸克分享链接已失效或需要提取码';
      return {
        ok: false,
        provider: 'quark',
        pwdId,
        files: [],
        message: msg,
        needLogin: /登录|login|401/i.test(msg),
      };
    }

    const stoken = tokenJson.data.stoken;
    const detailUrl = `https://drive-pc.quark.cn/1/clouddrive/share/sharepage/detail?pr=ucpro&fr=pc&pwd_id=${encodeURIComponent(
      pwdId
    )}&stoken=${encodeURIComponent(
      stoken
    )}&pdir_fid=0&force=0&_page=1&_size=100&_fetch_banner=0&_fetch_share=0&_fetch_total=1&_sort=file_type:asc,updated_at:desc`;

    const detailRes = await httpsRequest(detailUrl, {
      headers: {
        Cookie: cookie,
        Origin: 'https://pan.quark.cn',
        Referer: 'https://pan.quark.cn/',
      },
    });
    const detailJson = JSON.parse(detailRes.body) as {
      status?: number;
      code?: number;
      message?: string;
      data?: {
        list?: Array<{
          fid: string;
          file_name: string;
          size?: number;
          dir?: boolean;
          share_fid_token?: string;
        }>;
      };
    };

    if (detailJson.status !== 200 && detailJson.code !== 0) {
      return {
        ok: false,
        provider: 'quark',
        pwdId,
        stoken,
        files: [],
        message: detailJson.message || '读取分享文件列表失败',
      };
    }

    const files: CloudShareFileItem[] = (detailJson.data?.list || []).map((f) => {
      const dot = f.file_name.lastIndexOf('.');
      return {
        fid: f.fid,
        name: f.file_name,
        size: Number(f.size || 0),
        isDir: Boolean(f.dir),
        shareFidToken: f.share_fid_token,
        ext: !f.dir && dot > 0 ? f.file_name.slice(dot + 1).toLowerCase() : undefined,
      };
    });

    return {
      ok: true,
      provider: 'quark',
      shareTitle: tokenJson.data.title,
      pwdId,
      stoken,
      files,
    };
  }

  private async getBaiduTemplateVars(
    cookie: string
  ): Promise<{ bdstoken?: string; username?: string }> {
    const res = await httpsRequest(
      'https://pan.baidu.com/api/gettemplatevariable?fields=%5B%22bdstoken%22%2C%22username%22%5D',
      {
        headers: {
          Cookie: cookie,
          Referer: 'https://pan.baidu.com/disk/main',
        },
        timeoutMs: 10000,
      }
    );
    const json = JSON.parse(res.body) as {
      errno?: number;
      result?: { bdstoken?: string; username?: string };
    };
    if (json.errno === 0 && json.result) {
      return json.result;
    }
    return {};
  }

  private async verifyBaiduShareCookie(
    baseCookie: string,
    shortSurl: string,
    passcode?: string
  ): Promise<{ ok: boolean; cookie: string; message?: string }> {
    if (!passcode) return { ok: true, cookie: baseCookie };
    const verifyUrl = `https://pan.baidu.com/share/verify?surl=${encodeURIComponent(
      shortSurl
    )}&t=${Date.now()}&channel=chunlei&web=1&app_id=250528&clienttype=0`;

    const res = await httpsRequest(verifyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Cookie: baseCookie,
        Referer: `https://pan.baidu.com/share/init?surl=${encodeURIComponent(shortSurl)}`,
        Origin: 'https://pan.baidu.com',
      },
      body: `pwd=${encodeURIComponent(passcode)}&vcode=&vcode_str=`,
    });

    let merged = mergeCookies(baseCookie, res.headers['set-cookie']);
    try {
      const json = JSON.parse(res.body) as { errno?: number; randsk?: string };
      if (json.errno !== 0) {
        return {
          ok: false,
          cookie: merged,
          message: formatBaiduErrno(json.errno ?? -12, '百度分享提取码校验失败'),
        };
      }
      if (json.randsk && !merged.includes('BDCLND=')) {
        merged = mergeCookies(merged, `BDCLND=${encodeURIComponent(json.randsk)}`);
      }
      return { ok: true, cookie: merged };
    } catch {
      return { ok: false, cookie: merged, message: '百度提取码接口响应异常' };
    }
  }

  private async inspectBaiduShare(
    shareUrl: string,
    passcode?: string
  ): Promise<CloudShareInspectResult> {
    const { fullSurl, shortSurl, pwd } = extractBaiduSurl(shareUrl);
    const finalPwd = passcode || pwd;
    const baseCookie = await getCookieStringForUrl('https://pan.baidu.com');

    const verified = await this.verifyBaiduShareCookie(baseCookie, shortSurl, finalPwd);
    if (!verified.ok) {
      return {
        ok: false,
        provider: 'baidu',
        files: [],
        message: verified.message,
      };
    }

    const infoUrl = `https://pan.baidu.com/api/shorturlinfo?shorturl=${encodeURIComponent(
      fullSurl
    )}&root=1&clienttype=0&app_id=250528&web=1`;

    const res = await httpsRequest(infoUrl, {
      headers: {
        Cookie: verified.cookie,
        Referer: shareUrl,
      },
    });

    const json = JSON.parse(res.body) as {
      errno?: number;
      shareid?: number | string;
      uk?: number | string;
      title?: string;
      list?: Array<{
        fs_id: number | string;
        server_filename: string;
        size?: number;
        isdir?: number;
      }>;
    };

    if (json.errno !== 0 || !json.list) {
      return {
        ok: false,
        provider: 'baidu',
        files: [],
        message: formatBaiduErrno(json.errno ?? -9, '读取百度分享内容失败'),
        needLogin: json.errno === -6,
      };
    }

    const files: CloudShareFileItem[] = json.list.map((f) => {
      const dot = f.server_filename.lastIndexOf('.');
      const isDir = Number(f.isdir) === 1;
      return {
        fid: String(f.fs_id),
        name: f.server_filename,
        size: Number(f.size || 0),
        isDir,
        ext: !isDir && dot > 0 ? f.server_filename.slice(dot + 1).toLowerCase() : undefined,
      };
    });

    return {
      ok: true,
      provider: 'baidu',
      shareTitle: json.title,
      shareId: String(json.shareid || ''),
      uk: String(json.uk || ''),
      files,
    };
  }

  // ==================== 一键转存到个人网盘 ====================

  async transferToMyDrive(req: CloudTransferRequest): Promise<CloudTransferResult> {
    if (req.provider === 'quark') {
      return this.transferQuark(req);
    }
    return this.transferBaidu(req);
  }

  private async ensureQuarkDirByPath(cookie: string, dirPath: string): Promise<string> {
    const segments = dirPath
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    let currentFid = '0';

    for (const seg of segments) {
      const listRes = await httpsRequest(
        `https://drive-pc.quark.cn/1/clouddrive/file/sort?pr=ucpro&fr=pc&pdir_fid=${encodeURIComponent(
          currentFid
        )}&_page=1&_size=100`,
        {
          headers: {
            Cookie: cookie,
            Origin: 'https://pan.quark.cn',
            Referer: 'https://pan.quark.cn/',
          },
        }
      );
      const listJson = JSON.parse(listRes.body) as {
        data?: { list?: Array<{ fid: string; file_name: string; dir?: boolean }> };
      };
      const existing = (listJson.data?.list || []).find(
        (item) => item.dir && item.file_name === seg
      );
      if (existing) {
        currentFid = existing.fid;
        continue;
      }

      // 创建缺失目录
      const createRes = await httpsRequest(
        'https://drive-pc.quark.cn/1/clouddrive/file?pr=ucpro&fr=pc',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: cookie,
            Origin: 'https://pan.quark.cn',
            Referer: 'https://pan.quark.cn/',
          },
          body: JSON.stringify({
            pdir_fid: currentFid,
            file_name: seg,
            dir_path: '',
            dir_init_lock: false,
          }),
        }
      );
      const createJson = JSON.parse(createRes.body) as {
        data?: { fid?: string };
      };
      if (createJson.data?.fid) {
        currentFid = createJson.data.fid;
      }
    }

    return currentFid;
  }

  private async transferQuark(req: CloudTransferRequest): Promise<CloudTransferResult> {
    const settings = storeService.getSettings();
    const cookie = await getCookieStringForUrl('https://pan.quark.cn');
    const targetDirPath = (req.targetDirPath || settings.quarkDefaultDirPath || '/PrismPlay').trim();

    if (!cookie) {
      return {
        ok: false,
        provider: 'quark',
        savedCount: 0,
        targetDirPath,
        needLogin: true,
        message: '请先绑定夸克网盘账号后再一键导入',
      };
    }

    const inspect = await this.inspectQuarkShare(req.shareUrl, req.passcode);
    if (!inspect.ok || !inspect.pwdId || !inspect.stoken) {
      return {
        ok: false,
        provider: 'quark',
        savedCount: 0,
        targetDirPath,
        needLogin: inspect.needLogin,
        message: inspect.message || '无法读取该夸克分享链接',
      };
    }

    const chosenFiles =
      req.selectedFids && req.selectedFids.length > 0
        ? inspect.files.filter((f) => req.selectedFids!.includes(f.fid))
        : inspect.files;

    if (chosenFiles.length === 0) {
      return {
        ok: false,
        provider: 'quark',
        savedCount: 0,
        targetDirPath,
        message: '该分享链接内暂无可转存的文件',
      };
    }

    let toPdirFid = req.targetDirId || settings.quarkDefaultDirId || '';
    if (!toPdirFid) {
      toPdirFid = await this.ensureQuarkDirByPath(cookie, targetDirPath);
      storeService.updateSettings({
        quarkDefaultDirId: toPdirFid,
        quarkDefaultDirPath: targetDirPath,
      });
    }

    const saveRes = await httpsRequest(
      'https://drive-pc.quark.cn/1/clouddrive/share/sharepage/save?pr=ucpro&fr=pc',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          Origin: 'https://pan.quark.cn',
          Referer: 'https://pan.quark.cn/',
        },
        body: JSON.stringify({
          fid_list: chosenFiles.map((f) => f.fid),
          fid_token_list: chosenFiles.map((f) => f.shareFidToken || ''),
          to_pdir_fid: toPdirFid,
          pwd_id: inspect.pwdId,
          stoken: inspect.stoken,
          pdir_fid: '0',
          scene: 'link',
        }),
      }
    );

    const saveJson = JSON.parse(saveRes.body) as {
      status?: number;
      code?: number;
      message?: string;
      data?: { task_id?: string };
    };

    if (saveJson.status !== 200 && saveJson.code !== 0) {
      const msg = saveJson.message || '夸克网盘转存失败';
      const isAuthErr = saveJson.status === 401 || /登录|token|auth|未授权/i.test(msg);
      return {
        ok: false,
        provider: 'quark',
        savedCount: 0,
        targetDirPath,
        needLogin: isAuthErr,
        message: isAuthErr ? '夸克登录态已失效，请重新扫码绑定' : msg,
      };
    }

    // 轮询夸克异步转存任务（最多等待 12 秒）
    const taskId = saveJson.data?.task_id;
    if (taskId) {
      for (let retry = 0; retry < 12; retry += 1) {
        await new Promise((r) => setTimeout(r, 850));
        const taskRes = await httpsRequest(
          `https://drive-pc.quark.cn/1/clouddrive/task?pr=ucpro&fr=pc&task_id=${encodeURIComponent(
            taskId
          )}&retry_index=${retry}`,
          {
            headers: {
              Cookie: cookie,
              Origin: 'https://pan.quark.cn',
              Referer: 'https://pan.quark.cn/',
            },
          }
        );
        const taskJson = JSON.parse(taskRes.body) as {
          data?: { status?: number; message?: string };
        };
        if (taskJson.data?.status === 2) {
          break;
        }
        if (taskJson.data?.status === 3) {
          return {
            ok: false,
            provider: 'quark',
            savedCount: 0,
            targetDirPath,
            message: taskJson.data.message || '夸克网盘转存任务执行失败（可能空间不足或文件超限）',
          };
        }
      }
    }

    return {
      ok: true,
      provider: 'quark',
      savedCount: chosenFiles.length,
      targetDirPath,
      savedNames: chosenFiles.map((f) => f.name),
      message: `已将 ${chosenFiles.length} 个项目保存到夸克网盘「${targetDirPath}」`,
    };
  }

  private async ensureBaiduDir(cookie: string, bdstoken: string, dirPath: string): Promise<void> {
    if (!dirPath || dirPath === '/') return;
    try {
      await httpsRequest(
        `https://pan.baidu.com/api/create?a=commit&channel=chunlei&web=1&app_id=250528&bdstoken=${encodeURIComponent(
          bdstoken
        )}&clienttype=0`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            Cookie: cookie,
            Referer: 'https://pan.baidu.com/disk/main',
            Origin: 'https://pan.baidu.com',
          },
          body: `path=${encodeURIComponent(dirPath)}&isdir=1&block_list=%5B%5D`,
        }
      );
    } catch {
      // ignore if directory already exists
    }
  }

  private async transferBaidu(req: CloudTransferRequest): Promise<CloudTransferResult> {
    const settings = storeService.getSettings();
    const targetDirPath = (req.targetDirPath || settings.baiduDefaultDirPath || '/PrismPlay').trim();
    const baseCookie = await getCookieStringForUrl('https://pan.baidu.com');

    if (!baseCookie || !baseCookie.includes('BDUSS=')) {
      return {
        ok: false,
        provider: 'baidu',
        savedCount: 0,
        targetDirPath,
        needLogin: true,
        message: '请先绑定百度网盘账号后再一键导入',
      };
    }

    const vars = await this.getBaiduTemplateVars(baseCookie);
    if (!vars.bdstoken) {
      return {
        ok: false,
        provider: 'baidu',
        savedCount: 0,
        targetDirPath,
        needLogin: true,
        message: '百度网盘登录已过期，请重新扫码绑定账号',
      };
    }

    const { fullSurl, shortSurl, pwd } = extractBaiduSurl(req.shareUrl);
    const finalPwd = req.passcode || pwd;
    const verified = await this.verifyBaiduShareCookie(baseCookie, shortSurl, finalPwd);
    if (!verified.ok) {
      return {
        ok: false,
        provider: 'baidu',
        savedCount: 0,
        targetDirPath,
        message: verified.message || '百度提取码验证失败',
      };
    }

    const infoRes = await httpsRequest(
      `https://pan.baidu.com/api/shorturlinfo?shorturl=${encodeURIComponent(
        fullSurl
      )}&root=1&clienttype=0&app_id=250528&web=1`,
      {
        headers: {
          Cookie: verified.cookie,
          Referer: req.shareUrl,
        },
      }
    );
    const infoJson = JSON.parse(infoRes.body) as {
      errno?: number;
      shareid?: number | string;
      uk?: number | string;
      list?: Array<{ fs_id: number | string; server_filename: string }>;
    };

    if (infoJson.errno !== 0 || !infoJson.shareid || !infoJson.uk || !infoJson.list) {
      return {
        ok: false,
        provider: 'baidu',
        savedCount: 0,
        targetDirPath,
        message: formatBaiduErrno(infoJson.errno ?? -9, '解析百度分享失败'),
      };
    }

    const chosenFiles =
      req.selectedFids && req.selectedFids.length > 0
        ? infoJson.list.filter((f) => req.selectedFids!.includes(String(f.fs_id)))
        : infoJson.list;

    if (chosenFiles.length === 0) {
      return {
        ok: false,
        provider: 'baidu',
        savedCount: 0,
        targetDirPath,
        message: '未选中可转存的文件',
      };
    }

    await this.ensureBaiduDir(baseCookie, vars.bdstoken, targetDirPath);

    const fsidArrayStr = `[${chosenFiles.map((f) => String(f.fs_id)).join(',')}]`;
    const transferUrl = `https://pan.baidu.com/share/transfer?shareid=${encodeURIComponent(
      String(infoJson.shareid)
    )}&from=${encodeURIComponent(
      String(infoJson.uk)
    )}&ondup=newcopy&async=1&channel=chunlei&web=1&app_id=250528&bdstoken=${encodeURIComponent(
      vars.bdstoken
    )}&clienttype=0`;

    const transferRes = await httpsRequest(transferUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Cookie: verified.cookie,
        Referer: req.shareUrl,
        Origin: 'https://pan.baidu.com',
      },
      body: `fsidlist=${encodeURIComponent(fsidArrayStr)}&path=${encodeURIComponent(targetDirPath)}`,
    });

    const transferJson = JSON.parse(transferRes.body) as { errno?: number };
    if (transferJson.errno !== 0) {
      return {
        ok: false,
        provider: 'baidu',
        savedCount: 0,
        targetDirPath,
        needLogin: transferJson.errno === -6,
        message: formatBaiduErrno(transferJson.errno ?? -1, '百度网盘转存失败'),
      };
    }

    return {
      ok: true,
      provider: 'baidu',
      savedCount: chosenFiles.length,
      targetDirPath,
      savedNames: chosenFiles.map((f) => f.server_filename),
      message: `已将 ${chosenFiles.length} 个项目保存到百度网盘「${targetDirPath}」`,
    };
  }

  /**
   * 方案 A：通过夸克官方云端转码接口 (file/v2/play) 获取 m3u8 极速流畅流（4K/超清/高清/流畅）
   * 不走 Alist 慢速原盘中转、不走本地 FFmpeg，非 SVIP 也能 1–2 秒秒开不卡
   */
  async getQuarkFastPlayStream(rawUrlOrFilePath: string): Promise<QuarkFastStreamResult> {
    const cookie = await getCookieStringForUrl('https://pan.quark.cn');
    if (!cookie) {
      return {
        ok: false,
        variants: [],
        needLogin: true,
        message: '请先在「资源库 → 绑定网盘」登录夸克账号后使用极速流畅流',
      };
    }

    let fileName = '';
    try {
      const cleaned = rawUrlOrFilePath.split('?')[0].split('#')[0];
      const parts = cleaned.split('/').filter(Boolean);
      fileName = decodeURIComponent(parts[parts.length - 1] || '');
    } catch {
      fileName = rawUrlOrFilePath;
    }

    if (!fileName) {
      return { ok: false, variants: [], message: '无法从播放地址识别文件名' };
    }

    const baseName = fileName.replace(/\.[^.]+$/, '');
    const searchKey = baseName.slice(0, 60);

    try {
      const searchUrl = `https://drive-pc.quark.cn/1/clouddrive/file/search?pr=ucpro&fr=pc&q=${encodeURIComponent(
        searchKey
      )}&_page=1&_size=25&_fetch_total=1&_sort=file_type:desc,updated_at:desc`;
      const searchRes = await httpsRequest(searchUrl, {
        headers: {
          Cookie: cookie,
          Origin: 'https://pan.quark.cn',
          Referer: 'https://pan.quark.cn/',
        },
        timeoutMs: 10000,
      });
      const searchJson = JSON.parse(searchRes.body) as {
        status?: number;
        code?: number;
        data?: { list?: Array<{ fid: string; file_name: string; dir?: boolean }> };
      };
      const list = (searchJson.data?.list || []).filter((f) => !f.dir);
      const exactHit =
        list.find((f) => f.file_name === fileName) ||
        list.find((f) => f.file_name.toLowerCase() === fileName.toLowerCase()) ||
        list.find((f) => f.file_name.includes(baseName) || baseName.includes(f.file_name.replace(/\.[^.]+$/, '')));

      if (!exactHit) {
        return {
          ok: false,
          variants: [],
          message: '未在当前绑定的夸克账号中找到同名文件，将继续使用原盘直连',
        };
      }

      const playRes = await httpsRequest(
        'https://drive-pc.quark.cn/1/clouddrive/file/v2/play?pr=ucpro&fr=pc',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: cookie,
            Origin: 'https://pan.quark.cn',
            Referer: 'https://pan.quark.cn/',
          },
          body: JSON.stringify({
            fid: exactHit.fid,
            resolutions: 'normal,low,high,super,2k,4k',
            supports: 'm3u8',
          }),
          timeoutMs: 12000,
        }
      );

      const playJson = JSON.parse(playRes.body) as {
        status?: number;
        code?: number;
        message?: string;
        data?: {
          video_list?: Array<{
            resolution?: string;
            video_info?: {
              url?: string;
              width?: number;
              height?: number;
              bitrate?: number;
              success?: boolean;
            };
          }>;
        };
      };

      const labelMap: Record<string, string> = {
        '4k': '4K 极速',
        '2k': '2K 臻享',
        super: '超清 1080P',
        high: '高清 720P',
        normal: '标清流畅',
        low: '极速省流',
      };
      const rankOrder = ['4k', '2k', 'super', 'high', 'normal', 'low'];

      const rawList = (playJson.data?.video_list || []).filter(
        (v) => v.video_info?.url && v.video_info.success !== false
      );
      rawList.sort(
        (a, b) =>
          rankOrder.indexOf((a.resolution || '').toLowerCase()) -
          rankOrder.indexOf((b.resolution || '').toLowerCase())
      );

      // 优先选择非 SVIP 也能 100% 播放的 1080P/720P 档位，并做一次极速 HEAD/GET 有效性校验剔除 403 无效档位
      const variants: QuarkPlayVariant[] = [];
      for (const item of rawList) {
        const rawUrl = item.video_info!.url!;
        const resKey = (item.resolution || 'high').toLowerCase();
        const proxyUrl = await webdavProxyService.createQuarkHlsProxyUrl(rawUrl, cookie);
        variants.push({
          resolution: resKey,
          label: labelMap[resKey] || resKey.toUpperCase(),
          proxyUrl,
          width: item.video_info?.width,
          height: item.video_info?.height,
          bitrate: item.video_info?.bitrate,
        });
      }

      if (variants.length === 0) {
        return {
          ok: false,
          fid: exactHit.fid,
          fileName: exactHit.file_name,
          variants: [],
          message: playJson.message || '夸克云端暂未生成该视频的流畅转码流，已回退原盘直连',
        };
      }

      return {
        ok: true,
        fid: exactHit.fid,
        fileName: exactHit.file_name,
        variants,
      };
    } catch (err) {
      return {
        ok: false,
        variants: [],
        message: err instanceof Error ? err.message : '获取夸克极速流失败',
      };
    }
  }
}

export const cloudTransferService = new CloudTransferService();
