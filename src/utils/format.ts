export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

export function formatRemainingMinutes(currentTime: number, duration: number): string {
  if (!duration || duration <= 0) return '继续播放';
  const remainSec = Math.max(0, duration - currentTime);
  const mins = Math.ceil(remainSec / 60);
  if (mins <= 1) return '剩余不足 1 分钟';
  return `剩余 ${mins} 分钟`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx >= 2 ? 2 : 0)} ${units[idx]}`;
}

export function getLatencyBadgeInfo(latencyMs: number | null | undefined, ok?: boolean): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  if (ok === false) {
    return { label: '超时', dotClass: 'bg-rose-500', textClass: 'text-rose-400' };
  }
  if (latencyMs == null) {
    return { label: '测速中', dotClass: 'bg-zinc-500 animate-pulse', textClass: 'text-zinc-400' };
  }
  if (latencyMs <= 350) {
    return { label: `${latencyMs}ms`, dotClass: 'bg-emerald-400', textClass: 'text-emerald-400' };
  }
  if (latencyMs <= 900) {
    return { label: `${latencyMs}ms`, dotClass: 'bg-amber-400', textClass: 'text-amber-400' };
  }
  return { label: `${latencyMs}ms`, dotClass: 'bg-rose-500', textClass: 'text-rose-400' };
}

export function toLocalFileUrl(filePath: string): string {
  if (/^https?:\/\//i.test(filePath) || /^file:\/\//i.test(filePath)) {
    return filePath;
  }
  const normalized = filePath.replace(/\\/g, '/');
  const encoded = normalized
    .split('/')
    .map((segment, idx) => (idx === 0 && /^[a-zA-Z]:$/.test(segment) ? segment : encodeURIComponent(segment)))
    .join('/');
  return normalized.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`;
}
