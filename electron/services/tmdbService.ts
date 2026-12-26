import { net } from 'electron';
import { storeService } from './storeService';

export interface TmdbCastMember {
  name: string;
  character: string;
  profilePath?: string;
}

export interface TmdbEpisodeMeta {
  seasonNumber?: number;
  episodeNumber: number;
  name: string;
  overview: string;
  stillPath?: string;
  runtime?: number;
}

import type {FilmExtras} from '../shared/types';
export interface TmdbMetadata extends FilmExtras {
  id: number;
  mediaType: 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  overview?: string;
  rating?: number;
  releaseDate?: string;
  posterUrl?: string;
  backdropUrl?: string;
  genres: string[];
  cast: TmdbCastMember[];
  episodes: TmdbEpisodeMeta[];
}

export interface TmdbSearchCandidate {
  id: number;
  mediaType: 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  year?: string;
  overview?: string;
  rating?: number;
  posterUrl?: string;
}

function getTmdbConfig(): { apiKey: string; apiBase: string; imageBase: string } {
  const settings = storeService.getSettings();
  const apiKey = (settings.tmdbApiKey || '').trim();
  const apiBase = (settings.tmdbApiBaseUrl || 'https://api.themoviedb.org/3')
    .trim()
    .replace(/\/+$/, '');
  const imageBase = (settings.tmdbImageBaseUrl || 'https://image.tmdb.org/t/p')
    .trim()
    .replace(/\/+$/, '');
  return { apiKey, apiBase, imageBase };
}

/**
 * 使用 Electron 原生 net.fetch（自动继承 Windows 系统代理 / Clash / PAC），
 * 只要浏览器能访问 TMDB，主进程就能同样稳定访问
 */
async function tmdbFetchJson(url: string, timeoutMs = 10000): Promise<{
  ok: boolean;
  status: number;
  json?: Record<string, unknown>;
  error?: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await net.fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'PrismPlay/1.2',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, status: res.status, error: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as Record<string, unknown>;
    return { ok: true, status: res.status, json };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : '网络请求失败',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function testTmdbConnection(): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
}> {
  const { apiKey, apiBase } = getTmdbConfig();
  if (!apiKey) {
    return { ok: false, latencyMs: 0, message: '请先填写并保存 TMDB v3 API Key' };
  }
  const start = performance.now();
  const url = new URL(`${apiBase}/configuration`);
  url.searchParams.set('api_key', apiKey);
  const res = await tmdbFetchJson(url.toString(), 10000);
  const latencyMs = Math.round(performance.now() - start);

  if (res.ok) {
    return { ok: true, latencyMs, message: `TMDB 连通成功（延迟 ${latencyMs}ms）` };
  }
  if (res.status === 401) {
    return {
      ok: false,
      latencyMs,
      message: 'API Key 无效 (401)：请确认填的是 32 位 v3 API 密钥，而不是下面那段长令牌',
    };
  }
  return {
    ok: false,
    latencyMs,
    message: `连接失败：${res.error || '请检查网络或配置 TMDB 代理地址'}`,
  };
}

export async function searchTmdbCandidates(
  query: string,
  preferredType?: 'movie' | 'tv'
): Promise<TmdbSearchCandidate[]> {
  const { apiKey, apiBase, imageBase } = getTmdbConfig();
  if (!apiKey || !query.trim()) return [];

  try {
    const endpoint =
      preferredType === 'movie'
        ? `${apiBase}/search/movie`
        : preferredType === 'tv'
        ? `${apiBase}/search/tv`
        : `${apiBase}/search/multi`;

    const searchUrl = new URL(endpoint);
    searchUrl.searchParams.set('api_key', apiKey);
    searchUrl.searchParams.set('language', 'zh-CN');
    searchUrl.searchParams.set('query', query.trim());
    searchUrl.searchParams.set('include_adult', 'false');

    const res = await tmdbFetchJson(searchUrl.toString(), 10000);
    if (!res.ok || !res.json) return [];

    const list = (res.json.results || []) as Array<Record<string, unknown>>;
    return list
      .filter((item) => {
        if (preferredType) return true;
        return item.media_type === 'movie' || item.media_type === 'tv';
      })
      .slice(0, 15)
      .map((item) => {
        const mediaType: 'movie' | 'tv' =
          preferredType || (item.media_type === 'movie' ? 'movie' : 'tv');
        const dateStr = String(item.release_date || item.first_air_date || '');
        return {
          id: Number(item.id),
          mediaType,
          title: String(item.title || item.name || ''),
          originalTitle: String(item.original_title || item.original_name || ''),
          year: dateStr ? dateStr.slice(0, 4) : undefined,
          overview: String(item.overview || ''),
          rating:
            typeof item.vote_average === 'number'
              ? Number(item.vote_average.toFixed(1))
              : undefined,
          posterUrl: item.poster_path ? `${imageBase}/w342${String(item.poster_path)}` : undefined,
        };
      });
  } catch {
    return [];
  }
}

