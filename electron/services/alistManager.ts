import { BrowserWindow, dialog } from 'electron';
import { ChildProcess, spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import path from 'path';

export interface AlistRuntimeStatus {
  state: 'stopped' | 'starting' | 'running' | 'external' | 'error';
  exePath: string;
  port: number;
  pid?: number;
  message: string;
}

function probeLocalPort(port = 5244, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/ping',
        method: 'GET',
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        resolve((res.statusCode || 0) >= 200 && (res.statusCode || 0) < 500);
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => resolve(false));
    req.end();
  });
}

class AlistManagerService {
  private win: BrowserWindow | null = null;
  private child: ChildProcess | null = null;
  private status: AlistRuntimeStatus = {
    state: 'stopped',
    exePath: '',
    port: 5244,
    message: '未配置本机 alist.exe 路径',
  };

  init(win: BrowserWindow) {
    this.win = win;
  }

  private setStatus(next: AlistRuntimeStatus): AlistRuntimeStatus {
    this.status = next;
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('alist:status', next);
    }
    return next;
  }

  async waitUntilReady(timeoutMs = 5000): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await probeLocalPort(5244, 600)) return true;
      await new Promise((r) => setTimeout(r, 350));
    }
    return false;
  }

  async getStatus(configuredPath?: string): Promise<AlistRuntimeStatus> {
    const exePath = configuredPath ?? this.status.exePath;

    if (this.child && !this.child.killed && this.child.exitCode === null) {
      const alive = await probeLocalPort(5244, 1200);
      return this.setStatus({
        state: alive ? 'running' : 'starting',
        exePath,
        port: 5244,
        pid: this.child.pid,
        message: alive
          ? 'Alist 已由 PrismPlay 静默托管运行中（无黑框）'
          : '正在静默启动 Alist…',
      });
    }

    const externalAlive = await probeLocalPort(5244, 1200);
    if (externalAlive) {
      return this.setStatus({
        state: 'external',
        exePath,
        port: 5244,
        message: '检测到本机 5244 端口已有外部 Alist 正在运行，可直接复用',
      });
    }

    return this.setStatus({
      state: 'stopped',
      exePath,
      port: 5244,
      message: exePath ? 'Alist 未运行' : '尚未选择本机 alist.exe',
    });
  }

  async start(exePath: string): Promise<AlistRuntimeStatus> {
    const trimmed = (exePath || '').trim();
    if (!trimmed) {
      this.status = {
        state: 'error',
        exePath: '',
        port: 5244,
        message: '请先选择本机 alist.exe 文件路径',
      };
      return this.status;
    }

    if (!fs.existsSync(trimmed)) {
      this.status = {
        state: 'error',
        exePath: trimmed,
        port: 5244,
        message: `找不到文件：${trimmed}`,
      };
      return this.status;
    }

    // 若本机已托管运行中，直接返回
    if (this.child && !this.child.killed && this.child.exitCode === null) {
      return this.getStatus(trimmed);
    }

    // 若外部已启动 5244，避免端口冲突直接复用
    if (await probeLocalPort(5244, 1200)) {
      this.status = {
        state: 'external',
        exePath: trimmed,
        port: 5244,
        message: '本机 Alist 已在后台运行，已自动连接复用',
      };
      return this.status;
    }

    this.status = {
      state: 'starting',
      exePath: trimmed,
      port: 5244,
      message: '正在后台无窗口启动 Alist…',
    };

    try {
      // 必须以 alist.exe 所在目录作为 cwd，确保准确读取同目录 data/ 数据库与网盘配置
      const cwd = path.dirname(trimmed);
      const child = spawn(trimmed, ['server'], {
        cwd,
        windowsHide: true,
        stdio: 'ignore',
      });

      this.child = child;

      child.on('exit', () => {
        if (this.child === child) {
          this.child = null;
        }
      });

      child.on('error', (err) => {
        if (this.child === child) {
          this.child = null;
        }
        this.status = {
          state: 'error',
          exePath: trimmed,
          port: 5244,
          message: `启动失败：${err.message}`,
        };
      });

      // 最多等待 6 秒直到 127.0.0.1:5244 就绪
      for (let i = 0; i < 12; i += 1) {
        if (!this.child || this.child.exitCode !== null) break;
        const ok = await probeLocalPort(5244, 600);
        if (ok) {
          return this.setStatus({
            state: 'running',
            exePath: trimmed,
            port: 5244,
            pid: child.pid,
            message: 'Alist 已在后台静默启动成功（127.0.0.1:5244）',
          });
        }
        await new Promise((r) => setTimeout(r, 450));
      }

      return this.getStatus(trimmed);
    } catch (err) {
      this.status = {
        state: 'error',
        exePath: trimmed,
        port: 5244,
        message: err instanceof Error ? `启动异常：${err.message}` : '启动 Alist 失败',
      };
      return this.status;
    }
  }

  async stop(): Promise<AlistRuntimeStatus> {
    if (this.child) {
      const target = this.child;
      this.child = null;
      try {
        target.kill();
      } catch {
        // ignore
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    return this.getStatus(this.status.exePath);
  }

  async pickExe(win: BrowserWindow | null): Promise<string | null> {
    const res = await dialog.showOpenDialog(win || undefined!, {
      title: '选择本机 alist.exe 文件',
      properties: ['openFile'],
      filters: [{ name: 'Alist 可执行文件', extensions: ['exe'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  }
}

export const alistManager = new AlistManagerService();
