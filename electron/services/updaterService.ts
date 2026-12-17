import { app, BrowserWindow, net, shell } from 'electron';
import { autoUpdater } from 'electron-updater';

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
  message?: string;
  downloadUrl?: string;
}

const RELEASES_PAGE = 'https://github.com/qianxiao00000/prismplay/releases';
const RELEASES_API = 'https://api.github.com/repos/qianxiao00000/prismplay/releases/latest';

function formatFriendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (/TIMED_OUT|ETIMEDOUT|timeout/i.test(raw)) {
    return '连接 GitHub 超时：请在「设置 → 播放与桌面」配置本机代理，或点击右侧按钮前往 Releases 手动下载';
  }
  if (/ERR_CONNECTION|ENOTFOUND|ECONNREFUSED|ECONNRESET/i.test(raw)) {
    return '无法连接到 GitHub（网络受限或代理未生效），可点击前往 Releases 页面手动下载';
  }
  // 截断超长堆栈与原始 XML
  const firstLine = raw.split(/\r?\n/)[0].slice(0, 140);
  return firstLine || '检查更新失败，可点击前往 Releases 页面手动下载';
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

class UpdaterService {
  private win: BrowserWindow | null = null;
  private initialized = false;
  private lastState: UpdateStatePayload = { status: 'idle' };

  init(win: BrowserWindow, silentCheck: boolean) {
    this.win = win;
    if (this.initialized) return;
    this.initialized = true;

    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      this.emit({ status: 'checking', message: '正在检查新版本…' });
    });

    autoUpdater.on('update-available', (info) => {
      const notes = Array.isArray(info.releaseNotes)
        ? info.releaseNotes.map((n) => (typeof n === 'string' ? n : n.note || '')).join('\n')
        : typeof info.releaseNotes === 'string'
        ? info.releaseNotes.replace(/<[^>]+>/g, '')
        : '';
      this.emit({
        status: 'available',
        version: info.version,
        releaseNotes: notes || '包含功能优化与稳定性改进',
        percent: 0,
        message: `发现新版本 v${info.version}，正在后台下载…`,
        downloadUrl: RELEASES_PAGE,
      });
    });

    autoUpdater.on('update-not-available', () => {
      this.emit({
        status: 'not-available',
        version: app.getVersion(),
        message: `当前已是最新版本 v${app.getVersion()}`,
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      this.emit({
        ...this.lastState,
        status: 'downloading',
        percent: Math.round(progress.percent || 0),
        message: `正在下载更新 ${Math.round(progress.percent || 0)}%`,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      this.emit({
        ...this.lastState,
        status: 'downloaded',
        version: info.version,
        percent: 100,
        message: `新版本 v${info.version} 已下载就绪，可一键重启安装`,
      });
    });

    autoUpdater.on('error', (err) => {
      this.emit({
        status: 'error',
        message: formatFriendlyError(err),
        downloadUrl: RELEASES_PAGE,
      });
    });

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
   * 走 Electron net.fetch（继承本机代理）查询 GitHub Releases API 兜底检查
   */
  private async fallbackApiCheck(): Promise<UpdateStatePayload | null> {
    try {
      const res = await net.fetch(RELEASES_API, {
        headers: { 'User-Agent': 'PrismPlay-Updater' },
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        tag_name?: string;
        html_url?: string;
        body?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const latestTag = (json.tag_name || '').replace(/^v/i, '');
      if (!latestTag) return null;
      const current = app.getVersion();
      if (compareSemver(latestTag, current) > 0) {
        const exeAsset = (json.assets || []).find((a) => a.name?.endsWith('.exe'));
        return {
          status: 'available',
          version: latestTag,
          releaseNotes: (json.body || '').slice(0, 200),
          downloadUrl: exeAsset?.browser_download_url || json.html_url || RELEASES_PAGE,
          message: `发现新版本 v${latestTag}（可直接点击右侧前往下载安装包覆盖升级）`,
        };
      }
      return {
        status: 'not-available',
        version: current,
        message: `当前已是最新版本 v${current}`,
      };
    } catch {
      return null;
    }
  }

  async checkForUpdates(silent = false): Promise<UpdateStatePayload> {
    if (!app.isPackaged) {
      const devState: UpdateStatePayload = {
        status: 'not-available',
        version: app.getVersion(),
        message: '开发预览模式：正式安装包构建后将自动连接 GitHub Releases 检查更新',
      };
      if (!silent) this.emit(devState);
      return devState;
    }

    try {
      await autoUpdater.checkForUpdates();
      return this.lastState;
    } catch (err) {
      const fallback = await this.fallbackApiCheck();
      if (fallback) {
        if (!silent || fallback.status === 'available') this.emit(fallback);
        return fallback;
      }
      const errState: UpdateStatePayload = {
        status: 'error',
        message: formatFriendlyError(err),
        downloadUrl: RELEASES_PAGE,
      };
      if (!silent) this.emit(errState);
      return errState;
    }
  }

  openReleasesPage(url?: string) {
    void shell.openExternal(url || RELEASES_PAGE);
  }

  quitAndInstall() {
    if (app.isPackaged) {
      autoUpdater.quitAndInstall(false, true);
    }
  }
}

export const updaterService = new UpdaterService();
