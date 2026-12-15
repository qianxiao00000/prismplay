import { fetchWithTimeout } from './sourceManager';
import { storeService } from './storeService';

export interface TmdbCastMember {
  name: string;
  character: string;
  profilePath?: string;
}

export interface TmdbEpisodeMeta {
  episodeNumber: number;
  name: string;
  overview: string;
  stillPath?: string;
  runtime?: number;
}

export interface TmdbMetadata {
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

const TMDB_API = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p';

export async function scrapeTmdbMetadata(title: string, year?: string): Promise<TmdbMetadata | null> {
  const apiKey = storeService.getSettings().tmdbApiKey?.trim();
  if (!apiKey || !title?.trim()) return null;

  try {
    const cleanTitle = title
      .replace(/第[一二三四五六七八九十\d]+[季部]/g, '')
      .replace(/\(.*?\)|（.*?）/g, '')
      .trim();

    const searchUrl = new URL(`${TMDB_API}/search/multi`);
    searchUrl.searchParams.set('api_key', apiKey);
    searchUrl.searchParams.set('language', 'zh-CN');
    searchUrl.searchParams.set('query', cleanTitle || title);
    searchUrl.searchParams.set('include_adult', 'false');

    const res = await fetchWithTimeout(searchUrl.toString(), {}, 5000);
    if (!res.ok) return null;

    const searchJson = (await res.json()) as {
      results?: Array<Record<string, unknown>>;
    };
    const candidates = (searchJson.results || []).filter(
      (item) => item.media_type === 'movie' || item.media_type === 'tv'
    );
    if (candidates.length === 0) return null;

    // 优先匹配年份一致的条目
    let best = candidates[0];
    if (year) {
      const yearMatched = candidates.find((c) => {
        const dateStr = String(c.release_date || c.first_air_date || '');
        return dateStr.startsWith(year);
      });
      if (yearMatched) best = yearMatched;
    }

    const mediaType = best.media_type === 'movie' ? 'movie' : 'tv';
    const tmdbId = Number(best.id);

    const detailUrl = new URL(`${TMDB_API}/${mediaType}/${tmdbId}`);
    detailUrl.searchParams.set('api_key', apiKey);
    detailUrl.searchParams.set('language', 'zh-CN');
    detailUrl.searchParams.set('append_to_response', 'credits');

    const detailRes = await fetchWithTimeout(detailUrl.toString(), {}, 5000);
    if (!detailRes.ok) return null;
    const detail = (await detailRes.json()) as Record<string, unknown>;

    const credits = (detail.credits || {}) as { cast?: Array<Record<string, unknown>> };
    const cast: TmdbCastMember[] = (credits.cast || []).slice(0, 10).map((c) => ({
      name: String(c.name || ''),
      character: String(c.character || ''),
      profilePath: c.profile_path ? `${TMDB_IMG}/w185${String(c.profile_path)}` : undefined,
    }));

    const genres = Array.isArray(detail.genres)
      ? (detail.genres as Array<{ name?: string }>).map((g) => g.name || '').filter(Boolean)
      : [];

    // 电视剧额外拉取第 1 季分集简介
    let episodes: TmdbEpisodeMeta[] = [];
    if (mediaType === 'tv') {
      try {
        const seasonUrl = new URL(`${TMDB_API}/tv/${tmdbId}/season/1`);
        seasonUrl.searchParams.set('api_key', apiKey);
        seasonUrl.searchParams.set('language', 'zh-CN');
        const seasonRes = await fetchWithTimeout(seasonUrl.toString(), {}, 4500);
        if (seasonRes.ok) {
          const seasonJson = (await seasonRes.json()) as {
            episodes?: Array<Record<string, unknown>>;
          };
          episodes = (seasonJson.episodes || []).map((ep) => ({
            episodeNumber: Number(ep.episode_number || 0),
            name: String(ep.name || ''),
            overview: String(ep.overview || ''),
            stillPath: ep.still_path ? `${TMDB_IMG}/w300${String(ep.still_path)}` : undefined,
            runtime: typeof ep.runtime === 'number' ? ep.runtime : undefined,
          }));
        }
      } catch {
        // 分集拉取失败不影响主元数据
      }
    }

    return {
      id: tmdbId,
      mediaType,
      title: String(detail.title || detail.name || title),
      originalTitle: String(detail.original_title || detail.original_name || ''),
      overview: String(detail.overview || ''),
      rating: typeof detail.vote_average === 'number' ? Number(detail.vote_average.toFixed(1)) : undefined,
      releaseDate: String(detail.release_date || detail.first_air_date || ''),
      posterUrl: detail.poster_path ? `${TMDB_IMG}/w500${String(detail.poster_path)}` : undefined,
      backdropUrl: detail.backdrop_path ? `${TMDB_IMG}/w1280${String(detail.backdrop_path)}` : undefined,
      genres,
      cast,
      episodes,
    };
  } catch {
    return null;
  }
}
