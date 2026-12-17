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
  { label: '4K', regex: /\b(2160p|4k|uhd)\b|4k/i },
  { label: '1080P', regex: /\b1080[pi]\b/i },
  { label: '720P', regex: /\b720p\b/i },
  { label: 'DV', regex: /\b(dv|dovi|dolby[.\s_-]?vision)\b|杜比视界/i },
  { label: 'HDR', regex: /\b(hdr10\+?|hdr|hlg)\b/i },
  { label: 'REMUX', regex: /\bremux\b|原盘/i },
  { label: 'BluRay', regex: /\b(blu-?ray|bdrip|bdmv|bd)\b|蓝光/i },
  { label: 'WEB-DL', regex: /\b(web-?dl|webrip)\b/i },
  { label: '60FPS', regex: /\b(60fps|120fps)\b|60帧|高帧率/i },
];

const EN_NOISE_REGEX =
  /\b(2160p|1080p|1080i|720p|480p|4k|uhd|hdr10\+?|hdr|hlg|dv|dovi|dolby|vision|remux|blu-?ray|bdrip|bdmv|web-?dl|webrip|web|hdtv|hd|bd|x264|x265|h\.?264|h\.?265|hevc|av1|avc|10bit|8bit|aac|ac3|eac3|ddp\d(?:\.\d)?|dd\d(?:\.\d)?|dts(?:-?hd)?|ma|truehd|atmos|flac|hq|chs|cht|gb|big5|sub|subs|multi|dual|audio|mp4|mkv|webm|mov|avi|ts|flv|m4v|repack|proper|extended|uncut|unrated|directors?\.?cut|imax|nf|amzn|dsnp|atvp|hmax|cmct|frds|chdbits|hdchina|ourbits|pter|wiki|hds|ade|dreamhd|rarbg|yts|yify|sparks|framestor|fgt)\b/gi;

// 中文常见网盘/压制噪声标签
const ZH_NOISE_REGEX =
  /(?:国英双语|国粤双语|国粤英三语|中英双字|中英字幕|中英特效|双语字幕|简繁英|简繁中字|简繁字幕|简体中字|繁体中字|特效字幕|内封字幕|内嵌字幕|外挂字幕|双语|多音轨|国语配音|粤语配音|英语原声|国语|粤语|英语|中字|简中|繁中|蓝光原盘|蓝光|原盘|杜比视界|杜比全景声|杜比|全景声|高码率|高码版|高码|超清|高清|标清|未删减版|未删减|完整版|加长版|导演剪辑版|重制版|修复版|修正版|典藏版|臻享|帧享|高帧率|60帧|120帧|合集|全集|电影版|剧场版)/g;

const GENERIC_FOLDER_NAMES = new Set([
  'movie',
  'movies',
  'film',
  'films',
  'tv',
  'series',
  'video',
  'videos',
  'download',
  'downloads',
  '电影',
  '剧集',
  '电视剧',
  '影视',
  '视频',
  '网盘',
  '百度网盘',
  '夸克',
  '阿里云盘',
  '资源',
  '我的资源',
  '4k',
  '4k电影',
  '高清电影',
]);

const GENERIC_FILE_NAMES = new Set([
  'video',
  'movie',
  'index',
  'main',
  'play',
  '正片',
  '视频',
  '电影',
]);

function extractSpecs(raw: string): string[] {
  const specs: string[] = [];
  for (const rule of SPEC_RULES) {
    if (rule.regex.test(raw) && !specs.includes(rule.label)) {
      specs.push(rule.label);
    }
  }
  return specs;
}