export async function fetchTmdbDetailById(
  mediaType: 'movie' | 'tv',
  tmdbId: number,
  seasonsToFetch: number[] = [1]
): Promise<TmdbMetadata | null> {
  const { apiKey, apiBase, imageBase } = getTmdbConfig();
  if (!apiKey || !tmdbId) return null;

  try {
    const detailUrl = new URL(`${apiBase}/${mediaType}/${tmdbId}`);
    detailUrl.searchParams.set('api_key', apiKey);
    detailUrl.searchParams.set('language', 'zh-CN');
    detailUrl.searchParams.set('append_to_response', 'credits,images,videos,alternative_titles');
    detailUrl.searchParams.set('include_image_language','zh,en,null');

    const detailRes = await tmdbFetchJson(detailUrl.toString(), 10000);
    if (!detailRes.ok || !detailRes.json) return null;
    const detail = detailRes.json;

    const logos=(detail.images as {logos?:{file_path:string;iso_639_1:string}[]})?.logos||[];
    const logo=logos.find(x=>x.iso_639_1==='zh')||logos[0];
    const trailer=(detail.videos as {results?:{official:boolean;site:string;type:string;key:string}[]})?.results?.find(x=>
      x.official && x.site==='YouTube' && x.type==='Trailer' && /^[\w-]{11}$/.test(x.key));
    const alt=detail.alternative_titles as {titles?:{title:string}[];results?:{title:string}[]};
    const directors=(detail.credits as {crew?:{name:string;job:string}[]})?.crew?.filter(x=>x.job==='Director').map(x=>x.name)||[];
    const credits = (detail.credits || {}) as { cast?: Array<Record<string, unknown>> };
    const cast: TmdbCastMember[] = (credits.cast || []).slice(0, 12).map((c) => ({
      name: String(c.name || ''),
      character: String(c.character || ''),
      profilePath: c.profile_path ? `${imageBase}/w185${String(c.profile_path)}` : undefined,
    }));

    const genres = Array.isArray(detail.genres)
      ? (detail.genres as Array<{ name?: string }>).map((g) => g.name || '').filter(Boolean)
      : [];

    const episodes: TmdbEpisodeMeta[] = [];
    if (mediaType === 'tv') {
      const uniqueSeasons = Array.from(
        new Set((seasonsToFetch.length > 0 ? seasonsToFetch : [1]).filter((n) => n >= 1))
      ).slice(0, 8);

      for (const sNum of uniqueSeasons) {
        try {
          const seasonUrl = new URL(`${apiBase}/tv/${tmdbId}/season/${sNum}`);
          seasonUrl.searchParams.set('api_key', apiKey);
          seasonUrl.searchParams.set('language', 'zh-CN');
          const seasonRes = await tmdbFetchJson(seasonUrl.toString(), 8000);
          if (seasonRes.ok && seasonRes.json) {
            const eps = (seasonRes.json.episodes || []) as Array<Record<string, unknown>>;
            eps.forEach((ep) => {
              episodes.push({
                seasonNumber: sNum,
                episodeNumber: Number(ep.episode_number || 0),
                name: String(ep.name || ''),
                overview: String(ep.overview || ''),
                stillPath: ep.still_path ? `${imageBase}/w300${String(ep.still_path)}` : undefined,
                runtime: typeof ep.runtime === 'number' ? ep.runtime : undefined,
              });
            });
          }
        } catch {
          // 单季失败不影响其余数据
        }
      }
    }

    return {
      id: tmdbId,
      logoUrl:logo?.file_path ? imageBase+'/w500'+logo.file_path : undefined,
      trailerKey:trailer?.key, directors, collection:(detail.belongs_to_collection as {name?:string})?.name,
      aliases:(alt?.titles||alt?.results||[]).map(t=>t.title).filter(Boolean).slice(0,60),
      mediaType,
      title: String(detail.title || detail.name || ''),
      originalTitle: String(detail.original_title || detail.original_name || ''),
      overview: String(detail.overview || ''),
      rating:
        typeof detail.vote_average === 'number'
          ? Number(detail.vote_average.toFixed(1))
          : undefined,
      releaseDate: String(detail.release_date || detail.first_air_date || ''),
      posterUrl: detail.poster_path ? `${imageBase}/w500${String(detail.poster_path)}` : undefined,
      backdropUrl: detail.backdrop_path
        ? `${imageBase}/w1280${String(detail.backdrop_path)}`
        : undefined,
      genres,
      cast,
      episodes,
    };
  } catch {
    return null;
  }
}

export async function scrapeTmdbMetadata(
  title: string,
  year?: string,
  preferredType?: 'movie' | 'tv',
  seasonsToFetch: number[] = [1]
): Promise<TmdbMetadata | null> {
  const { apiKey } = getTmdbConfig();
  if (!apiKey || !title?.trim()) return null;

  const cleanTitle = title
    .replace(/第[一二三四五六七八九十\d]+[季部]/g, '')
    .replace(/\(.*?\)|（.*?）/g, '')
    .trim();

  const candidates = await searchTmdbCandidates(cleanTitle || title, preferredType);
  if (candidates.length === 0) return null;

  let best = candidates[0];
  if (year) {
    const matchedYear = candidates.find((c) => c.year === year);
    if (matchedYear) best = matchedYear;
  }

  return fetchTmdbDetailById(best.mediaType, best.id, seasonsToFetch);
}
