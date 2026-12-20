import { CloudProvider, SheetResourceItem } from '@/types/media';
import { cleanDisplayTitle, normalizeChinese } from '@/utils/chinese';

export type ResourceCategoryKey =
  | 'all'
  | 'movie'
  | 'tv'
  | 'us_tv'
  | 'asia_tv'
  | 'anime'
  | 'doc'
  | 'variety'
  | 'kids'
  | 'other';

export type ResourceSortMode = 'default' | 'quality' | 'year';

export type QualityQuickFilter = 'all' | '4k' | 'bluray' | 'recent';

export interface CategoryMeta {
  key: ResourceCategoryKey;
  label: string;
}

export const RESOURCE_CATEGORIES: CategoryMeta[] = [
  { key: 'all', label: '全部资源' },
  { key: 'movie', label: '电影' },
  { key: 'tv', label: '国产剧集' },
  { key: 'us_tv', label: '美剧' },
  { key: 'asia_tv', label: '韩剧 · 港剧' },
  { key: 'anime', label: '动漫' },
  { key: 'doc', label: '纪录片' },
  { key: 'variety', label: '综艺' },
  { key: 'kids', label: '儿童专区' },
  { key: 'other', label: '3D / 音乐' },
];

export interface GroupedResource {
  id: string;
  title: string;
  year?: string;
  category: Exclude<ResourceCategoryKey, 'all'>;
  categoryLabel: string;
  tags: string[];
  providers: CloudProvider[];
  variants: SheetResourceItem[];
  qualityScore: number;
  orderIndex: number;
  // 预计算搜索索引（毫秒级检索）
  normTitle: string;
  normSearchBlob: string;
}

export function classifySheetName(sheetName: string): Exclude<ResourceCategoryKey, 'all'> {
  const s = (sheetName || '').trim();
  if (s.includes('美剧')) return 'us_tv';
  if (s.includes('韩剧') || s.includes('港剧') || s.includes('日剧')) return 'asia_tv';
  if (s.includes('动漫') || s.includes('动画')) return 'anime';
  if (s.includes('纪录片') || s.includes('记录片')) return 'doc';
  if (s.includes('综艺')) return 'variety';
  if (s.includes('儿童') || s.includes('少儿')) return 'kids';
  if (s.includes('3D') || s.includes('3d') || s.includes('音乐')) return 'other';
  if (s.includes('电视') || s.includes('剧集') || s.includes('连续剧')) return 'tv';
  if (s.includes('电影')) return 'movie';
  return 'other';
}

const CATEGORY_LABEL_MAP: Record<Exclude<ResourceCategoryKey, 'all'>, string> = {
  movie: '电影',
  tv: '国产剧集',
  us_tv: '美剧',
  asia_tv: '韩剧 · 港剧',
  anime: '动漫',
  doc: '纪录片',
  variety: '综艺',
  kids: '儿童',
  other: '3D / 音乐',
};

function scoreVariantQuality(item: SheetResourceItem): number {
  let score = 0;
  const combined = `${item.rawTitle} ${item.tags.join(' ')}`.toUpperCase();
  if (combined.includes('蓝光') || combined.includes('REMUX') || combined.includes('原盘')) score += 40;
  if (combined.includes('4K') || combined.includes('2160')) score += 35;
  if (combined.includes('杜比') || combined.includes('HDR')) score += 15;
  if (combined.includes('1080')) score += 20;
  if (combined.includes('正式版') || combined.includes('高码')) score += 10;
  if (combined.includes('多音轨') || combined.includes('双轨')) score += 8;
  if (combined.includes('TC') || combined.includes('枪版')) score -= 25;
  return score;
}

/**
 * 提炼用于跨版本聚合的主片名 Key（去除尾部年份/地区括注/清晰度，保证同名电影聚合成一条）
 */
function buildGroupTitleKey(title: string): string {
  const cleaned = cleanDisplayTitle(title)
    .replace(/[（(\[【][^）)\]】]{1,24}[）)\]】]/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalizeChinese(cleaned || title);
}

