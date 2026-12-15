import { app, BrowserWindow } from 'electron';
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
        message: err?.message || '检查更新失败，请稍后重试',
      });
    });

    if (silentCheck && app.isPackaged) {
      setTimeout(() => {
        void this.checkForUpdates(true);
      }, 4000);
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
      const errState: UpdateStatePayload = {
        status: 'error',
        message: err instanceof Error ? err.message : '无法连接到 GitHub Releases',
      };
      if (!silent) this.emit(errState);
      return errState;
    }
  }

  quitAndInstall() {
    if (app.isPackaged) {
      autoUpdater.quitAndInstall(false, true);
    }
  }
}

export const updaterService = new UpdaterService();
