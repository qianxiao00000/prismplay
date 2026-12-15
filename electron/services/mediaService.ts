import { app, BrowserWindow, dialog, shell } from 'electron';
import fs from 'fs';
import path from 'path';

function formatTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(
    date.getHours()
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function saveScreenshot(
  title: string,
  dataUrl: string
): { ok: boolean; filePath?: string; message?: string } {
  try {
    const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64, 'base64');
    const safeTitle = (title || 'PrismPlay').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 60);
    const picturesDir = app.getPath('pictures');
    const targetDir = path.join(picturesDir, 'PrismPlay 截图');
    fs.mkdirSync(targetDir, { recursive: true });

    const fileName = `${safeTitle}_${formatTimestamp(new Date())}.png`;
    const filePath = path.join(targetDir, fileName);
    fs.writeFileSync(filePath, buffer);
    return { ok: true, filePath };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '保存截图失败',
    };
  }
}

export async function pickLocalVideo(win: BrowserWindow | null): Promise<string | null> {
  const res = await dialog.showOpenDialog(win || undefined!, {
    title: '选择本地视频文件',
    properties: ['openFile'],
    filters: [
      {
        name: '视频文件',
        extensions: ['mp4', 'webm', 'mkv', 'mov', 'm4v', 'm3u8', 'ts'],
      },
    ],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
}

export async function pickLocalSubtitle(
  win: BrowserWindow | null
): Promise<{ name: string; content: string; ext: string } | null> {
  const res = await dialog.showOpenDialog(win || undefined!, {
    title: '加载外挂字幕',
    properties: ['openFile'],
    filters: [{ name: '字幕文件', extensions: ['srt', 'vtt', 'ass', 'ssa'] }],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  const filePath = res.filePaths[0];
  return readSubtitleFile(filePath);
}

export function readSubtitleFile(filePath: string): { name: string; content: string; ext: string } | null {
  try {
    const raw = fs.readFileSync(filePath);
    const content = raw.toString('utf-8').replace(/^\uFEFF/, '');
    const ext = path.extname(filePath).toLowerCase().replace('.', '');
    return {
      name: path.basename(filePath),
      content,
      ext,
    };
  } catch {
    return null;
  }
}

export async function pickDirectory(win: BrowserWindow | null, title: string): Promise<string | null> {
  const res = await dialog.showOpenDialog(win || undefined!, {
    title,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
}

export async function exportJsonDialog(
  win: BrowserWindow | null,
  defaultName: string,
  data: unknown
): Promise<{ ok: boolean; filePath?: string }> {
  const res = await dialog.showSaveDialog(win || undefined!, {
    title: '导出 JSON 文件',
    defaultPath: defaultName,
    filters: [{ name: 'JSON 文件', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePath) return { ok: false };
  fs.writeFileSync(res.filePath, JSON.stringify(data, null, 2), 'utf-8');
  return { ok: true, filePath: res.filePath };
}

export async function importJsonDialog(
  win: BrowserWindow | null
): Promise<{ ok: boolean; data?: unknown; message?: string }> {
  const res = await dialog.showOpenDialog(win || undefined!, {
    title: '导入 JSON 文件',
    properties: ['openFile'],
    filters: [{ name: 'JSON 文件', extensions: ['json'] }],
  });
  if (res.canceled || res.filePaths.length === 0) return { ok: false };
  try {
    const raw = fs.readFileSync(res.filePaths[0], 'utf-8');
    return { ok: true, data: JSON.parse(raw) };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'JSON 解析失败' };
  }
}

export function openPathInExplorer(targetPath: string) {
  if (!targetPath) return;
  if (fs.existsSync(targetPath) && fs.statSync(targetPath).isFile()) {
    shell.showItemInFolder(targetPath);
  } else {
    void shell.openPath(targetPath);
  }
}
