import { BrowserWindow, dialog } from 'electron';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

export interface DetectedPlayer {
  name: string;
  exePath: string;
}

const KNOWN_WINDOWS_PLAYERS: Array<{ name: string; paths: string[] }> = [
  {
    name: 'PotPlayer',
    paths: [
      'C:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini64.exe',
      'C:\\Program Files\\DAUM\\PotPlayer\\PotPlayer64.exe',
      'C:\\Program Files (x86)\\DAUM\\PotPlayer\\PotPlayerMini.exe',
      'D:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini64.exe',
      'D:\\PotPlayer\\PotPlayerMini64.exe',
    ],
  },
  {
    name: 'MPV',
    paths: [
      'C:\\Program Files\\mpv\\mpv.exe',
      'C:\\mpv\\mpv.exe',
      'D:\\mpv\\mpv.exe',
    ],
  },
  {
    name: 'VLC',
    paths: [
      'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe',
      'C:\\Program Files (x86)\\VideoLAN\\VLC\\vlc.exe',
      'D:\\Program Files\\VideoLAN\\VLC\\vlc.exe',
    ],
  },
];

export function detectInstalledPlayers(): DetectedPlayer[] {
  const found: DetectedPlayer[] = [];
  for (const player of KNOWN_WINDOWS_PLAYERS) {
    for (const p of player.paths) {
      if (fs.existsSync(p)) {
        found.push({ name: player.name, exePath: p });
        break;
      }
    }
  }
  return found;
}

export async function pickExternalPlayerExe(win: BrowserWindow | null): Promise<string | null> {
  const res = await dialog.showOpenDialog(win || undefined!, {
    title: '选择外部播放器（如 PotPlayerMini64.exe / mpv.exe / vlc.exe）',
    properties: ['openFile'],
    filters: [{ name: '播放器可执行文件', extensions: ['exe'] }],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
}

/**
 * 唤起外部播放器播放当前直链或本地 302 代理流，解决 Chromium 内核不支持 AC3/DTS 音轨与 MKV 内封字幕的问题
 */
export function launchExternalPlayer(payload: {
  exePath?: string;
  streamUrl: string;
  title?: string;
  subtitlePath?: string;
}): { ok: boolean; message: string } {
  const targetExe =
    (payload.exePath && fs.existsSync(payload.exePath) ? payload.exePath : '') ||
    detectInstalledPlayers()[0]?.exePath ||
    '';

  if (!targetExe) {
    return {
      ok: false,
      message: '未检测到 PotPlayer / MPV / VLC，请先安装或在「设置 → 播放与桌面」中指定播放器路径',
    };
  }

  const baseName = path.basename(targetExe).toLowerCase();
  const args: string[] = [];

  if (baseName.includes('potplayer')) {
    args.push(payload.streamUrl);
    if (payload.subtitlePath && fs.existsSync(payload.subtitlePath)) {
      args.push(`/sub=${payload.subtitlePath}`);
    }
  } else if (baseName.includes('mpv')) {
    args.push(payload.streamUrl);
    if (payload.title) {
      args.push(`--force-media-title=${payload.title}`);
    }
    if (payload.subtitlePath && fs.existsSync(payload.subtitlePath)) {
      args.push(`--sub-file=${payload.subtitlePath}`);
    }
  } else if (baseName.includes('vlc')) {
    args.push(payload.streamUrl);
    if (payload.subtitlePath && fs.existsSync(payload.subtitlePath)) {
      args.push(`--sub-file=${payload.subtitlePath}`);
    }
  } else {
    args.push(payload.streamUrl);
  }

  try {
    const child = spawn(targetExe, args, {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return {
      ok: true,
      message: `已使用 ${path.basename(targetExe, '.exe')} 打开播放`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? `唤起外部播放器失败：${err.message}` : '唤起外部播放器失败',
    };
  }
}
