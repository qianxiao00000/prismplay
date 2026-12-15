export interface DlnaDeviceInfo {
  id: string;
  name: string;
  host: string;
  type: string;
}

interface DlnaPlayerInstance {
  name?: string;
  host?: string;
  type?: string;
  play: (
    url: string,
    opts: { title?: string; type?: string },
    cb: (err?: Error | null) => void
  ) => void;
  stop?: (cb?: (err?: Error | null) => void) => void;
}

class DlnaService {
  private instance: {
    players?: DlnaPlayerInstance[];
    on?: (event: string, listener: (player: DlnaPlayerInstance) => void) => void;
    update?: () => void;
    destroy?: () => void;
  } | null = null;

  private devices = new Map<string, DlnaPlayerInstance>();

  private ensureClient() {
    if (this.instance) return this.instance;
    try {
      // 纯 JS dlnacasts2 库
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const dlnacasts2 = require('dlnacasts2');
      const client = dlnacasts2();
      client.on?.('update', (player: DlnaPlayerInstance) => {
        const key = `${player.host || 'unknown'}::${player.name || 'DLNA 设备'}`;
        this.devices.set(key, player);
      });
      this.instance = client;
      return client;
    } catch {
      return null;
    }
  }

  async discover(waitMs = 2500): Promise<DlnaDeviceInfo[]> {
    const client = this.ensureClient();
    if (!client) return [];

    try {
      client.update?.();
    } catch {
      // ignore
    }

    await new Promise((resolve) => setTimeout(resolve, waitMs));

    if (Array.isArray(client.players)) {
      for (const player of client.players) {
        const key = `${player.host || 'unknown'}::${player.name || 'DLNA 设备'}`;
        this.devices.set(key, player);
      }
    }

    return Array.from(this.devices.entries()).map(([id, player]) => ({
      id,
      name: player.name || '局域网 DLNA 设备',
      host: player.host || '局域网',
      type: player.type || 'dlna',
    }));
  }

  async cast(deviceId: string, url: string, title: string): Promise<{ ok: boolean; message: string }> {
    const player = this.devices.get(deviceId);
    if (!player) {
      return { ok: false, message: '未找到目标投屏设备，请重新扫描局域网' };
    }
    if (!url || !/^https?:\/\//i.test(url)) {
      return { ok: false, message: '仅支持将网络 HTTP/HTTPS 视频流推送至 DLNA 设备' };
    }

    const mimeType = url.toLowerCase().includes('.m3u8')
      ? 'application/x-mpegURL'
      : 'video/mp4';

    return new Promise((resolve) => {
      try {
        player.play(url, { title: title || 'PrismPlay 投屏', type: mimeType }, (err) => {
          if (err) {
            resolve({ ok: false, message: `投屏失败：${err.message}` });
          } else {
            resolve({ ok: true, message: `已推送至 ${player.name || 'DLNA 设备'}` });
          }
        });
      } catch (err) {
        resolve({
          ok: false,
          message: err instanceof Error ? err.message : '投屏请求异常',
        });
      }
    });
  }

  async stop(deviceId: string): Promise<{ ok: boolean }> {
    const player = this.devices.get(deviceId);
    if (!player || !player.stop) return { ok: false };
    return new Promise((resolve) => {
      try {
        player.stop?.(() => resolve({ ok: true }));
      } catch {
        resolve({ ok: false });
      }
    });
  }

  destroy() {
    try {
      this.instance?.destroy?.();
    } catch {
      // ignore
    }
    this.instance = null;
    this.devices.clear();
  }
}

export const dlnaService = new DlnaService();