export function cleanDisplayTitle(raw: string): string {
  let text = raw
    // 去掉方括号/圆括号内的字幕组、规格与网站后缀
    .replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）/g, ' ')
    // 去掉网址域名类水印（如 www.xxx.com / xxx.tv）
    .replace(/(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+\.(?:com|cn|net|org|tv|cc|me|xyz|top|vip|site|host|io)\b/gi, ' ')
    .replace(ZH_NOISE_REGEX, ' ')
    .replace(EN_NOISE_REGEX, ' ')
    .replace(/[._|｜/\\]+/g, ' ')
    .replace(/-\s*[a-zA-Z0-9]{2,14}$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // 如果同时包含「中文片名 英文片名」，优先保留前面更干净的主片名（同时支持纯英文电影）
  const cnAndEn = text.match(/^([\u4e00-\u9fa5][\u4e00-\u9fa50-9：:·\-—\s]{1,36}?)\s+[A-Za-z][A-Za-z0-9\s:'\-]{2,}$/);
  if (cnAndEn && cnAndEn[1].trim().length >= 2) {
    text = cnAndEn[1].trim();
  }

  return text.replace(/^[\s\-_·:：]+|[\s\-_·:：]+$/g, '').trim();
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
 * 智能解析 WebDAV 文件路径：
 * - 电影严格优先从「视频文件本身名称」提取干净片名，避免误显示外层文件夹名
 * - 剧集自动合并归档同剧多集，按季/集排序
 */
export function parseMediaFilename(fullPath: string): ParsedMediaFilename {
  const normalized = fullPath.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  const fileNameWithExt = segments[segments.length - 1] || normalized;
  const baseName = fileNameWithExt.replace(/\.[^.]+$/, '');
  const parentFolder = segments.length >= 2 ? segments[segments.length - 2] : '';
  const grandParentFolder = segments.length >= 3 ? segments[segments.length - 3] : '';

  const specs = extractSpecs(`${baseName} ${parentFolder}`);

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

  // 优先从视频文件名本身提取年份，其次再看父目录
  const fileYearMatch = baseName.match(/\b(19[2-9]\d|20[0-3]\d)\b/);
  const folderYearMatch = !fileYearMatch
    ? `${parentFolder} ${grandParentFolder}`.match(/\b(19[2-9]\d|20[0-3]\d)\b/)
    : null;
  const year = fileYearMatch?.[1] || folderYearMatch?.[1];

  // 2. 电影优先从「视频文件本身」提取片名（年份前优先）
  let candidateTitle = '';
  if (!isTv) {
    const rawBeforeYear = fileYearMatch ? baseName.slice(0, fileYearMatch.index) : baseName;
    candidateTitle = cleanDisplayTitle(rawBeforeYear);
    if (!candidateTitle || candidateTitle.length < 2) {
      candidateTitle = cleanDisplayTitle(baseName);
    }
    if (year) {
      candidateTitle = candidateTitle.replace(new RegExp(`\\b${year}\\b`, 'g'), '').trim();
    }
  } else {
    candidateTitle = cleanDisplayTitle(titlePart);
    if (year) {
      candidateTitle = candidateTitle.replace(new RegExp(`\\b${year}\\b`, 'g'), '').trim();
    }
  }

  // 仅当视频文件名本身是无意义占位名（如 01.mkv / video.mp4）时，才安全回退到非泛化的父目录名
  const isMeaninglessFileTitle =
    !candidateTitle ||
    candidateTitle.length < 2 ||
    /^\d+$/.test(candidateTitle) ||
    GENERIC_FILE_NAMES.has(candidateTitle.toLowerCase());

  if (isMeaninglessFileTitle) {
    const folderCandidate =
      parentSeason !== null && grandParentFolder ? grandParentFolder : parentFolder;
    if (folderCandidate && !GENERIC_FOLDER_NAMES.has(folderCandidate.trim().toLowerCase())) {
      const cleanedFolder = cleanDisplayTitle(
        folderYearMatch ? folderCandidate.split(folderYearMatch[1])[0] : folderCandidate
      );
      if (cleanedFolder && cleanedFolder.length >= 2) {
        candidateTitle = cleanedFolder;
      }
    }
  }

  const finalTitle = candidateTitle || baseName;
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