/**
 * 将原始几千条扁平表格行智能聚合为“一片一条 + 多版本/多网盘源”结构，并预构建搜索索引
 */
export function groupCatalogItems(items: SheetResourceItem[]): GroupedResource[] {
  const map = new Map<string, GroupedResource>();

  items.forEach((rawItem, idx) => {
    const cleanTitle = cleanDisplayTitle(rawItem.title || rawItem.rawTitle);
    const item: SheetResourceItem =
      cleanTitle && cleanTitle !== rawItem.title ? { ...rawItem, title: cleanTitle } : rawItem;
    const category = classifySheetName(item.sheetName);
    const titleKey = buildGroupTitleKey(item.title);
    const groupKey = titleKey.length >= 2 ? `${category}::${titleKey}` : `single::${item.id}`;

    const existing = map.get(groupKey);
    if (existing) {
      existing.variants.push(item);
      if (!existing.providers.includes(item.provider)) {
        existing.providers.push(item.provider);
      }
      if (!existing.year && item.year) {
        existing.year = item.year;
      }
      for (const tag of item.tags) {
        if (!existing.tags.includes(tag) && existing.tags.length < 5) {
          existing.tags.push(tag);
        }
      }
      const qScore = scoreVariantQuality(item);
      if (qScore > existing.qualityScore) {
        existing.qualityScore = qScore;
      }
      // 优先选择更干净、不含多余修饰的短标题作为主标题
      if (item.title.length >= 2 && item.title.length < existing.title.length) {
        existing.title = item.title;
      }
    } else {
      map.set(groupKey, {
        id: groupKey,
        title: item.title,
        year: item.year,
        category,
        categoryLabel: CATEGORY_LABEL_MAP[category],
        tags: [...item.tags],
        providers: [item.provider],
        variants: [item],
        qualityScore: scoreVariantQuality(item),
        orderIndex: idx,
        normTitle: '',
        normSearchBlob: '',
      });
    }
  });

  const groups = Array.from(map.values());
  for (const g of groups) {
    // 版本按画质从高到低排序
    g.variants.sort((a, b) => scoreVariantQuality(b) - scoreVariantQuality(a));
    g.normTitle = normalizeChinese(g.title);
    const providerWords = g.providers
      .map((p) => (p === 'quark' ? '夸克 quark' : '百度 baidu'))
      .join(' ');
    const rawTitles = g.variants.map((v) => v.rawTitle).join(' ');
    const sheetNames = Array.from(new Set(g.variants.map((v) => v.sheetName))).join(' ');
    g.normSearchBlob = normalizeChinese(
      `${g.title} ${g.year || ''} ${rawTitles} ${g.tags.join(' ')} ${g.categoryLabel} ${sheetNames} ${providerWords}`
    );
  }

  return groups;
}

export function formatVariantBadge(item: SheetResourceItem): string {
  const drive = item.provider === 'quark' ? '夸克' : '百度';
  if (item.tags.length > 0) {
    return `${drive} · ${item.tags.slice(0, 2).join(' ')}`;
  }
  return `${drive} · 标准版`;
}

export interface SearchFilterOptions {
  category: ResourceCategoryKey;
  provider: 'all' | CloudProvider;
  quality: QualityQuickFilter;
  onlyNotInLibrary: boolean;
  keyword: string;
  scopeSearchToCategory: boolean;
  sortMode: ResourceSortMode;
  isInLibrary: (group: GroupedResource) => boolean;
}

/**
 * 多关键词 AND 分词 + 相关性打分 + 跨分类全局检索
 */
