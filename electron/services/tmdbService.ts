import { fetchWithTimeout } from './sourceManager';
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

    const res = await fetchWithTimeout(searchUrl.toString(), {}, 6500);
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const list = json.results || [];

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
    detailUrl.searchParams.set('append_to_response', 'credits');

    const detailRes = await fetchWithTimeout(detailUrl.toString(), {}, 6500);
    if (!detailRes.ok) return null;
    const detail = (await detailRes.json()) as Record<string, unknown>;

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
          const seasonRes = await fetchWithTimeout(seasonUrl.toString(), {}, 5000);
          if (seasonRes.ok) {
            const seasonJson = (await seasonRes.json()) as {
              episodes?: Array<Record<string, unknown>>;
            };
            (seasonJson.episodes || []).forEach((ep) => {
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
