import { EpisodeItem, RouteItem } from '@/types/media';

/**
 * 正则提取集数编号，确保跨片源切换线路时精准对齐同一集
 */
export function extractEpisodeNumber(title: string): number | null {
  if (!title) return null;
  const cleaned = title.trim();
  const patterns = [
    /第\s*0*(\d{1,4})\s*[集话期章节回]/i,
    /S\d{1,2}\s*E0*(\d{1,4})/i,
    /\bE[Pp]?\.?\s*0*(\d{1,4})\b/,
    /\[0*(\d{1,4})\]/,
    /(?:^|\s|-|_)0*(\d{1,4})(?:\s|$|\.|集|话|期)/,
  ];
  for (const regex of patterns) {
    const match = cleaned.match(regex);
    if (match && match[1]) {
      const num = parseInt(match[1], 10);
      if (!Number.isNaN(num) && num > 0 && num < 5000) {
        return num;
      }
    }
  }
  return null;
}

/**
 * 从当前线路的当前分集切换到目标线路时，按集数编号精准对齐
 */
export function alignEpisodeIndex(
  currentEpisode: EpisodeItem | undefined,
  currentIndex: number,
  targetRoute: RouteItem | undefined
): number {
  if (!targetRoute || targetRoute.episodes.length === 0) return 0;

  const targetNum =
    currentEpisode?.episodeNumber ??
    (currentEpisode ? extractEpisodeNumber(currentEpisode.title) : null);

  if (targetNum !== null) {
    const matchedIdx = targetRoute.episodes.findIndex((ep) => {
      const num = ep.episodeNumber ?? extractEpisodeNumber(ep.title);
      return num === targetNum;
    });
    if (matchedIdx >= 0) {
      return matchedIdx;
    }
  }

  // 其次按标题归一化精确匹配
  if (currentEpisode?.title) {
    const norm = currentEpisode.title.trim().toLowerCase();
    const titleIdx = targetRoute.episodes.findIndex(
      (ep) => ep.title.trim().toLowerCase() === norm
    );
    if (titleIdx >= 0) return titleIdx;
  }

  // 兜底使用安全下标
  return Math.min(Math.max(0, currentIndex), targetRoute.episodes.length - 1);
}