export function searchGroupedResources(
  groups: GroupedResource[],
  opts: SearchFilterOptions
): GroupedResource[] {
  const rawTokens = opts.keyword
    .trim()
    .split(/[\s/+,，]+/)
    .map((t) => normalizeChinese(t))
    .filter(Boolean);
  const fullNormKw = normalizeChinese(opts.keyword);
  const isSearching = rawTokens.length > 0;

  const scored: Array<{ group: GroupedResource; score: number }> = [];

  for (const g of groups) {
    // 搜索时默认跨全部分类检索，避免用户在子分类里搜不到其他分类的片子
    if (opts.category !== 'all' && (!isSearching || opts.scopeSearchToCategory)) {
      if (g.category !== opts.category) continue;
    }

    if (opts.provider !== 'all' && !g.providers.includes(opts.provider)) continue;

    if (opts.quality === '4k') {
      if (!g.tags.includes('4K') && !g.normSearchBlob.includes('4k') && !g.normSearchBlob.includes('2160')) {
        continue;
      }
    } else if (opts.quality === 'bluray') {
      if (!g.tags.includes('蓝光原盘') && !g.normSearchBlob.includes('蓝光') && !g.normSearchBlob.includes('remux')) {
        continue;
      }
    } else if (opts.quality === 'recent') {
      const y = Number(g.year || 0);
      if (y < 2024 && !g.normSearchBlob.includes('2025') && !g.normSearchBlob.includes('2026')) {
        continue;
      }
    }

    if (opts.onlyNotInLibrary && opts.isInLibrary(g)) continue;

    if (!isSearching) {
      scored.push({ group: g, score: 0 });
      continue;
    }

    // 所有分词必须全部命中
    let allHit = true;
    for (const token of rawTokens) {
      if (!g.normSearchBlob.includes(token)) {
        allHit = false;
        break;
      }
    }
    if (!allHit) continue;

    // 相关性智能打分
    let score = 0;
    if (fullNormKw && g.normTitle === fullNormKw) {
      score += 240;
    } else if (fullNormKw && g.normTitle.startsWith(fullNormKw)) {
      score += 150;
    } else if (fullNormKw && g.normTitle.includes(fullNormKw)) {
      score += 100;
    }

    let titleHits = 0;
    for (const token of rawTokens) {
      if (g.normTitle.includes(token)) titleHits += 1;
    }
    if (titleHits === rawTokens.length) {
      score += 75;
    } else {
      score += titleHits * 25;
    }

    // 质量、年份与双源微调加分
    score += Math.min(20, Math.max(0, Math.round(g.qualityScore / 3)));
    if (g.year === '2025' || g.year === '2026') score += 6;
    if (g.providers.length > 1) score += 4;

    scored.push({ group: g, score });
  }

  if (isSearching) {
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        b.group.qualityScore - a.group.qualityScore ||
        a.group.orderIndex - b.group.orderIndex
    );
  } else if (opts.sortMode === 'quality') {
    scored.sort(
      (a, b) =>
        b.group.qualityScore - a.group.qualityScore ||
        Number(b.group.year || 0) - Number(a.group.year || 0) ||
        a.group.orderIndex - b.group.orderIndex
    );
  } else if (opts.sortMode === 'year') {
    scored.sort(
      (a, b) =>
        Number(b.group.year || 0) - Number(a.group.year || 0) ||
        b.group.qualityScore - a.group.qualityScore ||
        a.group.orderIndex - b.group.orderIndex
    );
  } else {
    scored.sort((a, b) => a.group.orderIndex - b.group.orderIndex);
  }

  return scored.map((s) => s.group);
}

/**
 * 返回高亮拆分片段，用于直观标亮命中的搜索关键词
 */
export function splitHighlightParts(
  text: string,
  keyword: string
): Array<{ text: string; matched: boolean }> {
  const tokens = keyword
    .trim()
    .split(/[\s/+,，]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 1);
  if (tokens.length === 0) return [{ text, matched: false }];

  const escaped = tokens
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const rawParts = text.split(regex);
  return rawParts
    .filter((p) => p.length > 0)
    .map((part) => ({
      text: part,
      matched: tokens.some((t) => t.toLowerCase() === part.toLowerCase()),
    }));
}
