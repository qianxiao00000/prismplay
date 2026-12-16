export interface ParsedMediaFilename {
  mediaType: 'movie' | 'tv';
  cleanTitle: string;
  year?: string;
  seasonNumber: number;
  episodeNumber: number | null;
  specs: string[];
  groupKey: string;
}

const SPEC_RULES: Array<{ label: string; regex: RegExp }> = [
  { label: '4K', regex: /\b(2160p|4k|uhd)\b/i },
  { label: '1080P', regex: /\b1080[pi]\b/i },
  { label: '720P', regex: /\b720p\b/i },
  { label: 'DV', regex: /\b(dv|dovi|dolby[.\s_-]?vision)\b/i },
  { label: 'HDR', regex: /\b(hdr10\+?|hdr|hlg)\b/i },
  { label: 'REMUX', regex: /\bremux\b/i },
  { label: 'BluRay', regex: /\b(blu-?ray|bdrip|bdmv)\b/i },
  { label: 'WEB-DL', regex: /\b(web-?dl|webrip)\b/i },
  { label: '60FPS', regex: /\b(60fps|120fps)\b/i },
];

const NOISE_TOKEN_REGEX =
  /\b(2160p|1080p|1080i|720p|480p|4k|uhd|hdr10\+?|hdr|hlg|dv|dovi|dolby|vision|remux|blu-?ray|bdrip|web-?dl|webrip|hdtv|x264|x265|h\.?264|h\.?265|hevc|av1|10bit|8bit|aac|ac3|eac3|dts(?:-?hd)?|truehd|atmos|flac|ddp\d\.\d|dd\d\.\d|hq|chs|cht|gb|big5|sub|mp4|mkv|webm|mov|avi|ts|flv|m4v)\b/gi;

function extractSpecs(raw: string): string[] {
  const specs: string[] = [];
  for (const rule of SPEC_RULES) {
    if (rule.regex.test(raw) && !specs.includes(rule.label)) {
      specs.push(rule.label);
    }
  }
  return specs;
}

