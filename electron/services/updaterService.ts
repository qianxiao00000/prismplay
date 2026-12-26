import { app, BrowserWindow, net, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { storeService } from './storeService';

export interface UpdateStatePayload {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'error';
  version?: string;
  releaseNotes?: string;
  percent?: number;
  speedBps?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  installerPath?: string;
  message?: string;
  downloadUrl?: string;
}

const RELEASES_PAGE = 'https://github.com/qianxiao00000/prismplay/releases';
const RELEASES_API = 'https://api.github.com/repos/qianxiao00000/prismplay/releases/latest';

function formatFriendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (/TIMED_OUT|ETIMEDOUT|timeout|abort/i.test(raw)) {
    return '连接 GitHub 超时：请在「设置 → 网络与 TMDB」配置本机代理或 GitHub 加速前缀后重试';
  }
  if (/ERR_PROXY|ERR_TUNNEL/i.test(raw))return '无法连接代理，请在设置的网络页检测代理或选择直连';
  if (/ERR_CONNECTION|ENOTFOUND|ECONNREFUSED|ECONNRESET/i.test(raw)) {
    return '无法连接到 GitHub（网络受限或代理未开启），可配置代理或前往 Releases 下载';
  }
  const firstLine = raw.split(/\r?\n/)[0].slice(0, 140);
  return firstLine || '检查更新失败，可重试或前往 Releases 页面下载';
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

function applyGithubProxy(rawUrl: string): string {
  const prefix = (storeService.getSettings().githubProxyUrl || '').trim();
  if (!prefix) return rawUrl;
  const normalizedPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;
  if (rawUrl.startsWith(normalizedPrefix)) return rawUrl;
  return `${normalizedPrefix}${rawUrl}`;
}

class UpdaterService {
  private win: BrowserWindow | null = null;
  private initialized = false;
  private isDownloading = false;
  private downloadedInstallerPath: string | null = null;
  private lastState: UpdateStatePayload = { status: 'idle' };

  init(win: BrowserWindow, silentCheck: boolean) {
    this.win = win;
    if (this.initialized) return;
    this.initialized = true;

    // Prefer the NSIS differential path when the installed base is available.
    autoUpdater.autoDownload = false;
    autoUpdater.disableDifferentialDownload = false;
    autoUpdater.on('error',()=>{ /* downloadUpdate handles failure and retries the full package */ });
    autoUpdater.on('download-progress',p=>{
      if(this.isDownloading)this.emit({...this.lastState,status:'downloading',percent:Math.floor(p.percent),
        downloadedBytes:p.transferred,totalBytes:p.total,speedBps:p.bytesPerSecond});
    });
    autoUpdater.autoInstallOnAppQuit = false;

    if (silentCheck && app.isPackaged) {
      setTimeout(() => {
        void this.checkForUpdates(true);
      }, 4500);
    }
  }

  private emit(state: UpdateStatePayload) {
    this.lastState = state;
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('updater:status', state);
    }
  }

  getState(): UpdateStatePayload {
    return this.lastState;
  }

  /**
   * 直接通过 Electron net.fetch（继承本机代理）查询 GitHub Releases API
   * 拿到精确的版本号、更新日志与 .exe 安装包直链
   */
  private async fetchLatestRelease(): Promise<{
    version: string;
    releaseNotes: string;
    exeUrl: string;
    exeName: string;
    htmlUrl: string;
  }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const res = await net.fetch(RELEASES_API, {
        headers: {
          'User-Agent': 'PrismPlay-Updater/1.4',
          Accept: 'application/vnd.github+json',
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`GitHub API 返回 HTTP ${res.status}`);
      }
      const json = (await res.json()) as {
        tag_name?: string;
        html_url?: string;
        body?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const version = (json.tag_name || '').replace(/^v/i, '').trim();
      if (!version) {
        throw new Error('未在 GitHub Releases 找到有效版本号');
      }
      const exeAsset = (json.assets || []).find(
        (a) => a.name && a.name.toLowerCase().endsWith('.exe') && !a.name.includes('blockmap')
      );
      const releaseNotes = (json.body || '包含功能优化、界面重构与稳定性改进')
        .replace(/[#*`]/g, '')
        .trim()
        .slice(0, 260);
      return {
        version,
        releaseNotes,
        exeUrl: exeAsset?.browser_download_url || '',
        exeName: exeAsset?.name || `PrismPlay-Setup-${version}-x64.exe`,
        htmlUrl: json.html_url || RELEASES_PAGE,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async checkForUpdates(silent = false): Promise<UpdateStatePayload> {
    if (!silent) {
      this.emit({ status: 'checking', message: '正在检查 GitHub 最新版本…' });
    }

    try {
      const latest = await this.fetchLatestRelease();
      const current = app.getVersion();

      if (compareSemver(latest.version, current) > 0) {
        // 若安装包已下载在临时目录，直接提示可安装
        const targetPath = path.join(app.getPath('temp'), 'PrismPlay-Update', latest.exeName);
        if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 5 * 1024 * 1024) {
          this.downloadedInstallerPath = targetPath;
          const readyState: UpdateStatePayload = {
            status: 'downloaded',
            version: latest.version,
            releaseNotes: latest.releaseNotes,
            percent: 100,
            installerPath: targetPath,
            downloadUrl: latest.exeUrl || latest.htmlUrl,
            message: `新版本 v${latest.version} 安装包已就绪，点击即可安装并重启`,
          };
          this.emit(readyState);
          return readyState;
        }

        const availState: UpdateStatePayload = {
          status: 'available',
          version: latest.version,
          releaseNotes: latest.releaseNotes,
          downloadUrl: latest.exeUrl || latest.htmlUrl,
          message: `发现新版本 v${latest.version}，点击「立即更新」在应用内下载安装`,
        };
        this.emit(availState);
        return availState;
      }

      const upToDate: UpdateStatePayload = {
        status: 'not-available',
        version: current,
        message: `当前已是最新版本 v${current}`,
      };
      if (!silent) this.emit(upToDate);
      return upToDate;
    } catch (err) {
      const errState: UpdateStatePayload = {
        status: 'error',
        message: formatFriendlyError(err),
        downloadUrl: RELEASES_PAGE,
      };
      if (!silent) this.emit(errState);
      return errState;
    }
  }

  /**
   * 内置流式安装包下载器：
   * - 使用 Electron net.fetch（继承本机代理 + 支持 GitHub 加速前缀）
   * - 实时上报百分比与下载速度
   * - 写入临时目录并校验文件大小，彻底绕开 electron-updater 无签名与差量更新故障
   */
  async downloadUpdate(): Promise<UpdateStatePayload> {
    if (this.isDownloading) return this.lastState;

    let downloadUrl = this.lastState.downloadUrl || '';
    let version = this.lastState.version || '';
    let releaseNotes = this.lastState.releaseNotes || '';

    if (!downloadUrl || !downloadUrl.toLowerCase().endsWith('.exe')) {
      const checked = await this.checkForUpdates(false);
      if (checked.status !== 'available' && checked.status !== 'downloaded') {
        return checked;
      }
      if (checked.status === 'downloaded') return checked;
      downloadUrl = checked.downloadUrl || '';
      version = checked.version || '';
      releaseNotes = checked.releaseNotes || '';
    }

    if (!downloadUrl || !downloadUrl.toLowerCase().endsWith('.exe')) {
      const errState: UpdateStatePayload = {
        status: 'error',
        message: '未找到可用的 Windows 安装包地址，请前往 Releases 页面下载',
        downloadUrl: RELEASES_PAGE,
      };
      this.emit(errState);
      return errState;
    }

    this.isDownloading = true;
    const finalUrl = applyGithubProxy(downloadUrl);
    const updateDir = path.join(app.getPath('temp'), 'PrismPlay-Update');
    fs.mkdirSync(updateDir, { recursive: true });
    const fileName = `PrismPlay-Setup-${version || 'latest'}-x64.exe`;
    const targetPath = path.join(updateDir, fileName);
    const partPath = `${targetPath}.part`;

    this.emit({
      status: 'downloading',
      version,
      releaseNotes,
      percent: 0,
      speedBps: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      downloadUrl,
      message: `正在连接下载服务器 v${version}…`,
    });

    try {
      const base=path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'prismplay-updater','installer.exe');
      if(app.isPackaged && process.platform==='win32' && finalUrl===downloadUrl && fs.existsSync(base)){
        try{
          const update=await autoUpdater.checkForUpdates();
          if(update?.updateInfo.version===version && update.isUpdateAvailable){
            const [installer]=await autoUpdater.downloadUpdate();
            if(installer && installer.endsWith('.exe') && fs.existsSync(installer)){
              this.downloadedInstallerPath=installer;
              this.emit({...this.lastState,status:'downloaded',installerPath:installer,percent:100,message:'新版已就绪，点击安装并重启'});
              return this.lastState;
            }
          }
        } catch {
          this.emit({...this.lastState,status:'downloading',message:'增量更新不可用，正在下载完整安装包…'});
        }
      }
      const res = await net.fetch(finalUrl, {
        headers: { 'User-Agent': 'PrismPlay-Updater/1.4' },
        redirect: 'follow',
      });

      if (!res.ok || !res.body) {
        throw new Error(`下载安装包失败（HTTP ${res.status}）`);
      }

      const totalBytes = parseInt(res.headers.get('content-length') || '0', 10) || 0;
      const writer = fs.createWriteStream(partPath);
      const reader = res.body.getReader();

      let downloadedBytes = 0;
      let lastTickTime = Date.now();
      let lastTickBytes = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            downloadedBytes += value.byteLength;
            if (!writer.write(Buffer.from(value))) {
              await new Promise<void>((r) => writer.once('drain', r));
            }

            const now = Date.now();
            if (now - lastTickTime >= 300) {
              const dt = Math.max(0.1, (now - lastTickTime) / 1000);
              const speedBps = Math.round((downloadedBytes - lastTickBytes) / dt);
              const percent =
                totalBytes > 0
                  ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100))
                  : 0;
              this.emit({
                status: 'downloading',
                version,
                releaseNotes,
                percent,
                speedBps,
                downloadedBytes,
                totalBytes,
                downloadUrl,
                message: `正在下载 v${version} (${percent}%)`,
              });
              lastTickTime = now;
              lastTickBytes = downloadedBytes;
            }
          }
        }
      } finally {
        await new Promise<void>((resolve) => writer.end(() => resolve()));
      }

      if (downloadedBytes < 5 * 1024 * 1024 || (totalBytes>0 && downloadedBytes!==totalBytes)) {
        try {
          fs.unlinkSync(partPath);
        } catch {
          // ignore
        }
        throw new Error('下载的安装包不完整（体积异常），请检查代理或加速地址后重试');
      }

      if (fs.existsSync(targetPath)) {
        try {
          fs.unlinkSync(targetPath);
        } catch {
          // ignore
        }
      }
      fs.renameSync(partPath, targetPath);
      this.downloadedInstallerPath = targetPath;

      const doneState: UpdateStatePayload = {
        status: 'downloaded',
        version,
        releaseNotes,
        percent: 100,
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        installerPath: targetPath,
        downloadUrl,
        message: `新版本 v${version} 下载完成，点击「安装并重启」即可自动升级`,
      };
      this.emit(doneState);
      return doneState;
    } catch (err) {
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // ignore
      }
      const errState: UpdateStatePayload = {
        status: 'error',
        version,
        downloadUrl,
        message: formatFriendlyError(err),
      };
      this.emit(errState);
      return errState;
    } finally {
      this.isDownloading = false;
    }
  }

  openReleasesPage(url?: string) {
    void shell.openExternal(url || RELEASES_PAGE);
  }

  quitAndInstall() {
    if (this.downloadedInstallerPath && fs.existsSync(this.downloadedInstallerPath)) {
      try {
        const child = spawn(this.downloadedInstallerPath, [], {
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
        });
        child.unref();
        setTimeout(() => {
          app.exit(0);
        }, 400);
        return;
      } catch {
        void shell.openPath(this.downloadedInstallerPath);
        setTimeout(() => app.exit(0), 500);
        return;
      }
    }
    if (app.isPackaged) {
      autoUpdater.quitAndInstall(false, true);
    }
  }
}

export const updaterService = new UpdaterService();
