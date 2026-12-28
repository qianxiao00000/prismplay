import { session } from 'electron';
import net from 'net';

export interface DetectedProxyItem {
  name: string;
  url: string;
  port: number;
}

const COMMON_PROXIES: Array<{ name: string; port: number; protocol: 'http' | 'socks5' }> = [
  { name: 'Clash Verge / Mihomo (7897)', port: 7897, protocol: 'http' },
  { name: 'Clash (7890)', port: 7890, protocol: 'http' },
  { name: 'v2rayN HTTP (10809)', port: 10809, protocol: 'http' },
  { name: 'v2rayN SOCKS (10808)', port: 10808, protocol: 'socks5' },
  { name: 'v2rayA / Sing-box (20171)', port: 20171, protocol: 'http' },
  { name: '本地代理 (1080)', port: 1080, protocol: 'socks5' },
  { name: '本地代理 (7891)', port: 7891, protocol: 'socks5' },
  { name: '本地代理 (1081)', port: 1081, protocol: 'http' },
];

function checkLocalPortOpen(port: number, timeoutMs = 450): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, '127.0.0.1');
  });
}

export async function detectLocalProxies(): Promise<DetectedProxyItem[]> {
  const checks = await Promise.all(
    COMMON_PROXIES.map(async (item) => {
      const open = await checkLocalPortOpen(item.port);
      if (!open) return null;
      return {
        name: item.name,
        port: item.port,
        url: `${item.protocol}://127.0.0.1:${item.port}`,
      };
    })
  );
  return checks.filter((item): item is DetectedProxyItem => Boolean(item));
}

/**
 * 将代理应用到 Electron 默认网络会话（TMDB、海报图片、GitHub 更新均自动生效），
 * 并严格绕过 127.0.0.1 / localhost，确保本机 Alist 与流媒体代理零受影响
 */
export async function applyElectronProxy(rawProxyUrl?: string, target: Electron.Session = session.defaultSession): Promise<void> {
  const trimmed = (rawProxyUrl || '').trim();
  try {
    if (trimmed === 'direct') {
      await target.setProxy({mode:'direct'});
      return;
    }
    const local = trimmed.match(/^(?:https?:\/\/|socks5:\/\/)?(?:127\.0\.0\.1|localhost):(\d+)\/?$/i);
    if (!trimmed || (local && !(await checkLocalPortOpen(Number(local[1]))))) {
      await target.setProxy({ mode: 'system' });
      return;
    }

    const normalized = /^[a-z0-9]+:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    await target.setProxy({
      proxyRules: normalized,
      proxyBypassRules: '127.0.0.1,localhost,<local>',
    });
  } catch {
    // 忽略无效代理字符串，避免阻塞启动
  }
}