function cleanDisplayTitle(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）/g, ' ')
    .replace(NOISE_TOKEN_REGEX, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/-\s*[a-zA-Z0-9]{2,14}$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function detectSeasonFromFolder(folderName: string): number | null {
  const m1 = folderName.match(/(?:season|s)\s*0*(\d{1,2})/i);
  if (m1) return parseInt(m1[1], 10);
  const m2 = folderName.match(/第\s*0*(\d{1,2})\s*季/);
  if (m2) return parseInt(m2[1], 10);
  const cnMap: Record<string, number> = {
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
  };
  const m3 = folderName.match(/第([一二三四五六七八九十])季/);
  if (m3 && cnMap[m3[1]]) return cnMap[m3[1]];
  return null;
}

function normalizeGroupKey(mediaType: 'movie' | 'tv', title: string, year?: string): string {
  const norm = title
    .toLowerCase()
    .replace(/[\s\-_·:：,，.。!！?？'"]+/g, '')
    .trim();
  if (mediaType === 'movie' && year) {
    return `movie_${norm}_${year}`;
  }
  return `${mediaType}_${norm || 'unknown'}`;
}

/**
 * 智能解析 WebDAV 文件路径（含父目录结构）为电影或剧集元数据
 */
export function parseMediaFilename(fullPath: string): ParsedMediaFilename {
  const normalized = fullPath.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  const fileNameWithExt = segments[segments.length - 1] || normalized;
  const baseName = fileNameWithExt.replace(/\.[^.]+$/, '');
  const parentFolder = segments.length >= 2 ? segments[segments.length - 2] : '';
  const grandParentFolder = segments.length >= 3 ? segments[segments.length - 3] : '';

  const specs = extractSpecs(`${parentFolder} ${baseName}`);

  // 1. 检测剧集格式：S01E02 / 1x02 / 第01集 / EP02
  let seasonNumber = 1;
  let episodeNumber: number | null = null;
  let titlePart = baseName;

  const sxeMatch = baseName.match(/^(.*?)[.\s_-]*S0*(\d{1,2})\s*E0*(\d{1,4})\b/i);
  const xMatch = !sxeMatch ? baseName.match(/^(.*?)[.\s_-]*0*(\d{1,2})x0*(\d{1,4})\b/i) : null;
  const cnEpMatch =
    !sxeMatch && !xMatch
      ? baseName.match(/^(.*?)[.\s_-]*第\s*0*(\d{1,4})\s*[集话期回]/i)
      : null;
  const epOnlyMatch =
    !sxeMatch && !xMatch && !cnEpMatch
      ? baseName.match(/^(.*?)[.\s_-]*\bE[Pp]\.?0*(\d{1,4})\b/i)
      : null;

  if (sxeMatch) {
    titlePart = sxeMatch[1];
    seasonNumber = parseInt(sxeMatch[2], 10);
    episodeNumber = parseInt(sxeMatch[3], 10);
  } else if (xMatch) {
    titlePart = xMatch[1];
    seasonNumber = parseInt(xMatch[2], 10);
    episodeNumber = parseInt(xMatch[3], 10);
  } else if (cnEpMatch) {
    titlePart = cnEpMatch[1];
    episodeNumber = parseInt(cnEpMatch[2], 10);
  } else if (epOnlyMatch) {
    titlePart = epOnlyMatch[1];
    episodeNumber = parseInt(epOnlyMatch[2], 10);
  }

  // 若文件本身以纯集数命名（如 01.mp4 / E01.mkv），从父目录/祖父目录取剧名和季号
  const parentSeason = detectSeasonFromFolder(parentFolder);
  if (parentSeason !== null) {
    seasonNumber = parentSeason;
    if (episodeNumber === null) {
      const pureNum = baseName.match(/^(?:E|EP)?0*(\d{1,3})(?:\b|\D)/i);
      if (pureNum) {
        episodeNumber = parseInt(pureNum[1], 10);
        titlePart = grandParentFolder || parentFolder;
      }
    }
  }

  const isTv = episodeNumber !== null;

  // 提取年份（1920-2035）
  const yearSource = `${titlePart} ${baseName} ${parentFolder} ${grandParentFolder}`;
  const yearMatch = yearSource.match(/\b(19[2-9]\d|20[0-3]\d)\b/);
  const year = yearMatch ? yearMatch[1] : undefined;

  // 若剧集文件名不含片名（如 S01E02.mkv），回退到目录名
  let candidateTitle = cleanDisplayTitle(titlePart);
  if (year) {
    candidateTitle = candidateTitle.replace(new RegExp(`\\b${year}\\b`, 'g'), '').trim();
  }

  if (!candidateTitle || candidateTitle.length < 2) {
    const folderCandidate =
      parentSeason !== null && grandParentFolder ? grandParentFolder : parentFolder;
    candidateTitle = cleanDisplayTitle(folderCandidate || baseName);
    if (year) {
      candidateTitle = candidateTitle.replace(new RegExp(`\\b${year}\\b`, 'g'), '').trim();
    }
  }

  // 若仍为空，保底用去扩展名原文件名
  const cleanTitle = candidateTitle || baseName;

  // 如果电影文件有年份，把年份前的内容优先作为片名
  let finalTitle = cleanTitle;
  if (!isTv && year) {
    const beforeYear = baseName.split(year)[0];
    const cleanedBefore = cleanDisplayTitle(beforeYear);
    if (cleanedBefore.length >= 2) {
      finalTitle = cleanedBefore;
    }
  }

  const mediaType = isTv ? 'tv' : 'movie';
  return {
    mediaType,
    cleanTitle: finalTitle,
    year,
    seasonNumber: isTv ? seasonNumber : 1,
    episodeNumber,
    specs,
    groupKey: normalizeGroupKey(mediaType, finalTitle, year),
  };
}
