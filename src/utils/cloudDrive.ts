import { LibraryItemWithEpisodes } from '@/types/media';

export interface CloudDriveBadge {
  key: string;
  label: string;
  shortLabel: string;
  badgeClass: string;
  activeTabClass: string;
}

/**
 * 自动识别影片所属网盘（同时兼容“多 WebDAV 源”与“同一 Alist 源下按 /夸克网盘 /百度网盘 路径挂载”）
 */
export function detectCloudDrive(
  sourceName?: string,
  filePath?: string
): CloudDriveBadge {
  let decodedPath = filePath || '';
  try {
    decodedPath = decodeURIComponent(decodedPath);
  } catch {
    // ignore
  }
  const combined = `${decodedPath} ${sourceName || ''}`.toLowerCase();

  if (combined.includes('本地硬盘') || combined.includes('local_disk') || decodedPath.startsWith('file://')) {
    return {
      key: 'local',
      label: '本地硬盘',
      shortLabel: '本地',
      badgeClass: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40',
      activeTabClass: 'bg-emerald-500 text-white shadow-sm',
    };
  }

  if (combined.includes('夸克') || combined.includes('quark')) {
    return {
      key: 'quark',
      label: '夸克网盘',
      shortLabel: '夸克',
      badgeClass: 'bg-violet-500/25 text-violet-200 border-violet-400/40',
      activeTabClass: 'bg-violet-500 text-white shadow-sm',
    };
  }

  if (combined.includes('百度') || combined.includes('baidu')) {
    return {
      key: 'baidu',
      label: '百度网盘',
      shortLabel: '百度',
      badgeClass: 'bg-blue-500/25 text-blue-200 border-blue-400/40',
      activeTabClass: 'bg-blue-500 text-white shadow-sm',
    };
  }

  if (combined.includes('阿里') || combined.includes('aliyun') || combined.includes('alipan')) {
    return {
      key: 'aliyun',
      label: '阿里云盘',
      shortLabel: '阿里',
      badgeClass: 'bg-indigo-500/25 text-indigo-200 border-indigo-400/40',
      activeTabClass: 'bg-indigo-500 text-white shadow-sm',
    };
  }

  if (combined.includes('123网盘') || combined.includes('123云盘') || combined.includes('123pan')) {
    return {
      key: '123pan',
      label: '123 云盘',
      shortLabel: '123',
      badgeClass: 'bg-cyan-500/25 text-cyan-200 border-cyan-400/40',
      activeTabClass: 'bg-cyan-500 text-white shadow-sm',
    };
  }

  if (combined.includes('天翼') || combined.includes('189')) {
    return {
      key: '189',
      label: '天翼云盘',
      shortLabel: '天翼',
      badgeClass: 'bg-amber-500/25 text-amber-200 border-amber-400/40',
      activeTabClass: 'bg-amber-500 text-white shadow-sm',
    };
  }

  const fallbackName = (sourceName || '个人云盘').trim();
  return {
    key: `src_${fallbackName}`,
    label: fallbackName,
    shortLabel: fallbackName.slice(0, 4),
    badgeClass: 'bg-zinc-700/60 text-zinc-200 border-white/15',
    activeTabClass: 'bg-sky-500 text-white shadow-sm',
  };
}

export function detectLibraryItemDrive(item: LibraryItemWithEpisodes): CloudDriveBadge {
  const firstPath = item.episodes?.[0]?.filePath || item.episodes?.[0]?.rawUrl || '';
  return detectCloudDrive(item.sourceName, firstPath);
}
